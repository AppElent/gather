import { describe, expect, it } from 'vitest'

import {
  applyReceipt,
  byDate,
  draftResult,
  receiptFields,
  receiptFieldsTicked,
  type SplitDraft,
  shortLink,
  spendMonthsShown,
  splitHow,
  transferOffer,
} from '../potView'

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

describe('transferOffer', () => {
  const links: Record<string, string | null> = {
    anne: 'https://tikkie.me/pay/Anne/1',
    noor: null,
  }
  const linkOf = (id: string) => links[id] ?? null

  it('offers Pay only on your own transfer to someone with a link', () => {
    expect(transferOffer({ from: 'bram', to: 'anne' }, 'bram', linkOf)).toEqual({
      payLink: 'https://tikkie.me/pay/Anne/1',
      note: 'hasLink',
    })
    expect(transferOffer({ from: 'sam', to: 'anne' }, 'bram', linkOf)).toEqual({
      payLink: null,
      note: null,
    })
  })

  it('says when the person paid has no link', () => {
    expect(transferOffer({ from: 'bram', to: 'noor' }, 'bram', linkOf)).toEqual({
      payLink: null,
      note: 'noLink',
    })
    expect(transferOffer({ from: 'sam', to: 'noor' }, null, linkOf)).toEqual({
      payLink: null,
      note: 'noLink',
    })
  })
})

describe('shortLink', () => {
  it('drops the scheme and shortens a long link', () => {
    expect(shortLink('https://bunq.me/Anne')).toBe('bunq.me/Anne')
    expect(shortLink('https://tikkie.me/pay/Anne/abcdefghij4F2A')).toBe(
      'tikkie.me/pay/Anne/a…4F2A',
    )
  })
})

describe('receipt suggestions (APP-326)', () => {
  const reading = {
    amountCents: 12640,
    date: '2026-11-14',
    shop: 'Albert Heijn Den Burg',
  }

  it('lists only what was read', () => {
    expect(receiptFields(reading)).toEqual(['amount', 'date', 'shop'])
    expect(receiptFields({ shop: 'Jumbo' })).toEqual(['shop'])
  })

  it('fills in only the ticked fields', () => {
    expect(applyReceipt(reading, new Set(['amount', 'shop']), 'nl')).toEqual({
      amount: '126,40',
      description: 'Albert Heijn Den Burg',
    })
    expect(applyReceipt(reading, new Set(['date']), 'en')).toEqual({
      date: '2026-11-14',
    })
    expect(applyReceipt(reading, new Set(), 'en')).toEqual({})
    expect(applyReceipt({}, new Set(['amount', 'date', 'shop']), 'en')).toEqual(
      {},
    )
  })

  it('lists the category last and fills it in when ticked (APP-1254)', () => {
    const withCategory = { ...reading, category: 'groceries' as const }
    expect(receiptFields(withCategory)).toEqual([
      'amount',
      'date',
      'shop',
      'category',
    ])
    expect(receiptFields({ category: 'other' })).toEqual(['category'])
    expect(applyReceipt(withCategory, new Set(['category']), 'en')).toEqual({
      category: 'groceries',
    })
    expect(applyReceipt(withCategory, new Set(['shop']), 'en')).toEqual({
      description: 'Albert Heijn Den Burg',
    })
  })

  it('starts a guessed "other" category unticked, so it never replaces a picked one', () => {
    expect(
      receiptFieldsTicked({ amountCents: 1250, category: 'other' }),
    ).toEqual(['amount'])
    expect(receiptFieldsTicked({ category: 'stay' })).toEqual(['category'])
  })
})

describe('the months "Where it went" shows (APP-1254)', () => {
  const months = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      key: `2026-${String(12 - index).padStart(2, '0')}`,
      cents: index === count - 1 ? 9000 : 1000,
    }))

  it('shows six or fewer months whole, with nothing to expand', () => {
    expect(spendMonthsShown(months(6), false)).toEqual({
      shown: months(6),
      total: null,
      largestCents: 9000,
    })
    expect(spendMonthsShown([], false)).toEqual({
      shown: [],
      total: null,
      largestCents: 0,
    })
  })

  it('folds more than six to the newest six until expanded', () => {
    const all = months(11)
    const folded = spendMonthsShown(all, false)
    expect(folded.shown.map((m) => m.key)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
    ])
    expect(folded.total).toBe(11)
    // Scaled to the largest month, hidden or not.
    expect(folded.largestCents).toBe(9000)
    expect(spendMonthsShown(all, true)).toMatchObject({ shown: all, total: 11 })
  })
})
