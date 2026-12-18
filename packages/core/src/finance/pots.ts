/**
 * Expense pots: who paid what, how each expense splits, and who is behind
 * (ADR-0048).
 *
 * A Balance is derived, never stored: it is what a participant paid minus their
 * share of every expense. The shares are worked out here, once, when an expense
 * is saved, and frozen on it (`owedCents`), so a pot reads the same tomorrow as
 * it did when the expense was typed.
 *
 * Participants are opaque ids here: a Member or a guest is the same thing to
 * the arithmetic.
 */

import type { Cents } from './money'

/** The closed set of what an expense was for. Not the standing-cost categories. */
export const POT_CATEGORIES = [
  'food',
  'groceries',
  'transport',
  'stay',
  'outings',
  'other',
] as const
export type PotCategory = (typeof POT_CATEGORIES)[number]

/** Equally, by shares (2:1), or by exact amounts. */
export const POT_SPLIT_MODES = ['equal', 'shares', 'exact'] as const

/** The most shares one participant can hold, so share maths stays finite. */
export const MAX_POT_SHARES = 100
export type PotSplitMode = (typeof POT_SPLIT_MODES)[number]

/** What a pot’s history line records. */
export const POT_HISTORY_KINDS = [
  'potCreated',
  'expenseAdded',
  'expenseChanged',
  'expenseDeleted',
  'participantAdded',
  'settled',
  'settlementUndone',
  'closed',
  'reopened',
] as const
export type PotHistoryKind = (typeof POT_HISTORY_KINDS)[number]

/** One participant's part of an expense, as the editor and the table hold it. */
export interface PotSplitPart {
  participantId: string
  /** Required by `shares`: a whole number of at least one. */
  shares?: number
  /** Required by `exact`; worked out for the other two modes. */
  owedCents?: Cents
}

export interface PotSplitInput {
  amountCents: Cents
  /** Who paid. Rounding cents go to them. */
  paidBy: string
  mode: PotSplitMode
  parts: readonly PotSplitPart[]
}

/** Why a split cannot be saved, or null when it can. */
export type PotSplitProblem =
  | 'no-parts'
  | 'duplicate-participant'
  | 'bad-amount'
  | 'bad-shares'
  | 'does-not-add-up'

/**
 * Each part's `owedCents`, in the order the parts were given.
 *
 * Equally and by shares round every part down to a whole cent and give what is
 * left to the payer, so three people sharing €10.00 that Anne paid owe Anne
 * 3.34, and 3.33 each for the others. When the payer is not in the split, the
 * first part takes the remainder instead: the cents have to land on somebody
 * who shares the expense. Exact amounts are taken as typed.
 */
export function splitPotExpense(input: PotSplitInput): Cents[] {
  const { amountCents, mode, parts } = input
  if (parts.length === 0) return []
  if (mode === 'exact') return parts.map((part) => part.owedCents ?? 0)

  const weights = parts.map((part) =>
    mode === 'equal' ? 1 : Math.max(0, Math.trunc(part.shares ?? 0)),
  )
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (totalWeight === 0) return parts.map(() => 0)

  const owed = weights.map((weight) =>
    Math.floor((amountCents * weight) / totalWeight),
  )
  const given = owed.reduce((sum, cents) => sum + cents, 0)
  const payerAt = parts.findIndex((part) => part.participantId === input.paidBy)
  owed[payerAt >= 0 ? payerAt : 0] += amountCents - given
  return owed
}

/** What is still to hand out under exact amounts; negative when too much is. */
export function exactRemainder(
  amountCents: Cents,
  parts: readonly PotSplitPart[],
): Cents {
  return parts.reduce((left, part) => left - (part.owedCents ?? 0), amountCents)
}

/** The first reason a split cannot be saved, or null. */
export function potSplitProblem(input: PotSplitInput): PotSplitProblem | null {
  const { amountCents, mode, parts } = input
  if (!Number.isInteger(amountCents) || amountCents <= 0) return 'bad-amount'
  if (parts.length === 0) return 'no-parts'
  const ids = new Set(parts.map((part) => part.participantId))
  if (ids.size !== parts.length) return 'duplicate-participant'
  if (mode === 'shares') {
    const valid = parts.every(
      (part) =>
        part.shares !== undefined &&
        Number.isInteger(part.shares) &&
        part.shares >= 1 &&
        part.shares <= MAX_POT_SHARES,
    )
    if (!valid) return 'bad-shares'
  }
  if (mode === 'exact') {
    const valid = parts.every(
      (part) =>
        part.owedCents !== undefined &&
        Number.isInteger(part.owedCents) &&
        part.owedCents >= 0,
    )
    if (!valid) return 'bad-amount'
    if (exactRemainder(amountCents, parts) !== 0) return 'does-not-add-up'
  }
  return null
}

/** An expense as the balance needs it: who paid, how much, and the frozen parts. */
export interface PotBalanceExpense {
  paidBy: string
  amountCents: Cents
  parts: readonly { participantId: string; owedCents: Cents }[]
}

/**
 * Each participant's balance: what they paid minus their share. Positive means
 * the pot owes them; all balances in a pot add up to zero.
 *
 * Every listed participant gets an entry, at zero when nothing involves them.
 */
export function potBalances(
  participantIds: readonly string[],
  expenses: readonly PotBalanceExpense[],
): Map<string, Cents> {
  const balances = new Map<string, Cents>()
  for (const id of participantIds) balances.set(id, 0)
  for (const expense of expenses) {
    balances.set(
      expense.paidBy,
      (balances.get(expense.paidBy) ?? 0) + expense.amountCents,
    )
    for (const part of expense.parts) {
      balances.set(
        part.participantId,
        (balances.get(part.participantId) ?? 0) - part.owedCents,
      )
    }
  }
  return balances
}

/** One payment between two participants: `from` paid `to`. */
export interface PotSettlement {
  from: string
  to: string
  amountCents: Cents
}

/**
 * Balances once the recorded settlements are counted: paying moves the payer
 * up and the person paid down by the same amount, so the sum stays zero.
 */
export function settledBalances(
  balances: ReadonlyMap<string, Cents>,
  settlements: readonly PotSettlement[],
): Map<string, Cents> {
  const next = new Map(balances)
  for (const settlement of settlements) {
    next.set(
      settlement.from,
      (next.get(settlement.from) ?? 0) + settlement.amountCents,
    )
    next.set(settlement.to, (next.get(settlement.to) ?? 0) - settlement.amountCents)
  }
  return next
}

/**
 * Past this many people who are not at zero, the exact search below gets too
 * slow to run on every read and the greedy pairing is used for everyone.
 */
const EXACT_UP_TO = 16

/**
 * The fewest transfers that bring every balance to zero (APP-325).
 *
 * A group of k people whose balances add up to zero can always settle among
 * themselves in k − 1 transfers, so the fewest overall is the number of
 * people minus the most such groups the pot splits into. That split is found
 * exactly (a search over subsets, fine up to `EXACT_UP_TO` people with a
 * balance); inside each group the largest debtor pays the largest creditor
 * until everyone is square, which is what people expect to see: whoever
 * booked the cottage gets paid back by each of the others, not in a chain.
 *
 * Deterministic: the same balances in the same order give the same transfers.
 */
export function fewestTransfers(
  balances: ReadonlyMap<string, Cents>,
): PotSettlement[] {
  const people = [...balances].filter(([, cents]) => cents !== 0)
  if (people.length === 0) return []
  const groups =
    people.length <= EXACT_UP_TO ? zeroSumGroups(people) : [people]
  return groups.flatMap(pairOff)
}

/** The most disjoint zero-sum groups `people` splits into. */
function zeroSumGroups(
  people: readonly (readonly [string, Cents])[],
): (readonly [string, Cents])[][] {
  const n = people.length
  const full = (1 << n) - 1
  const sum = new Array<number>(1 << n).fill(0)
  const best = new Array<number>(1 << n).fill(0)
  for (let mask = 1; mask <= full; mask++) {
    const low = mask & -mask
    const index = 31 - Math.clz32(low)
    sum[mask] = sum[mask ^ low] + people[index][1]
    let most = 0
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) most = Math.max(most, best[mask ^ (1 << i)])
    }
    best[mask] = most + (sum[mask] === 0 ? 1 : 0)
  }

  // Walk back from everyone, taking one person off at a time along a path
  // that keeps the most zero-sum masks; consecutive zero-sum masks on it
  // differ by exactly one group.
  const groups: (readonly [string, Cents])[][] = []
  let current: (readonly [string, Cents])[] = []
  let mask = full
  while (mask !== 0) {
    const want = best[mask] - (sum[mask] === 0 ? 1 : 0)
    let pick = -1
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && best[mask ^ (1 << i)] === want) {
        pick = i
        break
      }
    }
    current.push(people[pick])
    mask ^= 1 << pick
    if (sum[mask] === 0) {
      groups.push(current)
      current = []
    }
  }
  // Keep each group in the order the people were given.
  const order = new Map(people.map(([id], index) => [id, index]))
  return groups
    .map((group) =>
      group.sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)),
    )
    .sort((a, b) => (order.get(a[0][0]) ?? 0) - (order.get(b[0][0]) ?? 0))
}

/** Largest debtor pays largest creditor until a zero-sum group is square. */
function pairOff(group: readonly (readonly [string, Cents])[]): PotSettlement[] {
  const debtors = group
    .filter(([, cents]) => cents < 0)
    .map(([id, cents]) => ({ id, left: -cents }))
  const creditors = group
    .filter(([, cents]) => cents > 0)
    .map(([id, cents]) => ({ id, left: cents }))
  const transfers: PotSettlement[] = []
  const largest = (list: { left: number }[]) =>
    list.reduce(
      (top, item, index) => (item.left > list[top].left ? index : top),
      0,
    )
  while (debtors.length > 0 && creditors.length > 0) {
    const d = largest(debtors)
    const c = largest(creditors)
    const amount = Math.min(debtors[d].left, creditors[c].left)
    transfers.push({
      from: debtors[d].id,
      to: creditors[c].id,
      amountCents: amount,
    })
    debtors[d].left -= amount
    creditors[c].left -= amount
    if (debtors[d].left === 0) debtors.splice(d, 1)
    if (creditors[c].left === 0) creditors.splice(c, 1)
  }
  return transfers
}

/** Long enough for any Tikkie or bank link; a guard, not a product limit. */
export const MAX_PAYMENT_LINK = 500

// ASCII only, so the host a person reads is the host that opens: no lookalike
// letters (an IDN host goes in as punycode), no backslash, no invisible or
// control characters.
const PAYMENT_LINK =
  /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#][!-[\]-~]*)?$/i

/**
 * The payment-request link to store, or null when it is not one: https only,
 * an ASCII host with a dot, no spaces and no sign-in part (APP-325). Gather only
 * opens it; it never moves money itself.
 */
export function paymentLinkOrNull(text: string): string | null {
  const link = text.trim()
  if (link.length === 0 || link.length > MAX_PAYMENT_LINK) return null
  return PAYMENT_LINK.test(link) ? link : null
}

/** What "Where it went" needs of an expense. Settlements are never expenses. */
export interface PotSpendExpense {
  amountCents: Cents
  /** `YYYY-MM-DD`. */
  date: string
  category: PotCategory
}

/** One bar of "Where it went": a category or a month and what went to it. */
export interface PotSpendBar<K extends string> {
  key: K
  cents: Cents
}

/**
 * "Where it went" (APP-1254): a pot's spend per category, largest first, and
 * per month, newest first. Only expenses count: a settlement moves money
 * between people and is never spend, so callers pass the expenses alone.
 *
 * A category nobody spent on is left out. `months` is empty when every expense
 * falls in one month, because one bar says nothing the total does not.
 */
export function potSpend(expenses: readonly PotSpendExpense[]): {
  categories: PotSpendBar<PotCategory>[]
  months: PotSpendBar<string>[]
} {
  const byCategory = new Map<PotCategory, Cents>()
  const byMonth = new Map<string, Cents>()
  for (const expense of expenses) {
    byCategory.set(
      expense.category,
      (byCategory.get(expense.category) ?? 0) + expense.amountCents,
    )
    const month = expense.date.slice(0, 7)
    byMonth.set(month, (byMonth.get(month) ?? 0) + expense.amountCents)
  }
  const categories = POT_CATEGORIES.filter(
    (category) => (byCategory.get(category) ?? 0) > 0,
  )
    .map((key) => ({ key, cents: byCategory.get(key) ?? 0 }))
    // Stable: equal amounts keep the order of POT_CATEGORIES.
    .sort((a, b) => b.cents - a.cents)
  const months =
    byMonth.size < 2
      ? []
      : [...byMonth]
          .map(([key, cents]) => ({ key, cents }))
          .sort((a, b) => b.key.localeCompare(a.key))
  return { categories, months }
}
