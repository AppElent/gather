import { describe, expect, it } from 'vitest'

import { potBalances, settledBalances, splitPotExpense } from '../pots'
import { potFromSavedSplit, type SavedSplit } from '../savedSplit'

const anne = { userId: 'u-anne', name: 'Anne' }
const bram = { userId: 'u-bram', name: 'Bram' }
const sam = { name: 'Sam' }

/** Each participant's frozen share, summed over the pot's expenses. */
function owedPer(pot: ReturnType<typeof potFromSavedSplit>) {
  const owed = pot.participants.map(() => 0)
  for (const expense of pot.expenses)
    for (const part of expense.parts) owed[part.participant] += part.owedCents
  return owed
}

function balances(pot: ReturnType<typeof potFromSavedSplit>) {
  const ids = pot.participants.map((_, i) => String(i))
  return settledBalances(
    potBalances(
      ids,
      pot.expenses.map((e) => ({
        paidBy: String(e.payer),
        amountCents: e.amountCents,
        parts: e.parts.map((p) => ({
          participantId: String(p.participant),
          owedCents: p.owedCents,
        })),
      })),
    ),
    pot.settlements.map((s) => ({
      from: String(s.from),
      to: String(s.to),
      amountCents: s.amountCents,
    })),
  )
}

const weekend: SavedSplit = {
  payments: [
    { party: anne, amountCents: 10_000, label: 'Cottage' },
    { party: bram, amountCents: 2_001, label: 'Groceries' },
  ],
  participants: [anne, bram, sam],
  mode: 'equal',
  owed: [
    { party: anne, amountCents: 4_001 },
    { party: bram, amountCents: 4_000 },
    { party: sam, amountCents: 4_000 },
  ],
  transfers: [
    { from: bram, to: anne, amountCents: 1_999 },
    { from: sam, to: anne, amountCents: 4_000 },
  ],
}

describe('potFromSavedSplit', () => {
  it('turns each payment into an expense paid by its payer', () => {
    const pot = potFromSavedSplit(weekend)
    expect(pot.participants).toEqual([anne, bram, sam])
    expect(pot.expenses.map((e) => e.mode)).toEqual(['equal', 'equal'])
    expect(
      pot.expenses.map((e) => [e.payer, e.amountCents, e.label]),
    ).toEqual([
      [0, 10_000, 'Cottage'],
      [1, 2_001, 'Groceries'],
    ])
  })

  it('keeps the frozen owed per person, and every expense adds up', () => {
    const pot = potFromSavedSplit(weekend)
    expect(owedPer(pot)).toEqual([4_001, 4_000, 4_000])
    for (const expense of pot.expenses) {
      expect(expense.parts.reduce((sum, p) => sum + p.owedCents, 0)).toBe(
        expense.amountCents,
      )
      expect(expense.parts.every((p) => p.owedCents >= 0)).toBe(true)
    }
  })

  it('records the frozen transfers, which bring everyone to zero', () => {
    const pot = potFromSavedSplit(weekend)
    expect(pot.settlements).toEqual([
      { from: 1, to: 0, amountCents: 1_999 },
      { from: 2, to: 0, amountCents: 4_000 },
    ])
    expect([...balances(pot).values()]).toEqual([0, 0, 0])
  })

  it('keeps a custom split as exact amounts, uneven shares and all', () => {
    const pot = potFromSavedSplit({
      payments: [
        { party: anne, amountCents: 1 },
        { party: anne, amountCents: 1 },
        { party: anne, amountCents: 1 },
        { party: bram, amountCents: 997 },
      ],
      participants: [anne, bram, sam],
      mode: 'custom',
      owed: [
        { party: anne, amountCents: 0 },
        { party: bram, amountCents: 3 },
        { party: sam, amountCents: 997 },
      ],
      transfers: [],
    })
    expect(pot.expenses.every((e) => e.mode === 'exact')).toBe(true)
    expect(owedPer(pot)).toEqual([0, 3, 997])
    for (const expense of pot.expenses)
      expect(expense.parts.reduce((sum, p) => sum + p.owedCents, 0)).toBe(
        expense.amountCents,
      )
  })

  it('adds a payer who does not share as a participant with no part', () => {
    const pot = potFromSavedSplit({
      payments: [{ party: sam, amountCents: 600 }],
      participants: [anne, bram],
      mode: 'equal',
      owed: [
        { party: anne, amountCents: 300 },
        { party: bram, amountCents: 300 },
      ],
      transfers: [],
    })
    expect(pot.participants).toEqual([anne, bram, sam])
    expect(pot.expenses[0].payer).toBe(2)
    expect(pot.expenses[0].parts.map((p) => p.participant)).toEqual([0, 1])
  })

  it('keeps a Member who left by the name they were saved with', () => {
    const left = { userId: 'u-gone', name: 'Joris' }
    const pot = potFromSavedSplit({
      payments: [{ party: left, amountCents: 200 }],
      participants: [left, { ...anne, name: 'Anne (then)' }],
      mode: 'equal',
      owed: [
        { party: left, amountCents: 100 },
        { party: anne, amountCents: 100 },
      ],
      transfers: [{ from: anne, to: left, amountCents: 100 }],
    })
    // The same Member id is one participant, under the name first saved.
    expect(pot.participants).toEqual([left, { ...anne, name: 'Anne (then)' }])
    expect(pot.settlements).toEqual([{ from: 1, to: 0, amountCents: 100 }])
  })

  it('leaves a split that never added up visibly unbalanced', () => {
    const pot = potFromSavedSplit({
      payments: [{ party: anne, amountCents: 1_000 }],
      participants: [anne, bram],
      mode: 'equal',
      owed: [
        { party: anne, amountCents: 400 },
        { party: bram, amountCents: 400 },
      ],
      transfers: [],
    })
    expect(pot.expenses[0].parts.reduce((s, p) => s + p.owedCents, 0)).toBe(
      1_000,
    )
    expect([...balances(pot).values()].some((cents) => cents !== 0)).toBe(true)
  })

  it('keeps an equal expense exact when an equal split would move a cent', () => {
    const pot = potFromSavedSplit({
      payments: [
        { party: anne, amountCents: 100 },
        { party: anne, amountCents: 100 },
      ],
      participants: [anne, bram, sam],
      mode: 'equal',
      owed: [
        { party: anne, amountCents: 67 },
        { party: bram, amountCents: 67 },
        { party: sam, amountCents: 66 },
      ],
      transfers: [],
    })
    expect(owedPer(pot)).toEqual([67, 67, 66])
    expect(pot.expenses.map((e) => e.mode).sort()).toEqual(['equal', 'exact'])
    // An expense marked equal recalculates to exactly its frozen parts.
    for (const expense of pot.expenses.filter((e) => e.mode === 'equal'))
      expect(
        splitPotExpense({
          amountCents: expense.amountCents,
          paidBy: String(expense.payer),
          mode: 'equal',
          parts: expense.parts.map((p) => ({
            participantId: String(p.participant),
          })),
        }),
      ).toEqual(expense.parts.map((p) => p.owedCents))
  })
})
