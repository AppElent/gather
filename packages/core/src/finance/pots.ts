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

/** What a pot's history line records. `settled` and later arrive with APP-325. */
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
