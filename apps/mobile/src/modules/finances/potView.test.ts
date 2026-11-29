import { describe, expect, it } from 'vitest'

import { byDate, draftResult, type SplitDraft, splitHow } from './potView'

const words = {
  equallyOver: 'equally over {count}',
  byShares: 'by shares {ratio}',
  exactAmounts: 'exact amounts',
}

const base: SplitDraft = {
  amount: '126,40',
  paidBy: 'bram',
  mode: 'shares',
  participantIds: ['anne', 'bram', 'sam', 'noor'],
  included: new Set(['anne', 'bram', 'sam']),
  shares: { anne: 2 },
  exact: {},
}

describe('splitHow', () => {
  it('says how each mode split', () => {
    expect(splitHow({ mode: 'equal', parts: [{}, {}, {}] }, words)).toBe(
      'equally over 3',
    )
    expect(
      splitHow(
        { mode: 'shares', parts: [{ shares: 2 }, { shares: 1 }] },
        words,
      ),
    ).toBe('by shares 2:1')
    expect(splitHow({ mode: 'exact', parts: [] }, words)).toBe(
      'exact amounts',
    )
  })
})

describe('draftResult', () => {
  it('works out shares live, leaving out who is not included', () => {
    const result = draftResult(base)
    expect(Object.fromEntries(result.owed)).toEqual({
      anne: 6320,
      bram: 3160,
      sam: 3160,
    })
    expect(result.status).toEqual({
      kind: 'addsUp',
      amountCents: 12_640,
      count: 4,
    })
    expect(result.canSave).toBe(true)
  })

  it('blocks saving until exact amounts add up', () => {
    const exact = {
      ...base,
      mode: 'exact' as const,
      exact: { anne: '60', bram: '32', sam: '30' },
    }
    expect(draftResult(exact).status).toEqual({
      kind: 'notYet',
      leftCents: 440,
    })
    expect(draftResult(exact).canSave).toBe(false)
    const over = { ...exact, exact: { anne: '70', bram: '32', sam: '30' } }
    expect(draftResult(over).status).toEqual({
      kind: 'tooMuch',
      overCents: 560,
    })
    const right = { ...exact, exact: { anne: '64,40', bram: '32', sam: '30' } }
    expect(draftResult(right).canSave).toBe(true)
  })

  it('asks for someone, and for an amount', () => {
    expect(draftResult({ ...base, included: new Set() }).status).toEqual({
      kind: 'chooseSomeone',
    })
    expect(draftResult({ ...base, amount: '' }).canSave).toBe(false)
  })
})

describe('byDate', () => {
  it('groups consecutive expenses on one date', () => {
    expect(
      byDate([
        { id: 1, date: '2026-11-15' },
        { id: 2, date: '2026-11-14' },
        { id: 3, date: '2026-11-14' },
      ]).map((group) => [group.date, group.expenses.length]),
    ).toEqual([
      ['2026-11-15', 1],
      ['2026-11-14', 2],
    ])
  })
})
