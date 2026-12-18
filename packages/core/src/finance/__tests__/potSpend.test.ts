import { describe, expect, it } from 'vitest'

import { potSpend } from '../pots'

describe('potSpend', () => {
  it('totals each category, largest first, and leaves out empty ones', () => {
    const { categories } = potSpend([
      { amountCents: 18_400, date: '2026-11-15', category: 'food' },
      { amountCents: 48_000, date: '2026-11-13', category: 'stay' },
      { amountCents: 2_000, date: '2026-11-14', category: 'food' },
    ])
    expect(categories).toEqual([
      { key: 'stay', cents: 48_000 },
      { key: 'food', cents: 20_400 },
    ])
  })

  it('hides the months when every expense falls in one month', () => {
    const { months } = potSpend([
      { amountCents: 100, date: '2026-11-01', category: 'other' },
      { amountCents: 200, date: '2026-11-30', category: 'other' },
    ])
    expect(months).toEqual([])
  })

  it('totals each month, newest first', () => {
    const { months } = potSpend([
      { amountCents: 100, date: '2026-10-31', category: 'other' },
      { amountCents: 200, date: '2026-12-01', category: 'food' },
      { amountCents: 300, date: '2026-10-01', category: 'food' },
    ])
    expect(months).toEqual([
      { key: '2026-12', cents: 200 },
      { key: '2026-10', cents: 400 },
    ])
  })

  it('has nothing to show for a pot without expenses', () => {
    expect(potSpend([])).toEqual({ categories: [], months: [] })
  })
})
