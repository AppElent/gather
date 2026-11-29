/**
 * What the household pays over and over.
 *
 * The Bills & subscriptions Module folded into Finances as this (ADR-0025).
 * What did not come with it is everything it implied: there are no payment
 * instances, no due dates, no renewals and no reminders. A cost is an amount,
 * how often it comes round, a category and — optionally — a **split ratio**,
 * which divides a standing cost and is not a debt.
 *
 * A cost can be booked into a pot (APP-327): linked to an open pot and a payer
 * there, it posts an automatic expense on the 1st of every month it falls due
 * (`@gather/core/finance` `costFallsDueIn`), split by its ratio. The monthly
 * job walks every cost in pages and posts at most once per cost per month.
 * Unlinking stops future posts; what was posted stays, and edits like any
 * other expense.
 */

import { isPostMonth, postMonthOf } from '@gather/core/finance'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import { internalMutation, mutation, query } from './_generated/server'
import {
  recurringCostFields,
  requireAmount,
  requireName,
} from './lib/finance'
import {
  findInGroup,
  getMembership,
  requireGroupBySlug,
  requireInGroup,
} from './lib/groupAccess'
import { nextOrder } from './lib/order'
import { postRecurringCost, requireLinkablePot } from './pots'

/**
 * Costs per page of the monthly job. A page reads only the costs; each linked
 * one posts in its own `postOne`.
 */
const POST_PAGE = 100

export const list = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const costs = await ctx.db
      .query('recurringCosts')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    return costs.sort((a, b) => a.order - b.order)
  },
})

export const get = query({
  args: { id: v.id('recurringCosts'), groupSlug: v.string() },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.id)
    return found ? found.doc : null
  },
})

/**
 * A ratio has to add to a hundred and may only name people who are in the
 * Group now. Both are refusals rather than corrections: silently dropping a
 * share would change what the Member said the household agreed.
 */
async function validateSplit(
  ctx: Parameters<typeof getMembership>[0],
  groupId: Parameters<typeof getMembership>[1],
  split: { userId: Parameters<typeof getMembership>[2]; percent: number }[],
) {
  if (split.length === 0) return
  const total = split.reduce((sum, share) => sum + share.percent, 0)
  if (total !== 100) throw new ConvexError('Shares must add up to 100')
  for (const share of split) {
    if (share.percent < 0) throw new ConvexError('A share cannot be negative')
    if (!(await getMembership(ctx, groupId, share.userId)))
      throw new ConvexError('Not a member of this group')
  }
}

export const create = mutation({
  args: { groupSlug: v.string(), ...recurringCostFields },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    await validateSplit(ctx, group._id, args.split ?? [])
    const existing = await ctx.db
      .query('recurringCosts')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    return await ctx.db.insert('recurringCosts', {
      groupId: group._id,
      createdByUserId: user._id,
      name: requireName(args.name),
      amountCents: requireAmount(args.amountCents, { allowZero: false }),
      frequency: args.frequency,
      category: args.category,
      note: args.note?.trim() || undefined,
      split: args.split,
      order: nextOrder(existing),
    })
  },
})

export const update = mutation({
  args: { id: v.id('recurringCosts'), groupSlug: v.string(), ...recurringCostFields },
  handler: async (ctx, args) => {
    const { group, doc } = await requireInGroup(ctx, args.groupSlug, args.id)
    await validateSplit(ctx, group._id, args.split ?? [])
    // A booked cost keeps a split its pot can post (APP-327).
    if (doc.potLink)
      await requireLinkablePot(ctx, group._id, args.split, doc.potLink, {
        mustBeOpen: false,
      })
    await ctx.db.patch(args.id, {
      name: requireName(args.name),
      amountCents: requireAmount(args.amountCents, { allowZero: false }),
      frequency: args.frequency,
      category: args.category,
      note: args.note?.trim() || undefined,
      split: args.split,
    })
  },
})

export const remove = mutation({
  args: { id: v.id('recurringCosts'), groupSlug: v.string() },
  handler: async (ctx, args) => {
    await requireInGroup(ctx, args.groupSlug, args.id)
    await ctx.db.delete(args.id)
  },
})

/**
 * Book a cost into a pot: from the next month it falls due, the job posts it
 * there, paid by `payerParticipantId`. Linking again moves it.
 */
export const linkToPot = mutation({
  args: {
    id: v.id('recurringCosts'),
    groupSlug: v.string(),
    potId: v.id('expensePots'),
    payerParticipantId: v.id('potParticipants'),
  },
  handler: async (ctx, args) => {
    const { group, doc } = await requireInGroup(ctx, args.groupSlug, args.id)
    const potLink = {
      potId: args.potId,
      payerParticipantId: args.payerParticipantId,
      since: postMonthOf(Date.now()),
    }
    await requireLinkablePot(ctx, group._id, doc.split, potLink, {
      mustBeOpen: true,
    })
    await ctx.db.patch(doc._id, { potLink })
  },
})

/** Stop booking a cost into its pot. What it posted stays. */
export const unlinkFromPot = mutation({
  args: { id: v.id('recurringCosts'), groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { doc } = await requireInGroup(ctx, args.groupSlug, args.id)
    if (doc.potLink) await ctx.db.patch(doc._id, { potLink: undefined })
  },
})

/**
 * The monthly job (`crons.ts`, on the 1st): post every linked cost due this
 * month, a page at a time, each page scheduling the next. `month` defaults
 * to the current one by the UTC calendar, which on the 1st at 04:23 UTC is
 * the Netherlands' too. Running it twice posts nothing new.
 */
export const postDue = internalMutation({
  args: {
    month: v.optional(v.string()),
    paginationOpts: v.optional(paginationOptsValidator),
  },
  handler: async (ctx, args) => {
    const month = args.month ?? postMonthOf(Date.now())
    if (!isPostMonth(month)) throw new ConvexError('Not a month')
    const page = await ctx.db
      .query('recurringCosts')
      .paginate(args.paginationOpts ?? { numItems: POST_PAGE, cursor: null })
    let scheduled = 0
    for (const cost of page.page) {
      if (!cost.potLink) continue
      await ctx.scheduler.runAfter(0, internal.recurringCosts.postOne, {
        costId: cost._id,
        month,
      })
      scheduled += 1
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.recurringCosts.postDue, {
        month,
        paginationOpts: { numItems: POST_PAGE, cursor: page.continueCursor },
      })
    return { scheduled, done: page.isDone }
  },
})

/**
 * Post one linked cost, in a transaction of its own: a large pot reads its
 * expenses whole, so one cost's pot never stops another household's post.
 */
export const postOne = internalMutation({
  args: { costId: v.id('recurringCosts'), month: v.string() },
  handler: async (ctx, args) => {
    const cost = await ctx.db.get(args.costId)
    if (!cost || !isPostMonth(args.month)) return false
    return await postRecurringCost(ctx, cost, args.month)
  },
})
