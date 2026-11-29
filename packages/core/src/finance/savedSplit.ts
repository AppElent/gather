/**
 * A Saved scenario as a closed pot (APP-328, ADR-0048).
 *
 * A saved split is a frozen result: what each person owes (`owed`) and who
 * pays whom (`transfers`). The pot it becomes has to show exactly those
 * figures, never a recalculation, so:
 *
 * - every payment becomes one expense, paid by its payer;
 * - each expense's frozen parts are cut from the saved `owed`, so the parts of
 *   all expenses add up, per person, to what the scenario said they owe;
 * - every saved transfer becomes a recorded settlement, which brings the
 *   balances to zero, as a closed pot has them.
 *
 * People are keyed by Member id, else by name, so a Member who paid and also
 * shares is one participant; their name is kept as it was saved.
 */

import type { Cents } from './money'

export interface SavedSplitParty {
  userId?: string
  name: string
}

export interface SavedSplit {
  payments: readonly {
    party: SavedSplitParty
    amountCents: Cents
    label?: string
  }[]
  participants: readonly SavedSplitParty[]
  mode: 'equal' | 'custom'
  owed: readonly { party: SavedSplitParty; amountCents: Cents }[]
  transfers: readonly {
    from: SavedSplitParty
    to: SavedSplitParty
    amountCents: Cents
  }[]
}

export interface SavedSplitPot {
  /** In order: the participants, then anyone who only paid or only owes. */
  participants: SavedSplitParty[]
  /** `equal` stays equal; a custom split is kept as exact amounts. */
  mode: 'equal' | 'exact'
  /** One per payment, in order. Indices point into `participants`. */
  expenses: {
    payer: number
    amountCents: Cents
    label?: string
    parts: { participant: number; owedCents: Cents }[]
  }[]
  settlements: { from: number; to: number; amountCents: Cents }[]
}

function keyOf(party: SavedSplitParty) {
  return party.userId !== undefined ? `user:${party.userId}` : `name:${party.name}`
}

/**
 * The pot a saved split becomes. Pure: the caller writes the rows.
 *
 * Each expense's parts are shared out in proportion to what each person owes
 * overall (largest remainder, so each expense adds up), then single cents are
 * moved between expenses until every person's parts add up to their frozen
 * `owed`. Nothing goes below zero. When the saved split itself does not add up
 * (owed ≠ paid), each expense still adds up and the difference stays visible
 * as a balance.
 */
export function potFromSavedSplit(split: SavedSplit): SavedSplitPot {
  const participants: SavedSplitParty[] = []
  const index = new Map<string, number>()
  const indexOf = (party: SavedSplitParty) => {
    const key = keyOf(party)
    let at = index.get(key)
    if (at === undefined) {
      at = participants.length
      index.set(key, at)
      participants.push({ ...party })
    }
    return at
  }
  for (const party of split.participants) indexOf(party)
  for (const payment of split.payments) indexOf(payment.party)
  for (const row of split.owed) indexOf(row.party)
  for (const transfer of split.transfers) {
    indexOf(transfer.from)
    indexOf(transfer.to)
  }

  // What each sharer owes overall, in participant order.
  const owedBy = new Map<number, Cents>()
  for (const party of split.participants) owedBy.set(indexOf(party), 0)
  for (const row of split.owed)
    owedBy.set(indexOf(row.party), (owedBy.get(indexOf(row.party)) ?? 0) + row.amountCents)
  const sharers = [...owedBy.keys()]
  const totalOwed = sharers.reduce((sum, i) => sum + (owedBy.get(i) ?? 0), 0)

  const grid = split.payments.map((payment) =>
    apportion(
      payment.amountCents,
      sharers.map((i) => owedBy.get(i) ?? 0),
      totalOwed,
    ),
  )
  if (totalOwed === split.payments.reduce((sum, p) => sum + p.amountCents, 0))
    balanceColumns(
      grid,
      sharers.map((i) => owedBy.get(i) ?? 0),
    )

  return {
    participants,
    mode: split.mode === 'custom' ? 'exact' : 'equal',
    expenses: split.payments.map((payment, row) => ({
      payer: indexOf(payment.party),
      amountCents: payment.amountCents,
      ...(payment.label !== undefined ? { label: payment.label } : {}),
      parts: sharers.map((participant, column) => ({
        participant,
        owedCents: grid[row][column],
      })),
    })),
    settlements: split.transfers.map((transfer) => ({
      from: indexOf(transfer.from),
      to: indexOf(transfer.to),
      amountCents: transfer.amountCents,
    })),
  }
}

/** `amount` over `weights` by largest remainder; adds up to `amount`. */
function apportion(amount: Cents, weights: Cents[], total: Cents): Cents[] {
  if (weights.length === 0) return []
  if (total <= 0) {
    // Nobody owes anything: the first sharer carries the expense.
    return weights.map((_, i) => (i === 0 ? amount : 0))
  }
  const exact = weights.map((weight) => (amount * weight) / total)
  const parts = exact.map(Math.floor)
  let left = amount - parts.reduce((sum, cents) => sum + cents, 0)
  const order = exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    parts[i] += 1
    left -= 1
  }
  return parts
}

/**
 * Moves single cents between people within an expense, so each row keeps its
 * sum, until every column adds up to `targets`. Only called when the rows and
 * the targets have the same grand total, so surpluses and deficits match.
 */
function balanceColumns(grid: Cents[][], targets: Cents[]) {
  const sums = targets.map((_, column) =>
    grid.reduce((sum, row) => sum + row[column], 0),
  )
  for (let over = 0; over < targets.length; over++) {
    for (let under = 0; under < targets.length; under++) {
      while (sums[over] > targets[over] && sums[under] < targets[under]) {
        const row = grid.find((cells) => cells[over] > 0)
        if (!row) return
        const move = Math.min(
          row[over],
          sums[over] - targets[over],
          targets[under] - sums[under],
        )
        row[over] -= move
        row[under] += move
        sums[over] -= move
        sums[under] += move
      }
    }
  }
}
