/**
 * Shared costs: expense pots (ADR-0048, APP-324).
 *
 * A pot belongs to a Group and every Member of it can read and write it, like
 * the rest of the Group's content (ADR-0007). Its participants are Members
 * (with a `userId`) and guests (a name only); both are rows of their own, so an
 * expense names who paid and who shares it by participant, and a Member who
 * leaves the Group keeps their name on what they paid.
 *
 * Balances are derived on every read from the frozen expense splits, never
 * stored. The server works the split out itself (`splitPotExpense`): a client
 * can only choose the mode, the participants, their shares and, for exact
 * amounts, the figures, which must add up.
 *
 * Every write leaves a history line saying who did it. A closed pot is
 * read-only; closing and settling up are APP-325.
 */

import {
  potBalances,
  potSplitProblem,
  splitPotExpense,
} from '@gather/core/finance'
import { ConvexError, type Infer, v } from 'convex/values'

import type { Doc, Id } from './_generated/dataModel'
import { type MutationCtx, mutation, type QueryCtx, query } from './_generated/server'
import { requireAmount, requireIsoDate, requireName } from './lib/finance'
import {
  findInGroup,
  getMembership,
  requireGroupBySlug,
  requireInGroup,
} from './lib/groupAccess'
import {
  potExpenseInputFields,
  potHistoryKindValidator,
} from './lib/pots'

/** Enough for any trip; a guard against a runaway client, not a product limit. */
const MAX_PARTICIPANTS = 50
const MAX_TEXT = 200
/** €10 million: a typo guard, well past anything a household shares. */
const MAX_AMOUNT_CENTS = 1_000_000_000
const HISTORY_LINES = 200
/**
 * A pot is read whole (its balances follow from every expense) and deleted in
 * one transaction, so it stays small enough for both: years of a household's
 * groceries, not a ledger.
 */
const MAX_EXPENSES = 1_000

type Pot = Doc<'expensePots'>

function requireText(text: string, what: string) {
  const trimmed = requireName(text)
  if (trimmed.length > MAX_TEXT)
    throw new ConvexError(`${what} is too long`)
  return trimmed
}

function requireOpen(pot: Pot) {
  if (pot.status !== 'open')
    throw new ConvexError('This pot is closed. Reopen it to change it.')
}

async function participantsOf(ctx: QueryCtx, potId: Id<'expensePots'>) {
  const rows = await ctx.db
    .query('potParticipants')
    .withIndex('by_pot', (q) => q.eq('potId', potId))
    .collect()
  return rows.sort((a, b) => a.order - b.order)
}

async function expensesOf(ctx: QueryCtx, potId: Id<'expensePots'>) {
  return await ctx.db
    .query('potExpenses')
    .withIndex('by_pot_date', (q) => q.eq('potId', potId))
    .collect()
}

function balancesOf(
  participants: Doc<'potParticipants'>[],
  expenses: Doc<'potExpenses'>[],
) {
  return potBalances(
    participants.map((p) => p._id),
    expenses.map((expense) => ({
      paidBy: expense.paidBy,
      amountCents: expense.amountCents,
      parts: expense.split.parts,
    })),
  )
}

async function writeHistory(
  ctx: MutationCtx,
  pot: Pot,
  user: Doc<'users'>,
  kind: Infer<typeof potHistoryKindValidator>,
  summary: string,
) {
  await ctx.db.insert('potHistory', {
    groupId: pot.groupId,
    potId: pot._id,
    at: Date.now(),
    by: { userId: user._id, name: user.name },
    kind,
    summary,
  })
}

async function requireMemberOf(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
) {
  const membership = await getMembership(ctx, groupId, userId)
  const user = membership ? await ctx.db.get(userId) : null
  if (!user) throw new ConvexError('Only Members of this Group can join a pot')
  return user
}

/** The pots of the Group, open first, each with the caller's own balance. */
export const list = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const pots = await ctx.db
      .query('expensePots')
      .withIndex('by_group_status', (q) => q.eq('groupId', group._id))
      .collect()
    const rows = await Promise.all(
      pots.map(async (pot) => {
        const participants = await participantsOf(ctx, pot._id)
        const expenses = await expensesOf(ctx, pot._id)
        const balances = balancesOf(participants, expenses)
        const mine = participants.find((p) => p.party.userId === user._id)
        return {
          _id: pot._id,
          name: pot.name,
          status: pot.status,
          closedAt: pot.closedAt,
          createdAt: pot.createdAt,
          participantCount: participants.length,
          expenseCount: expenses.length,
          totalCents: expenses.reduce((sum, e) => sum + e.amountCents, 0),
          /** Null when the caller is not in this pot. */
          myBalanceCents: mine ? (balances.get(mine._id) ?? 0) : null,
        }
      }),
    )
    return rows.sort((a, b) =>
      a.status === b.status
        ? b.createdAt - a.createdAt
        : a.status === 'open'
          ? -1
          : 1,
    )
  },
})

/** One pot: its participants with their balances, and its expenses, newest first. */
export const get = query({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.potId)
    if (!found) return null
    const { doc: pot, user } = found
    const participants = await participantsOf(ctx, pot._id)
    const expenses = await expensesOf(ctx, pot._id)
    const balances = balancesOf(participants, expenses)
    return {
      _id: pot._id,
      name: pot.name,
      status: pot.status,
      createdAt: pot.createdAt,
      totalCents: expenses.reduce((sum, e) => sum + e.amountCents, 0),
      myParticipantId:
        participants.find((p) => p.party.userId === user._id)?._id ?? null,
      participants: participants.map((p) => ({
        _id: p._id,
        name: p.party.name,
        userId: p.party.userId ?? null,
        guest: p.party.userId === undefined,
        balanceCents: balances.get(p._id) ?? 0,
      })),
      expenses: expenses
        .sort((a, b) =>
          a.date === b.date
            ? b._creationTime - a._creationTime
            : b.date.localeCompare(a.date),
        )
        .map((e) => ({
          _id: e._id,
          description: e.description,
          amountCents: e.amountCents,
          date: e.date,
          paidBy: e.paidBy,
          category: e.category,
          split: e.split,
        })),
    }
  },
})

/** Who changed what, newest first. */
export const history = query({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.potId)
    if (!found) return null
    const lines = await ctx.db
      .query('potHistory')
      .withIndex('by_pot_at', (q) => q.eq('potId', args.potId))
      .order('desc')
      .take(HISTORY_LINES)
    return lines.map((line) => ({
      _id: line._id,
      at: line.at,
      by: line.by.name,
      kind: line.kind,
      summary: line.summary,
    }))
  },
})

/**
 * A new open pot. The caller is always in it; `memberIds` adds other Members
 * of the Group and `guests` names people outside it.
 */
export const create = mutation({
  args: {
    groupSlug: v.string(),
    name: v.string(),
    memberIds: v.array(v.id('users')),
    guests: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const name = requireText(args.name, 'The name')

    const members = [user]
    for (const userId of new Set(args.memberIds)) {
      if (userId === user._id) continue
      members.push(await requireMemberOf(ctx, group._id, userId))
    }
    const guests = [
      ...new Set(args.guests.map((guest) => guest.trim()).filter(Boolean)),
    ].map((guest) => requireText(guest, 'A guest’s name'))
    if (members.length + guests.length > MAX_PARTICIPANTS)
      throw new ConvexError('A pot has too many people')

    const now = Date.now()
    const potId = await ctx.db.insert('expensePots', {
      groupId: group._id,
      name,
      status: 'open',
      createdBy: user._id,
      createdAt: now,
    })
    const parties = [
      ...members.map((member) => ({ userId: member._id, name: member.name })),
      ...guests.map((guest) => ({ name: guest })),
    ]
    for (const [order, party] of parties.entries()) {
      await ctx.db.insert('potParticipants', {
        groupId: group._id,
        potId,
        party,
        order,
      })
    }
    const pot = await ctx.db.get(potId)
    if (pot) await writeHistory(ctx, pot, user, 'potCreated', name)
    return potId
  },
})

/** Add one Member of the Group, or one guest by name, to an open pot. */
export const addParticipant = mutation({
  args: {
    groupSlug: v.string(),
    potId: v.id('expensePots'),
    userId: v.optional(v.id('users')),
    guest: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { doc: pot, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.potId,
      'Pot not found',
    )
    requireOpen(pot)
    if ((args.userId === undefined) === (args.guest === undefined))
      throw new ConvexError('Add a Member or a guest')

    const participants = await participantsOf(ctx, pot._id)
    if (participants.length >= MAX_PARTICIPANTS)
      throw new ConvexError('A pot has too many people')

    let party: { userId?: Id<'users'>; name: string }
    if (args.userId !== undefined) {
      const member = await requireMemberOf(ctx, pot.groupId, args.userId)
      if (participants.some((p) => p.party.userId === member._id))
        throw new ConvexError('Already in this pot')
      party = { userId: member._id, name: member.name }
    } else {
      party = { name: requireText(args.guest ?? '', 'A guest’s name') }
    }

    const order =
      participants.reduce((max, p) => Math.max(max, p.order), -1) + 1
    const id = await ctx.db.insert('potParticipants', {
      groupId: pot.groupId,
      potId: pot._id,
      party,
      order,
    })
    await writeHistory(ctx, pot, user, 'participantAdded', party.name)
    return id
  },
})

/** Delete a pot with everything in it. The client asks first. */
export const remove = mutation({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.potId)
    if (!found) return
    const potId = found.doc._id
    for (const table of ['potExpenses', 'potHistory'] as const) {
      const rows =
        table === 'potExpenses'
          ? await expensesOf(ctx, potId)
          : await ctx.db
              .query('potHistory')
              .withIndex('by_pot_at', (q) => q.eq('potId', potId))
              .collect()
      for (const row of rows) await ctx.db.delete(row._id)
    }
    for (const row of await participantsOf(ctx, potId))
      await ctx.db.delete(row._id)
    await ctx.db.delete(potId)
  },
})

const expenseArgs = v.object(potExpenseInputFields)

/** The expense to store, from what the client sent, or a refusal. */
async function buildExpense(
  ctx: QueryCtx,
  pot: Pot,
  input: Infer<typeof expenseArgs>,
) {
  requireOpen(pot)
  const description = requireText(input.description, 'The description')
  const amountCents = requireAmount(input.amountCents, { allowZero: false })
  if (amountCents > MAX_AMOUNT_CENTS)
    throw new ConvexError('That amount is too large')
  const date = requireIsoDate(input.date)

  const inPot = new Set(
    (await participantsOf(ctx, pot._id)).map((p) => p._id as string),
  )
  if (!inPot.has(input.paidBy))
    throw new ConvexError('Whoever paid has to be in the pot')
  if (input.split.parts.some((part) => !inPot.has(part.participantId)))
    throw new ConvexError('Everyone in the split has to be in the pot')

  const { mode, parts } = input.split
  const problem = potSplitProblem({
    amountCents,
    paidBy: input.paidBy,
    mode,
    parts,
  })
  if (problem === 'does-not-add-up')
    throw new ConvexError('The amounts have to add up to what was paid')
  if (problem === 'bad-shares')
    throw new ConvexError('Every share has to be a whole number of at least 1')
  if (problem === 'no-parts')
    throw new ConvexError('Choose who shares this expense')
  if (problem) throw new ConvexError('This split cannot be saved')

  const owed = splitPotExpense({ amountCents, paidBy: input.paidBy, mode, parts })
  return {
    description,
    amountCents,
    date,
    paidBy: input.paidBy,
    category: input.category,
    split: {
      mode,
      parts: parts.map((part, index) => ({
        participantId: part.participantId,
        ...(mode === 'shares' ? { shares: part.shares } : {}),
        owedCents: owed[index],
      })),
    },
  }
}

export const addExpense = mutation({
  args: {
    groupSlug: v.string(),
    potId: v.id('expensePots'),
    ...potExpenseInputFields,
  },
  handler: async (ctx, args) => {
    const { groupSlug, potId, ...input } = args
    const { doc: pot, user } = await requireInGroup(
      ctx,
      groupSlug,
      potId,
      'Pot not found',
    )
    const expense = await buildExpense(ctx, pot, input)
    if ((await expensesOf(ctx, pot._id)).length >= MAX_EXPENSES)
      throw new ConvexError('This pot is full: start a new one')
    const id = await ctx.db.insert('potExpenses', {
      groupId: pot.groupId,
      potId: pot._id,
      ...expense,
      createdBy: user._id,
      updatedBy: user._id,
      updatedAt: Date.now(),
    })
    await writeHistory(ctx, pot, user, 'expenseAdded', expense.description)
    return id
  },
})

export const updateExpense = mutation({
  args: {
    groupSlug: v.string(),
    expenseId: v.id('potExpenses'),
    ...potExpenseInputFields,
  },
  handler: async (ctx, args) => {
    const { groupSlug, expenseId, ...input } = args
    const { doc: existing, user } = await requireInGroup(
      ctx,
      groupSlug,
      expenseId,
      'Expense not found',
    )
    const pot = await ctx.db.get(existing.potId)
    if (!pot) throw new ConvexError('Expense not found')
    const expense = await buildExpense(ctx, pot, input)
    await ctx.db.patch(existing._id, {
      ...expense,
      updatedBy: user._id,
      updatedAt: Date.now(),
    })
    await writeHistory(ctx, pot, user, 'expenseChanged', expense.description)
  },
})

export const removeExpense = mutation({
  args: { groupSlug: v.string(), expenseId: v.id('potExpenses') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.expenseId)
    if (!found) return
    const { doc: expense, user } = found
    const pot = await ctx.db.get(expense.potId)
    if (!pot) return
    requireOpen(pot)
    await ctx.db.delete(expense._id)
    await writeHistory(ctx, pot, user, 'expenseDeleted', expense.description)
  },
})
