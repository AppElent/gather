/**
 * The words and the live result of a pot's screens, kept out of the
 * components so they can be tested without rendering one (APP-324), and
 * shared by the phone and the web (APP-1254).
 *
 * The maths itself is `@gather/core/finance`; this only decides what the
 * editor sends and what a row says about it.
 */

import { fmt } from '../i18n'
import { parseCents } from './money'
import {
  exactRemainder,
  type PotCategory,
  type PotSplitMode,
  type PotSplitPart,
  potSplitProblem,
  splitPotExpense,
} from './pots'

interface SplitWords {
  equallyOver: string
  byShares: string
  exactAmounts: string
}

/** "equally over 4", "by shares 2:1:1", "exact amounts". */
export function splitHow(
  split: { mode: PotSplitMode; parts: { shares?: number }[] },
  words: SplitWords,
): string {
  if (split.mode === 'equal')
    return fmt(words.equallyOver, { count: split.parts.length })
  if (split.mode === 'shares')
    return fmt(words.byShares, {
      ratio: split.parts.map((part) => part.shares ?? 1).join(':'),
    })
  return words.exactAmounts
}

/** What the expense editor holds while a Member types. */
export interface SplitDraft {
  amount: string
  paidBy: string
  mode: PotSplitMode
  /** Every participant of the pot, in the pot's order. */
  participantIds: readonly string[]
  included: ReadonlySet<string>
  shares: Readonly<Record<string, number>>
  /** The typed amount boxes of `exact`, as text. */
  exact: Readonly<Record<string, string>>
}

export type DraftStatus =
  | { kind: 'addsUp'; amountCents: number; count: number }
  | { kind: 'addsUpExact'; amountCents: number }
  | { kind: 'notYet'; leftCents: number }
  | { kind: 'tooMuch'; overCents: number }
  | { kind: 'chooseSomeone' }
  | { kind: 'noAmount' }

/** The parts the editor would send, in the pot's order. */
export function draftParts(draft: SplitDraft): PotSplitPart[] {
  return draft.participantIds
    .filter((id) => draft.included.has(id))
    .map((participantId) => ({
      participantId,
      ...(draft.mode === 'shares'
        ? { shares: draft.shares[participantId] ?? 1 }
        : {}),
      ...(draft.mode === 'exact'
        ? { owedCents: parseCents(draft.exact[participantId]) ?? 0 }
        : {}),
    }))
}

/**
 * The live result: what each included participant owes, whether it can be
 * saved, and the status line under the split.
 */
export function draftResult(draft: SplitDraft) {
  const amountCents = parseCents(draft.amount) ?? 0
  const parts = draftParts(draft)
  const input = { amountCents, paidBy: draft.paidBy, mode: draft.mode, parts }
  const owed = new Map<string, number>()
  if (amountCents > 0)
    splitPotExpense(input).forEach((cents, index) => {
      owed.set(parts[index].participantId, cents)
    })

  let status: DraftStatus
  if (parts.length === 0) status = { kind: 'chooseSomeone' }
  else if (amountCents <= 0) status = { kind: 'noAmount' }
  else if (draft.mode === 'exact') {
    const left = exactRemainder(amountCents, parts)
    status =
      left > 0
        ? { kind: 'notYet', leftCents: left }
        : left < 0
          ? { kind: 'tooMuch', overCents: -left }
          : { kind: 'addsUpExact', amountCents }
  } else {
    const count =
      draft.mode === 'equal'
        ? parts.length
        : parts.reduce((sum, part) => sum + (part.shares ?? 0), 0)
    status = { kind: 'addsUp', amountCents, count }
  }

  return {
    amountCents,
    parts,
    owed,
    status,
    canSave: potSplitProblem(input) === null,
  }
}

/** What an amount box shows for `cents`: "12,50" in Dutch, "12.50" in English. */
export function centsToInput(cents: number, locale: string): string {
  const text = (cents / 100).toFixed(2)
  return locale === 'nl' ? text.replace('.', ',') : text
}

/** Expenses grouped by date, newest date first, keeping their order inside. */
export function byDate<E extends { date: string }>(expenses: readonly E[]) {
  const groups: { date: string; expenses: E[] }[] = []
  for (const expense of expenses) {
    const last = groups[groups.length - 1]
    if (last?.date === expense.date) last.expenses.push(expense)
    else groups.push({ date: expense.date, expenses: [expense] })
  }
  return groups
}

/**
 * What a transfer row offers (APP-325). "Pay" only on your own transfer to
 * someone with a link, and it opens that link; everyone else gets only "Mark
 * paid". The line under it says whether the person paid has a link, on your
 * own transfer, or when they have none.
 */
export function transferOffer(
  transfer: { from: string; to: string },
  myParticipantId: string | null,
  linkOf: (participantId: string) => string | null,
) {
  const link = linkOf(transfer.to)
  const mine = myParticipantId !== null && transfer.from === myParticipantId
  return {
    payLink: mine && link ? link : null,
    note: mine || !link ? (link ? 'hasLink' : 'noLink') : null,
  } as const
}

/** "tikkie.me/pay/…4F2A": a payment link short enough for a row. */
export function shortLink(link: string): string {
  const bare = link.replace(/^https:\/\//i, '')
  return bare.length <= 28 ? bare : `${bare.slice(0, 20)}…${bare.slice(-4)}`
}

/**
 * What "Read receipt" answered (APP-326): each field only when it was read.
 * The server always answers a category (APP-1254), "other" when unsure.
 */
export interface ReceiptReading {
  amountCents?: number
  date?: string
  shop?: string
  category?: PotCategory
}

export type ReceiptField = 'amount' | 'date' | 'shop' | 'category'

/** The fields a reading has, in the order the sheet lists them. */
export function receiptFields(reading: ReceiptReading): ReceiptField[] {
  const fields: ReceiptField[] = []
  if (reading.amountCents !== undefined) fields.push('amount')
  if (reading.date !== undefined) fields.push('date')
  if (reading.shop !== undefined) fields.push('shop')
  if (reading.category !== undefined) fields.push('category')
  return fields
}

/**
 * The suggestions ticked when the "found" sheet opens. "other" is what the
 * reader answers when it could not tell the category, so it starts unticked:
 * Use these never replaces a category the Member picked with a guess.
 */
export function receiptFieldsTicked(reading: ReceiptReading): ReceiptField[] {
  return receiptFields(reading).filter(
    (field) => field !== 'category' || reading.category !== 'other',
  )
}

/**
 * The form values the ticked suggestions fill in. An unticked one, or one the
 * receipt did not show, changes nothing: the Member confirms every field.
 */
export function applyReceipt(
  reading: ReceiptReading,
  ticked: ReadonlySet<ReceiptField>,
  locale: string,
): {
  amount?: string
  date?: string
  description?: string
  category?: PotCategory
} {
  return {
    ...(ticked.has('amount') && reading.amountCents !== undefined
      ? { amount: centsToInput(reading.amountCents, locale) }
      : {}),
    ...(ticked.has('date') && reading.date !== undefined
      ? { date: reading.date }
      : {}),
    ...(ticked.has('shop') && reading.shop !== undefined
      ? { description: reading.shop }
      : {}),
    ...(ticked.has('category') && reading.category !== undefined
      ? { category: reading.category }
      : {}),
  }
}

/** How many months "Where it went" shows before "Show all {count} months". */
export const SPEND_MONTHS_SHOWN = 6

/**
 * The months "Where it went" lists (APP-1254): the newest six, or all of them
 * once expanded, and how many there are when some are hidden (the count on
 * "Show all"). `months` comes newest first from the server. `largestCents` is
 * the largest of every month, not only the ones shown, so a bar keeps its
 * width when the list expands.
 */
export function spendMonthsShown<M extends { cents: number }>(
  months: readonly M[],
  expanded: boolean,
): { shown: M[]; total: number | null; largestCents: number } {
  const folds = months.length > SPEND_MONTHS_SHOWN
  return {
    shown: folds && !expanded ? months.slice(0, SPEND_MONTHS_SHOWN) : [...months],
    total: folds ? months.length : null,
    largestCents: Math.max(0, ...months.map((month) => month.cents)),
  }
}
