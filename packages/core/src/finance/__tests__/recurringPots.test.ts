import { describe, expect, it } from 'vitest'

import {
  costFallsDueIn,
  isPostMonth,
  nextPostMonth,
  postedCents,
  postedSplit,
  postMonthOf,
  potCategoryForCost,
} from '../recurringPots'

describe('costFallsDueIn', () => {
  it('posts a monthly and a weekly cost every month', () => {
    for (const month of ['2026-01', '2026-02', '2026-11', '2026-12']) {
      expect(costFallsDueIn('monthly', month)).toBe(true)
      expect(costFallsDueIn('weekly', month)).toBe(true)
    }
  })

  it('skips the months a quarterly, half-yearly or yearly cost is not due', () => {
    expect(costFallsDueIn('quarterly', '2026-04')).toBe(true)
    expect(costFallsDueIn('quarterly', '2026-05')).toBe(false)
    expect(costFallsDueIn('halfYearly', '2026-07')).toBe(true)
    expect(costFallsDueIn('halfYearly', '2026-02')).toBe(false)
    expect(costFallsDueIn('yearly', '2027-01')).toBe(true)
    expect(costFallsDueIn('yearly', '2026-12')).toBe(false)
  })
})

describe('nextPostMonth', () => {
  it('is next month for a monthly cost, across the year', () => {
    expect(nextPostMonth('monthly', '2026-11')).toBe('2026-12')
    expect(nextPostMonth('monthly', '2026-12')).toBe('2027-01')
  })

  it('skips to the next due month otherwise', () => {
    expect(nextPostMonth('quarterly', '2026-11')).toBe('2027-01')
    expect(nextPostMonth('quarterly', '2026-01')).toBe('2026-04')
    expect(nextPostMonth('halfYearly', '2026-03')).toBe('2026-07')
    expect(nextPostMonth('yearly', '2026-01')).toBe('2027-01')
  })
})

describe('postMonthOf', () => {
  it('reads the UTC calendar', () => {
    expect(postMonthOf(Date.UTC(2026, 11, 1, 4, 23))).toBe('2026-12')
    expect(postMonthOf(Date.UTC(2027, 0, 31, 23, 59))).toBe('2027-01')
    expect(isPostMonth('2026-12')).toBe(true)
    expect(isPostMonth('2026-13')).toBe(false)
    expect(isPostMonth('2026-12-01')).toBe(false)
  })
})

describe('postedCents', () => {
  it('posts the cost, and a weekly cost its month', () => {
    expect(postedCents({ amountCents: 14_800, frequency: 'monthly' })).toBe(
      14_800,
    )
    expect(postedCents({ amountCents: 60_000, frequency: 'yearly' })).toBe(
      60_000,
    )
    // €10 a week is €520 a year, €43.33 a month.
    expect(postedCents({ amountCents: 1000, frequency: 'weekly' })).toBe(4333)
  })
})

describe('potCategoryForCost', () => {
  it('keeps transport and files the rest under other', () => {
    expect(potCategoryForCost('transport')).toBe('transport')
    expect(potCategoryForCost('utilities')).toBe('other')
    expect(potCategoryForCost('housing')).toBe('other')
  })
})

describe('postedSplit', () => {
  it('turns whole percents into shares that add up', () => {
    expect(
      postedSplit(14_800, 'anne', [
        { participantId: 'anne', percent: 50 },
        { participantId: 'bram', percent: 50 },
      ]),
    ).toEqual({
      mode: 'shares',
      parts: [
        { participantId: 'anne', shares: 50, owedCents: 7400 },
        { participantId: 'bram', shares: 50, owedCents: 7400 },
      ],
    })
  })

  it('gives the rounding cents to the payer', () => {
    const split = postedSplit(1001, 'bram', [
      { participantId: 'anne', percent: 60 },
      { participantId: 'bram', percent: 40 },
    ])
    expect(split?.parts.map((part) => part.owedCents)).toEqual([600, 401])
  })

  it('uses exact amounts for a percent that is not whole', () => {
    const split = postedSplit(10_000, 'anne', [
      { participantId: 'anne', percent: 33.5 },
      { participantId: 'bram', percent: 66.5 },
    ])
    expect(split).toEqual({
      mode: 'exact',
      parts: [
        { participantId: 'anne', owedCents: 3350 },
        { participantId: 'bram', owedCents: 6650 },
      ],
    })
  })

  it('leaves out a share of zero, and refuses what cannot be split', () => {
    expect(
      postedSplit(500, 'anne', [
        { participantId: 'anne', percent: 100 },
        { participantId: 'bram', percent: 0 },
      ])?.parts,
    ).toEqual([{ participantId: 'anne', shares: 100, owedCents: 500 }])
    expect(postedSplit(500, 'anne', [])).toBeNull()
    expect(
      postedSplit(500, 'anne', [{ participantId: 'anne', percent: 90 }]),
    ).toBeNull()
  })
})
