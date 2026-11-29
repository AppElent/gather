import { describe, expect, it } from 'vitest'

import {
  exactRemainder,
  potBalances,
  potSplitProblem,
  splitPotExpense,
} from '../pots'

const four = ['anne', 'bram', 'sam', 'noor']

describe('splitPotExpense', () => {
  it('splits equally to the cent when it divides', () => {
    expect(
      splitPotExpense({
        amountCents: 48_000,
        paidBy: 'anne',
        mode: 'equal',
        parts: four.map((participantId) => ({ participantId })),
      }),
    ).toEqual([12_000, 12_000, 12_000, 12_000])
  })

  it('gives the rounding cents to the payer', () => {
    // €10.00 over three, paid by the last of them.
    expect(
      splitPotExpense({
        amountCents: 1000,
        paidBy: 'sam',
        mode: 'equal',
        parts: ['anne', 'bram', 'sam'].map((participantId) => ({
          participantId,
        })),
      }),
    ).toEqual([333, 333, 334])
  })

  it('gives the rounding cents to the first part when the payer is not in it', () => {
    expect(
      splitPotExpense({
        amountCents: 1000,
        paidBy: 'noor',
        mode: 'equal',
        parts: ['anne', 'bram', 'sam'].map((participantId) => ({
          participantId,
        })),
      }),
    ).toEqual([334, 333, 333])
  })

  it('splits by shares, 2:1:1', () => {
    // The design's groceries: €126.40, Anne 2, Bram 1, Sam 1, Bram paid.
    expect(
      splitPotExpense({
        amountCents: 12_640,
        paidBy: 'bram',
        mode: 'shares',
        parts: [
          { participantId: 'anne', shares: 2 },
          { participantId: 'bram', shares: 1 },
          { participantId: 'sam', shares: 1 },
        ],
      }),
    ).toEqual([6320, 3160, 3160])
  })

  it('rounds shares down and hands the remainder to the payer', () => {
    // €1.00 at 2:1 is 66.66… and 33.33…
    expect(
      splitPotExpense({
        amountCents: 100,
        paidBy: 'bram',
        mode: 'shares',
        parts: [
          { participantId: 'anne', shares: 2 },
          { participantId: 'bram', shares: 1 },
        ],
      }),
    ).toEqual([66, 34])
  })

  it('takes exact amounts as typed', () => {
    expect(
      splitPotExpense({
        amountCents: 9600,
        paidBy: 'sam',
        mode: 'exact',
        parts: [
          { participantId: 'anne', owedCents: 3600 },
          { participantId: 'bram', owedCents: 2400 },
          { participantId: 'sam', owedCents: 2400 },
          { participantId: 'noor', owedCents: 1200 },
        ],
      }),
    ).toEqual([3600, 2400, 2400, 1200])
  })

  it('always adds back up to the amount', () => {
    for (let amount = 1; amount < 500; amount += 7) {
      for (const shares of [
        [1, 1, 1],
        [2, 1],
        [3, 5, 7],
      ]) {
        const parts = shares.map((s, i) => ({
          participantId: String(i),
          shares: s,
        }))
        const owed = splitPotExpense({
          amountCents: amount,
          paidBy: '1',
          mode: 'shares',
          parts,
        })
        expect(owed.reduce((a, b) => a + b, 0)).toBe(amount)
      }
    }
  })
})

describe('potSplitProblem', () => {
  const base = { amountCents: 12_640, paidBy: 'bram' }

  it('accepts a sound split', () => {
    expect(
      potSplitProblem({
        ...base,
        mode: 'equal',
        parts: [{ participantId: 'anne' }, { participantId: 'bram' }],
      }),
    ).toBeNull()
  })

  it('says how much is still to split under exact amounts', () => {
    const parts = [
      { participantId: 'anne', owedCents: 6000 },
      { participantId: 'bram', owedCents: 3200 },
      { participantId: 'sam', owedCents: 3000 },
    ]
    expect(exactRemainder(base.amountCents, parts)).toBe(440)
    expect(potSplitProblem({ ...base, mode: 'exact', parts })).toBe(
      'does-not-add-up',
    )
  })

  it('refuses no parts, a doubled participant, bad shares and no amount', () => {
    expect(potSplitProblem({ ...base, mode: 'equal', parts: [] })).toBe(
      'no-parts',
    )
    expect(
      potSplitProblem({
        ...base,
        mode: 'equal',
        parts: [{ participantId: 'anne' }, { participantId: 'anne' }],
      }),
    ).toBe('duplicate-participant')
    expect(
      potSplitProblem({
        ...base,
        mode: 'shares',
        parts: [{ participantId: 'anne', shares: 0 }],
      }),
    ).toBe('bad-shares')
    expect(
      potSplitProblem({
        ...base,
        mode: 'shares',
        parts: [{ participantId: 'anne', shares: 1.5 }],
      }),
    ).toBe('bad-shares')
    expect(
      potSplitProblem({
        ...base,
        mode: 'shares',
        parts: [{ participantId: 'anne', shares: 101 }],
      }),
    ).toBe('bad-shares')
    expect(
      potSplitProblem({
        amountCents: 0,
        paidBy: 'anne',
        mode: 'equal',
        parts: [{ participantId: 'anne' }],
      }),
    ).toBe('bad-amount')
  })
})

describe('potBalances', () => {
  it('is paid minus share, and adds up to zero', () => {
    // The design's Texel pot.
    const expenses = [
      {
        paidBy: 'anne',
        amountCents: 48_000,
        mode: 'equal' as const,
        parts: four.map((participantId) => ({ participantId })),
      },
      {
        paidBy: 'bram',
        amountCents: 12_640,
        mode: 'shares' as const,
        parts: [
          { participantId: 'anne', shares: 2 },
          { participantId: 'bram', shares: 1 },
          { participantId: 'sam', shares: 1 },
        ],
      },
      {
        paidBy: 'sam',
        amountCents: 9600,
        mode: 'exact' as const,
        parts: [
          { participantId: 'anne', owedCents: 3600 },
          { participantId: 'bram', owedCents: 2400 },
          { participantId: 'sam', owedCents: 2400 },
          { participantId: 'noor', owedCents: 1200 },
        ],
      },
      {
        paidBy: 'noor',
        amountCents: 18_400,
        mode: 'equal' as const,
        parts: four.map((participantId) => ({ participantId })),
      },
    ].map((expense) => {
      const owed = splitPotExpense(expense)
      return {
        paidBy: expense.paidBy,
        amountCents: expense.amountCents,
        parts: expense.parts.map((part, i) => ({
          participantId: part.participantId,
          owedCents: owed[i],
        })),
      }
    })

    const balances = potBalances(four, expenses)
    expect(Object.fromEntries(balances)).toEqual({
      anne: 48_000 - 12_000 - 6320 - 3600 - 4600,
      bram: 12_640 - 12_000 - 3160 - 2400 - 4600,
      sam: 9600 - 12_000 - 3160 - 2400 - 4600,
      noor: 18_400 - 12_000 - 1200 - 4600,
    })
    expect([...balances.values()].reduce((a, b) => a + b, 0)).toBe(0)
  })

  it('lists a participant nothing involves at zero', () => {
    expect(Object.fromEntries(potBalances(['anne', 'bram'], []))).toEqual({
      anne: 0,
      bram: 0,
    })
  })
})
