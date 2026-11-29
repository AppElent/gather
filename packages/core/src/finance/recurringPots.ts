/**
 * A recurring cost booked into a pot (APP-327).
 *
 * A cost linked to a pot posts one automatic expense on the 1st of every month
 * it falls due, paid by the participant the link names and split by the cost's
 * own split ratio. A cost has no due date of its own (ADR-0025), so "falls
 * due" is read off the calendar: a monthly or weekly cost every month, a
 * quarterly one in January, April, July and October, a half-yearly one in
 * January and July, and a yearly one in January. A weekly cost posts its
 * monthly figure, since a month holds four or five of its weeks.
 *
 * Pure and dependency-free, so the Convex job and the phone's "Next: 1 Dec"
 * line read the same calendar.
 */

import type { Cents } from './money'
import type { PotCategory, PotSplitMode } from './pots'
import { type CostCategory, type CostFrequency, monthlyCents } from './recurring'

/** The months (1-12) a cost of each frequency posts in. */
const DUE_MONTHS: Record<CostFrequency, readonly number[]> = {
  weekly: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  monthly: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  quarterly: [1, 4, 7, 10],
  halfYearly: [1, 7],
  yearly: [1],
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

/** A calendar month, written `YYYY-MM`. */
export type PostMonth = string

export function isPostMonth(value: string): boolean {
  return MONTH.test(value)
}

/** The month (`YYYY-MM`) a moment falls in, by the UTC calendar. */
export function postMonthOf(at: number): PostMonth {
  const date = new Date(at)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function parts(month: PostMonth) {
  const match = MONTH.exec(month)
  if (!match) throw new Error(`Not a month: ${month}`)
  return { year: Number(match[1]), month: Number(match[2]) }
}

/** Whether a cost of this frequency posts in `month` (`YYYY-MM`). */
export function costFallsDueIn(
  frequency: CostFrequency,
  month: PostMonth,
): boolean {
  return DUE_MONTHS[frequency].includes(parts(month).month)
}

/** The first month after `month` that a cost of this frequency posts in. */
export function nextPostMonth(
  frequency: CostFrequency,
  month: PostMonth,
): PostMonth {
  let { year, month: m } = parts(month)
  for (let step = 0; step < 12; step++) {
    m += 1
    if (m > 12) {
      m = 1
      year += 1
    }
    if (DUE_MONTHS[frequency].includes(m)) break
  }
  return `${year}-${String(m).padStart(2, '0')}`
}

/** What one post of the cost is worth: the cost itself, a weekly one's month. */
export function postedCents(cost: {
  amountCents: Cents
  frequency: CostFrequency
}): Cents {
  return cost.frequency === 'weekly' ? monthlyCents(cost) : cost.amountCents
}

/** A pot keeps its own categories; only transport means the same in both. */
export function potCategoryForCost(category: CostCategory): PotCategory {
  return category === 'transport' ? 'transport' : 'other'
}

/** One participant's percent of the cost, as the link resolved it. */
export interface PostShare {
  participantId: string
  percent: number
}

export interface PostedSplit {
  mode: PotSplitMode
  parts: { participantId: string; shares?: number; owedCents: Cents }[]
}

/**
 * The frozen split of one post: whole percents become shares (50:50 reads as
 * "by shares 50:50"), and anything else exact amounts. Either way the rounding
 * cents go to the payer, or to the first part when the payer is not in it, as
 * every pot expense does. Shares of zero are left out; null when nothing is
 * left to split or the percents do not add to a hundred.
 */
export function postedSplit(
  amountCents: Cents,
  paidBy: string,
  shares: readonly PostShare[],
): PostedSplit | null {
  const kept = shares.filter((share) => share.percent > 0)
  if (kept.length === 0) return null
  const total = kept.reduce((sum, share) => sum + share.percent, 0)
  if (Math.abs(total - 100) > 1e-9) return null
  if (new Set(kept.map((share) => share.participantId)).size !== kept.length)
    return null

  const owed = kept.map((share) =>
    Math.floor((amountCents * share.percent) / 100),
  )
  const given = owed.reduce((sum, cents) => sum + cents, 0)
  const payerAt = kept.findIndex((share) => share.participantId === paidBy)
  owed[payerAt >= 0 ? payerAt : 0] += amountCents - given

  const whole = kept.every((share) => Number.isInteger(share.percent))
  return {
    mode: whole ? 'shares' : 'exact',
    parts: kept.map((share, index) => ({
      participantId: share.participantId,
      ...(whole ? { shares: share.percent } : {}),
      owedCents: owed[index],
    })),
  }
}
