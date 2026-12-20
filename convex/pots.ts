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
 * Every write but a payment link leaves a history line saying who did it
 * (installed apps know only the kinds they shipped with). A closed pot is
 * read-only.
 *
 * Settling up (APP-325): the pot proposes the fewest transfers that bring
 * everyone to zero (`fewestTransfers`), "Mark paid" records one as a
 * settlement that the balances then count, and undo deletes it. A participant
 * may have a payment-request link (Tikkie or bank, https only), on the pot or,
 * for a Member, on their membership for every pot of the Group; Gather only
 * opens it. A pot whose balances are all zero can be closed, and reopened.
 *
 * Receipts (APP-326): an expense may hold one photo of its receipt, stored
 * under the `receiptPhoto` preset and let go with the expense, the pot or the Group
 * (`docs/contracts/stored-files.md`). "Read receipt" (`readReceipt`) sends the
 * photo to one AI call against the person's daily cap and answers the total,
 * date and shop as suggestions; the phone fills nothing in until the Member
 * ticks them, and the server sees them only as an ordinary save.
 *
 * A receipt is private to its Group, as a note's photo is (stored-files
 * contract): `get` answers this deployment's `/pots/receipt` route, which
 * hands the file only to a signed-in Member of the expense's Group
 * (`receiptFileOf`), never a `getUrl` address that works for whoever holds it.
 * The web cannot send that token from an image element, so `get` also signs a
 * short-lived address for the same route after its own access check
 * (APP-1828, `lib/photoAddresses.ts`), as recipe photos are.
 */

import {
  costFallsDueIn,
  fewestTransfers,
  type PostMonth,
  paymentLinkOrNull,
  postedCents,
  postedSplit,
  potBalances,
  potCategoryForCost,
  potSpend,
  potSplitProblem,
  settledBalances,
  splitPotExpense,
} from '@gather/core/finance'
import { ConvexError, type Infer, v } from 'convex/values'

import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  action,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server'
import { DAILY_AI_CALLS } from './lib/aiUsage'
import { anthropicApiKey } from './lib/anthropic'
import {
  requireAmount,
  requireIsoDate,
  requireName,
  splitScenarioFields,
} from './lib/finance'
import {
  findInGroup,
  getMembership,
  requireGroupBySlug,
  requireInGroup,
} from './lib/groupAccess'
import { potReceiptSigner } from './lib/photoAddresses'
import {
  potCategoryValidator,
  potExpenseInputFields,
  potHistoryKindValidator,
} from './lib/pots'
import {
  MAX_RECEIPT_BYTES,
  readReceiptWithAi,
  toBase64,
} from './lib/receiptAi'
import {
  requireBalanced,
  savedSplitSettles,
  writeSavedSplitPot,
} from './lib/savedSplitPot'
import { getCurrentUser, requireIdentity } from './lib/sharing'
import {
  deleteStoredFile,
  replaceStoredFile,
  signedInUploadUrl,
  storedFileHolder,
} from './lib/storedFiles'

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
/** The same bound for settlements, which a pot also reads whole. */
const MAX_SETTLEMENTS = 1_000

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

async function settlementsOf(ctx: QueryCtx, potId: Id<'expensePots'>) {
  return await ctx.db
    .query('potSettlements')
    .withIndex('by_pot', (q) => q.eq('potId', potId))
    .collect()
}

/** Everything a pot's balances follow from, and the balances. */
async function stateOf(ctx: QueryCtx, potId: Id<'expensePots'>) {
  const participants = await participantsOf(ctx, potId)
  const expenses = await expensesOf(ctx, potId)
  const settlements = await settlementsOf(ctx, potId)
  const balances = settledBalances(
    potBalances(
      participants.map((p) => p._id),
      expenses.map((expense) => ({
        paidBy: expense.paidBy,
        amountCents: expense.amountCents,
        parts: expense.split.parts,
      })),
    ),
    settlements.map((s) => ({
      from: s.from,
      to: s.to,
      amountCents: s.amountCents,
    })),
  )
  return { participants, expenses, settlements, balances }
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
        const { participants, expenses, balances } = await stateOf(
          ctx,
          pot._id,
        )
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

/**
 * One pot: its participants with their balances and payment links, its
 * expenses newest first, the transfers that would settle it, the
 * settlements recorded so far, and "Where it went" (`spend`, APP-1254), which
 * counts expenses only.
 */
export const get = query({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.potId)
    if (!found) return null
    const { doc: pot, user } = found
    const { participants, expenses, settlements, balances } = await stateOf(
      ctx,
      pot._id,
    )
    // A Member's default link, from their membership in this Group; a Member
    // who has left has none.
    const defaults = new Map<string, string>()
    for (const p of participants) {
      if (p.party.userId === undefined) continue
      const membership = await getMembership(ctx, pot.groupId, p.party.userId)
      if (membership?.paymentLink)
        defaults.set(p._id, membership.paymentLink)
    }
    // `findInGroup` checked the caller: they may see every receipt in the pot.
    const signReceipt = await potReceiptSigner(ctx)
    const recorders = new Map<string, string>()
    for (const s of settlements) {
      if (recorders.has(s.createdBy)) continue
      recorders.set(s.createdBy, (await ctx.db.get(s.createdBy))?.name ?? '')
    }
    return {
      _id: pot._id,
      name: pot.name,
      status: pot.status,
      closedAt: pot.closedAt ?? null,
      createdAt: pot.createdAt,
      totalCents: expenses.reduce((sum, e) => sum + e.amountCents, 0),
      spend: potSpend(
        expenses.map((e) => ({
          amountCents: e.amountCents,
          date: e.date,
          category: e.category,
        })),
      ),
      myParticipantId:
        participants.find((p) => p.party.userId === user._id)?._id ?? null,
      participants: participants.map((p) => ({
        _id: p._id,
        name: p.party.name,
        userId: p.party.userId ?? null,
        guest: p.party.userId === undefined,
        balanceCents: balances.get(p._id) ?? 0,
        /** The link "Pay" opens: this pot's own, else the Member's default. */
        paymentLink: p.paymentLink ?? defaults.get(p._id) ?? null,
        /** True when that link is the Member's default for every pot. */
        linkEverywhere:
          p.paymentLink === undefined && defaults.has(p._id),
      })),
      transfers: fewestTransfers(balances),
      settlements: settlements
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((s) => ({
          _id: s._id,
          from: s.from,
          to: s.to,
          amountCents: s.amountCents,
          createdAt: s.createdAt,
          byMe: s.createdBy === user._id,
          by: recorders.get(s.createdBy) ?? '',
        })),
      expenses: await Promise.all(
        expenses
          .sort((a, b) =>
            a.date === b.date
              ? b._creationTime - a._creationTime
              : b.date.localeCompare(a.date),
          )
          .map(async (e) => ({
            _id: e._id,
            description: e.description,
            amountCents: e.amountCents,
            date: e.date,
            paidBy: e.paidBy,
            category: e.category,
            split: e.split,
            /** The month a linked recurring cost posted it for, else null. */
            recurringMonth: e.recurring?.month ?? null,
            /** The receipt photo, if the expense has one (APP-326). */
            receipt: e.receipt
              ? {
                  /** For the phone, which sends its token (APP-326). */
                  url: receiptPhotoUrl(e._id),
                  /**
                   * For an image element (the web, APP-1828): the same route,
                   * signed, so it needs no token. It lives 12 to 24 hours, and
                   * this query re-runs with a fresh one before it stops working.
                   * Null in the moments before the first signing key exists.
                   */
                  signedUrl: await signReceipt(e._id, e.receipt.storageId),
                  // Changes when the receipt is replaced: the phone's cache
                  // key. The file id itself never leaves (stored files).
                  version: e.updatedAt,
                }
              : null,
          })),
      ),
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
    const expenses = await expensesOf(ctx, potId)
    for (const row of expenses) await ctx.db.delete(row._id)
    for (const row of await settlementsOf(ctx, potId))
      await ctx.db.delete(row._id)
    const lines = await ctx.db
      .query('potHistory')
      .withIndex('by_pot_at', (q) => q.eq('potId', potId))
      .collect()
    for (const row of lines) await ctx.db.delete(row._id)
    for (const row of await participantsOf(ctx, potId))
      await ctx.db.delete(row._id)
    // A recurring cost booked into it stops posting (APP-327).
    const costs = await ctx.db
      .query('recurringCosts')
      .withIndex('by_group', (q) => q.eq('groupId', found.doc.groupId))
      .collect()
    for (const cost of costs)
      if (cost.potLink?.potId === potId)
        await ctx.db.patch(cost._id, { potLink: undefined })
    await ctx.db.delete(potId)
    // After the rows let go: the receipts go with the pot (stored files).
    for (const row of expenses) await deleteStoredFile(ctx, row.receipt?.storageId)
  },
})

/** The upload door for a receipt photo; the save then names the id. */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => await signedInUploadUrl(ctx),
})

/** Where a receipt is fetched, with the caller's token, from `/pots/receipt`. */
export function receiptPhotoUrl(expenseId: string) {
  return `${process.env.CONVEX_SITE_URL ?? ''}/pots/receipt?id=${expenseId}`
}

/**
 * The file behind `/pots/receipt?id=`: only for a signed-in Member of the
 * expense's Group. Every other answer is null, so the route says the same
 * "not found" to all.
 */
export const receiptFileOf = internalQuery({
  args: { expenseId: v.string() },
  returns: v.union(v.id('_storage'), v.null()),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId('potExpenses', args.expenseId)
    if (!id) return null
    const user = await getCurrentUser(ctx)
    if (!user) return null
    const row = await ctx.db.get(id)
    if (!row?.receipt || !(await getMembership(ctx, row.groupId, user._id)))
      return null
    return row.receipt.storageId
  },
})

/**
 * The file behind a signed `/pots/receipt` address, for the route to check the
 * signature against (APP-1828). It answers without asking who calls: the
 * signature is the credential, and `get` signs only for a Member. The id stays
 * inside the HTTP action; null when the expense or its receipt is gone.
 */
export const receiptFileForAddress = internalQuery({
  args: { expenseId: v.string() },
  returns: v.union(v.id('_storage'), v.null()),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId('potExpenses', args.expenseId)
    if (!id) return null
    return (await ctx.db.get(id))?.receipt?.storageId ?? null
  },
})

/** Receipts are photos Gather prepared: a JPEG, or an image the AI reads. */
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
type ReceiptType = (typeof RECEIPT_TYPES)[number]

function receiptTypeOf(contentType: string | undefined): ReceiptType | null {
  return RECEIPT_TYPES.find((type) => type === contentType) ?? null
}

/**
 * A receipt id a save may take: a fresh upload of an image of a sane size.
 * A file some row already holds is refused, so a receipt cannot be borrowed
 * from another Group's row, or kept alive after its own expense is deleted.
 */
async function requireReceiptFile(ctx: QueryCtx, storageId: Id<'_storage'>) {
  const file = await ctx.db.system.get(storageId)
  if (!file) throw new ConvexError('The receipt photo did not upload')
  if (!receiptTypeOf(file.contentType) || file.size > MAX_RECEIPT_BYTES)
    throw new ConvexError('A receipt has to be a photo')
  if (await storedFileHolder(ctx, storageId))
    throw new ConvexError('The receipt photo did not upload')
}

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
    receiptId: v.optional(v.id('_storage')),
  },
  handler: async (ctx, args) => {
    const { groupSlug, potId, receiptId, ...input } = args
    const { doc: pot, user } = await requireInGroup(
      ctx,
      groupSlug,
      potId,
      'Pot not found',
    )
    const expense = await buildExpense(ctx, pot, input)
    if ((await expensesOf(ctx, pot._id)).length >= MAX_EXPENSES)
      throw new ConvexError('This pot is full: start a new one')
    if (receiptId) await requireReceiptFile(ctx, receiptId)
    const id = await ctx.db.insert('potExpenses', {
      groupId: pot.groupId,
      potId: pot._id,
      ...expense,
      ...(receiptId ? { receipt: { storageId: receiptId } } : {}),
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
    /** Absent leaves the receipt alone; null takes it off. */
    receiptId: v.optional(v.union(v.id('_storage'), v.null())),
  },
  handler: async (ctx, args) => {
    const { groupSlug, expenseId, receiptId, ...input } = args
    const { doc: existing, user } = await requireInGroup(
      ctx,
      groupSlug,
      expenseId,
      'Expense not found',
    )
    const pot = await ctx.db.get(existing.potId)
    if (!pot) throw new ConvexError('Expense not found')
    const expense = await buildExpense(ctx, pot, input)
    const previous = existing.receipt?.storageId
    if (receiptId && receiptId !== previous)
      await requireReceiptFile(ctx, receiptId)
    await ctx.db.patch(existing._id, {
      ...expense,
      ...(receiptId === undefined
        ? {}
        : { receipt: receiptId ? { storageId: receiptId } : undefined }),
      updatedBy: user._id,
      updatedAt: Date.now(),
    })
    await replaceStoredFile(ctx, previous, receiptId)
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
    await deleteStoredFile(ctx, expense.receipt?.storageId)
    await writeHistory(ctx, pot, user, 'expenseDeleted', expense.description)
  },
})

async function requirePotOf(ctx: QueryCtx, potId: Id<'expensePots'>) {
  const pot = await ctx.db.get(potId)
  if (!pot) throw new ConvexError('Pot not found')
  return pot
}

/**
 * "Mark paid": record that `from` paid `to`. The amount may not take either of
 * them past zero, so two Members marking the same transfer at once record it
 * once, and the second is refused.
 */
export const settle = mutation({
  args: {
    groupSlug: v.string(),
    potId: v.id('expensePots'),
    from: v.id('potParticipants'),
    to: v.id('potParticipants'),
    amountCents: v.number(),
  },
  handler: async (ctx, args) => {
    const { doc: pot, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.potId,
      'Pot not found',
    )
    requireOpen(pot)
    const amountCents = requireAmount(args.amountCents, { allowZero: false })
    if (args.from === args.to)
      throw new ConvexError('A transfer goes between two people')
    const { participants, settlements, balances } = await stateOf(ctx, pot._id)
    const from = participants.find((p) => p._id === args.from)
    const to = participants.find((p) => p._id === args.to)
    if (!from || !to) throw new ConvexError('Both people have to be in the pot')
    if (
      -(balances.get(from._id) ?? 0) < amountCents ||
      (balances.get(to._id) ?? 0) < amountCents
    )
      throw new ConvexError('This has already been settled')
    if (settlements.length >= MAX_SETTLEMENTS)
      throw new ConvexError('This pot is full: start a new one')

    const id = await ctx.db.insert('potSettlements', {
      groupId: pot.groupId,
      potId: pot._id,
      from: from._id,
      to: to._id,
      amountCents,
      createdBy: user._id,
      createdAt: Date.now(),
    })
    await writeHistory(
      ctx,
      pot,
      user,
      'settled',
      `${from.party.name} → ${to.party.name}`,
    )
    return id
  },
})

/** Undo a "Mark paid": the settlement goes and the balances move back. */
export const undoSettlement = mutation({
  args: { groupSlug: v.string(), settlementId: v.id('potSettlements') },
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.settlementId)
    if (!found) return
    const { doc: settlement, user } = found
    const pot = await requirePotOf(ctx, settlement.potId)
    requireOpen(pot)
    const names = new Map(
      (await participantsOf(ctx, pot._id)).map((p) => [p._id, p.party.name]),
    )
    await ctx.db.delete(settlement._id)
    await writeHistory(
      ctx,
      pot,
      user,
      'settlementUndone',
      `${names.get(settlement.from) ?? ''} → ${names.get(settlement.to) ?? ''}`,
    )
  },
})

/**
 * Store or clear a participant's payment-request link. A Member sets only
 * their own; anyone in the Group may set a guest's. `everywhere` makes it
 * the caller's own default for every pot of the Group instead, so it is only
 * for the caller's own participant; the pot then follows that default.
 */
export const setPaymentLink = mutation({
  args: {
    groupSlug: v.string(),
    participantId: v.id('potParticipants'),
    /** Empty clears it. */
    link: v.string(),
    everywhere: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { doc: participant, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.participantId,
      'Not in this pot',
    )
    const pot = await requirePotOf(ctx, participant.potId)
    requireOpen(pot)
    const typed = args.link.trim()
    const link = typed === '' ? undefined : paymentLinkOrNull(typed)
    if (link === null)
      throw new ConvexError('A payment link has to be an https link')

    const mine = participant.party.userId === user._id
    // Money owed to a Member goes to the link they chose: only they set it.
    if (participant.party.userId !== undefined && !mine)
      throw new ConvexError('Only they can set their own payment link')

    if (args.everywhere) {
      if (!mine)
        throw new ConvexError('Only you can set your link for every pot')
      const membership = await getMembership(ctx, pot.groupId, user._id)
      if (!membership) throw new ConvexError('Not in this group')
      await ctx.db.patch(membership._id, { paymentLink: link })
      await ctx.db.patch(participant._id, { paymentLink: undefined })
    } else {
      // Your own default showing here, switched off or removed: it stops
      // being your default, so it no longer reaches your other pots either.
      if (mine && participant.paymentLink === undefined) {
        const membership = await getMembership(ctx, pot.groupId, user._id)
        if (membership?.paymentLink)
          await ctx.db.patch(membership._id, { paymentLink: undefined })
      }
      await ctx.db.patch(participant._id, { paymentLink: link })
    }
  },
})

/** Close a pot whose balances are all zero. It becomes read-only. */
export const close = mutation({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const { doc: pot, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.potId,
      'Pot not found',
    )
    if (pot.status === 'closed') return
    const { balances } = await stateOf(ctx, pot._id)
    if ([...balances.values()].some((cents) => cents !== 0))
      throw new ConvexError('Settle up first: not everyone is at zero')
    await ctx.db.patch(pot._id, { status: 'closed', closedAt: Date.now() })
    await writeHistory(ctx, pot, user, 'closed', pot.name)
  },
})

/** Reopen a closed pot, so it can be changed again. */
export const reopen = mutation({
  args: { groupSlug: v.string(), potId: v.id('expensePots') },
  handler: async (ctx, args) => {
    const { doc: pot, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.potId,
      'Pot not found',
    )
    if (pot.status === 'open') return
    await ctx.db.patch(pot._id, { status: 'open', closedAt: undefined })
    await writeHistory(ctx, pot, user, 'reopened', pot.name)
  },
})

/**
 * Keep a one-off split as a closed pot (APP-328): the phone's "Split once"
 * calculator saves here instead of to `splitScenarios`. The figures are the
 * calculator's frozen result, as a saved split had them; the server checks
 * they add up and that every Member named is in the Group, and takes each
 * Member's name from their account.
 */
export const saveSplit = mutation({
  args: { groupSlug: v.string(), ...splitScenarioFields },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const { groupSlug, ...split } = args
    const name = requireText(split.name, 'The name')
    if (
      split.participants.length > MAX_PARTICIPANTS ||
      split.payments.length > MAX_EXPENSES ||
      split.transfers.length > MAX_SETTLEMENTS
    )
      throw new ConvexError('This split is too big to keep')
    for (const payment of split.payments)
      requireAmount(payment.amountCents, { allowZero: false })
    for (const cents of [
      split.totalCents,
      ...split.payments.map((p) => p.amountCents),
      ...split.owed.map((o) => o.amountCents),
      ...split.transfers.map((t) => t.amountCents),
    ]) {
      if (requireAmount(cents) > MAX_AMOUNT_CENTS)
        throw new ConvexError('That amount is too large')
    }
    requireBalanced(split)
    // A kept split is closed, so its transfers have to bring everyone to zero.
    if (!savedSplitSettles(split))
      throw new ConvexError('The transfers have to settle everyone')

    const names = new Map<Id<'users'>, string>()
    const party = async (p: { userId?: Id<'users'>; name: string }) => {
      if (p.userId === undefined)
        return { name: requireText(p.name, 'A guest’s name') }
      let known = names.get(p.userId)
      if (known === undefined) {
        known = (await requireMemberOf(ctx, group._id, p.userId)).name
        names.set(p.userId, known)
      }
      return { userId: p.userId, name: known }
    }
    return await writeSavedSplitPot(ctx, {
      groupId: group._id,
      createdByUserId: user._id,
      createdAt: Date.now(),
      name,
      mode: split.mode,
      totalCents: split.totalCents,
      payments: await Promise.all(
        split.payments.map(async (p) => ({
          party: await party(p.party),
          amountCents: p.amountCents,
          ...(p.label?.trim()
            ? { label: requireText(p.label, 'A payment’s label') }
            : {}),
        })),
      ),
      participants: await Promise.all(split.participants.map(party)),
      owed: await Promise.all(
        split.owed.map(async (o) => ({
          party: await party(o.party),
          amountCents: o.amountCents,
        })),
      ),
      transfers: await Promise.all(
        split.transfers.map(async (t) => ({
          from: await party(t.from),
          to: await party(t.to),
          amountCents: t.amountCents,
        })),
      ),
    })
  },
})

/**
 * Refuse a link from a recurring cost to a pot that could not post (APP-327):
 * the pot must be open and in the cost's Group, the payer one of its
 * participants, and everyone the cost's split names a participant too. A
 * cost with no split has nothing to divide, so it cannot be linked.
 */
export async function requireLinkablePot(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  split: readonly { userId: Id<'users'>; percent: number }[] | undefined,
  link: { potId: Id<'expensePots'>; payerParticipantId: Id<'potParticipants'> },
  { mustBeOpen }: { mustBeOpen: boolean },
) {
  const pot = await ctx.db.get(link.potId)
  if (!pot || pot.groupId !== groupId) throw new ConvexError('Pot not found')
  // Editing a cost booked into a closed pot stays possible: reopening resumes.
  if (mustBeOpen) requireOpen(pot)
  const participants = await participantsOf(ctx, pot._id)
  if (!participants.some((p) => p._id === link.payerParticipantId))
    throw new ConvexError('Whoever pays has to be in the pot')
  const shares = (split ?? []).filter((share) => share.percent > 0)
  if (shares.length === 0)
    throw new ConvexError('Give the cost a split before booking it into a pot')
  const inPot = new Set(participants.map((p) => p.party.userId))
  if (shares.some((share) => !inPot.has(share.userId)))
    throw new ConvexError('Everyone in the split has to be in the pot')
}

/**
 * Post a linked recurring cost into its pot for `month`, at most once
 * (`by_recurring_month`). Whatever stands in the way — a month it is not due,
 * a closed or full pot, a payer or a Member of the split no longer in it — is
 * a skip rather than a failure: the job carries on with the next cost, and the
 * Member sees no post that month. Returns whether it posted.
 */
export async function postRecurringCost(
  ctx: MutationCtx,
  cost: Doc<'recurringCosts'>,
  month: PostMonth,
): Promise<boolean> {
  const link = cost.potLink
  // Not in the month it was linked: the phone promised the next one.
  if (!link || month <= link.since || !costFallsDueIn(cost.frequency, month))
    return false
  const already = await ctx.db
    .query('potExpenses')
    .withIndex('by_recurring_month', (q) =>
      q.eq('recurring.costId', cost._id).eq('recurring.month', month),
    )
    .first()
  if (already) return false

  const pot = await ctx.db.get(link.potId)
  if (!pot || pot.groupId !== cost.groupId || pot.status !== 'open')
    return false
  const participants = await participantsOf(ctx, pot._id)
  const payer = participants.find((p) => p._id === link.payerParticipantId)
  if (!payer) return false
  const byUser = new Map(
    participants
      .filter((p) => p.party.userId !== undefined)
      .map((p) => [p.party.userId as string, p._id as string]),
  )
  const shares = []
  for (const share of cost.split ?? []) {
    if (share.percent <= 0) continue
    const participantId = byUser.get(share.userId)
    if (!participantId) return false
    shares.push({ participantId, percent: share.percent })
  }
  const amountCents = postedCents(cost)
  if (amountCents <= 0 || amountCents > MAX_AMOUNT_CENTS) return false
  const split = postedSplit(amountCents, payer._id, shares)
  if (!split) return false
  if ((await expensesOf(ctx, pot._id)).length >= MAX_EXPENSES) return false

  const description = cost.name.slice(0, MAX_TEXT)
  await ctx.db.insert('potExpenses', {
    groupId: pot.groupId,
    potId: pot._id,
    description,
    amountCents,
    date: `${month}-01`,
    paidBy: payer._id,
    category: potCategoryForCost(cost.category),
    split: {
      mode: split.mode,
      parts: split.parts.map((part) => ({
        ...part,
        participantId: part.participantId as Id<'potParticipants'>,
      })),
    },
    recurring: { costId: cost._id, month },
    createdBy: cost.createdByUserId,
    updatedBy: cost.createdByUserId,
    updatedAt: Date.now(),
  })
  // Nobody pressed anything: the line names the payer, whose cost it is.
  await ctx.db.insert('potHistory', {
    groupId: pot.groupId,
    potId: pot._id,
    at: Date.now(),
    by: payer.party,
    kind: 'expenseAdded',
    summary: description,
  })
  return true
}

/**
 * Which photo the caller may have read: the receipt on one of their Group's
 * expenses (`expenseId`), or a fresh upload no row holds yet (`storageId`; a
 * new or replaced receipt is read before it is saved). A saved receipt's file
 * id never reaches the phone, and any row's file — a loyalty card, another
 * Group's receipt — is not theirs to send to the AI.
 */
export const receiptToRead = internalQuery({
  args: receiptToReadArgs(),
  returns: v.union(
    v.object({
      storageId: v.id('_storage'),
      contentType: v.union(...RECEIPT_TYPES.map((type) => v.literal(type))),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    let storageId: Id<'_storage'>
    if (args.expenseId) {
      const expense = await ctx.db.get(args.expenseId)
      if (!expense?.receipt || expense.groupId !== group._id) return null
      storageId = expense.receipt.storageId
    } else if (args.storageId) {
      if (await storedFileHolder(ctx, args.storageId)) return null
      storageId = args.storageId
    } else return null
    const file = await ctx.db.system.get(storageId)
    if (!file || file.size > MAX_RECEIPT_BYTES) return null
    const contentType = receiptTypeOf(file.contentType)
    if (!contentType) return null
    return { storageId, contentType }
  },
})

/** A saved expense's receipt, or a fresh upload: one of the two. */
function receiptToReadArgs() {
  return {
    groupSlug: v.string(),
    expenseId: v.optional(v.id('potExpenses')),
    storageId: v.optional(v.id('_storage')),
  }
}

const readReceiptResult = v.union(
  v.object({
    status: v.literal('read'),
    used: v.number(),
    limit: v.number(),
    amountCents: v.optional(v.number()),
    date: v.optional(v.string()),
    shop: v.optional(v.string()),
    category: potCategoryValidator,
  }),
  v.object({ status: v.literal('limit'), limit: v.number() }),
  v.object({ status: v.literal('unreadable') }),
)

/**
 * "Read receipt": one AI call, counted against the person's daily cap, that
 * reads the total, date, shop and category off the photo. Suggestions only:
 * nothing is written. Without an answer, or with nothing usable in it, the Member fills
 * the expense in themselves ("Kon de bon niet lezen").
 */
export const readReceipt = action({
  args: receiptToReadArgs(),
  returns: readReceiptResult,
  // Annotated: an action that runs an internal function would otherwise infer
  // its type from the generated api that includes it.
  handler: async (ctx, args): Promise<Infer<typeof readReceiptResult>> => {
    const identity = await requireIdentity(ctx)
    const file: {
      storageId: Id<'_storage'>
      contentType: ReceiptType
    } | null = await ctx.runQuery(internal.pots.receiptToRead, args)
    if (!file) throw new ConvexError('Receipt not found')
    const apiKey = anthropicApiKey()
    if (!apiKey) return { status: 'unreadable' as const }
    const blob = await ctx.storage.get(file.storageId)
    if (!blob) throw new ConvexError('Receipt not found')
    const used: number | null = await ctx.runMutation(
      internal.aiUsage.takeCounted,
      { clerkId: identity.subject },
    )
    if (used === null) return { status: 'limit' as const, limit: DAILY_AI_CALLS }
    const reading = await readReceiptWithAi(
      {
        data: toBase64(new Uint8Array(await blob.arrayBuffer())),
        mediaType: file.contentType,
      },
      apiKey,
    )
    // A category alone is not a reading: it is always answered.
    if (
      !reading ||
      (reading.amountCents === undefined &&
        reading.date === undefined &&
        reading.shop === undefined)
    )
      return { status: 'unreadable' as const }
    return {
      status: 'read' as const,
      used,
      limit: DAILY_AI_CALLS,
      ...reading,
    }
  },
})
