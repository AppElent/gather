import { describe, expect, test } from 'vitest'
import { amsterdamDayHours } from './energyUsage'
import { type UsageComparePeriod, usageCompare } from './energyUsageCompare'
import {
  type UsageDayRow,
  type UsagePeriodKind,
  usageComparePlan,
  usagePeriodDays,
} from './energyUsagePresent'
import { en } from './messages/en'
import { nl } from './messages/nl'

const HOUR_MS = 3_600_000

function row(day: string, kwh: number | null): UsageDayRow {
  return {
    day,
    hasData: kwh !== null,
    estimated: false,
    importKwh: kwh ?? 0,
    exportKwh: 0,
    consumptionKwh: kwh ?? 0,
    gasM3: null,
    costWithoutNet: null,
    costStatus: 'noContract',
  }
}

/** Days with `kwh` each; `without` lists the day numbers that have no data. */
function days(
  kind: 'week' | 'month',
  period: string,
  kwh: number,
  without: readonly number[] = [],
  until = '9999',
): UsageComparePeriod {
  return {
    hasHourly: true,
    hours: [],
    days: usagePeriodDays(kind, period).map((day, index) =>
      row(day, day > until || without.includes(index + 1) ? null : kwh),
    ),
  }
}

/** A day with `kwh` an hour; `has` says which hours from midnight have data. */
function hours(
  day: string,
  kwh: number,
  has: (index: number) => boolean = () => true,
): UsageComparePeriod {
  const list = amsterdamDayHours(day).map((hourStart, index) => ({
    hourStart,
    hasData: has(index),
    importKwh: kwh,
    exportKwh: 0,
    consumptionKwh: kwh,
  }))
  const total = list.filter((hour) => hour.hasData).length * kwh
  return { hasHourly: true, hours: list, days: [row(day, total || null)] }
}

function compare(
  kind: UsagePeriodKind,
  period: string,
  periods: (UsageComparePeriod | null)[],
  { today = '2026-12-09', now = 0, words = en.energy, locale = 'en' } = {},
) {
  return usageCompare({
    kind,
    plan: usageComparePlan(kind, period, today, words, locale),
    periods,
    today,
    now,
    words,
    locale,
  })
}

const kwh = (result: ReturnType<typeof compare>) =>
  result?.rows.map((each) => (each.kwh === null ? null : Number(each.kwh.toFixed(2))))

describe('a day', () => {
  const DAY = '2026-12-09'
  const now = (amsterdamDayHours(DAY)[19] as number) + 55 * 60_000

  test('still running: each up to the hour it is', () => {
    const result = compare(
      'day',
      DAY,
      [hours(DAY, 1, (index) => index < 19), hours('2026-12-02', 2), null],
      { now, words: nl.energy, locale: 'nl' },
    )
    expect(result?.title).toBe('Vergeleken, t/m 19:00')
    expect(kwh(result)).toEqual([19, 38, null])
    expect(result?.note).toBeNull()
  })

  test('an hour without data counts in none, and the card says so', () => {
    const result = compare('day', DAY, [
      hours(DAY, 1, (index) => index !== 2 && index !== 3),
      hours('2026-12-02', 1),
      hours('2025-12-10', 1, (index) => index !== 5),
    ], { today: '2026-12-20' })
    expect(result?.title).toBe('Compared')
    expect(kwh(result)).toEqual([21, 21, 21])
    expect(result?.note).toBe(en.energy.usage.compareSharedHours)
  })

  test('hours not in yet only move the hour compared up to', () => {
    const result = compare(
      'day',
      DAY,
      [hours(DAY, 1, (index) => index < 12), hours('2026-12-02', 1), null],
      { now },
    )
    expect(result?.title).toBe('Compared, up to 12:00')
    expect(kwh(result)).toEqual([12, 12, null])
    expect(result?.note).toBeNull()
  })

  test('a day with a few hours has no figure and takes nothing away', () => {
    const result = compare('day', DAY, [
      hours(DAY, 1),
      hours('2026-12-02', 1, (index) => index > 20),
      hours('2025-12-10', 1),
    ], { today: '2026-12-20' })
    expect(kwh(result)).toEqual([24, null, 24])
    expect(result?.note).toBeNull()
  })

  test('a day over keeps its own total, also next to typed readings', () => {
    const typed = { hasHourly: true, hours: hours('2025-12-10', 1, () => false).hours, days: [row('2025-12-10', 7)] }
    const result = compare('day', DAY, [hours(DAY, 1), hours('2026-12-02', 1), typed], {
      today: '2026-12-20',
    })
    expect(kwh(result)).toEqual([24, 24, 7])
  })

  test('a running day with typed readings only has no hour to stop at', () => {
    const typed = { hasHourly: false, hours: [], days: [row(DAY, 7)] }
    expect(compare('day', DAY, [typed, typed, typed], { now })).toBeNull()
  })

  // The clock goes on an hour at 02:00 on 29 March 2026, and back on 25 October.
  test.each([
    ['2026-03-29', '2026-03-22', 5],
    ['2026-10-25', '2026-10-18', 7],
  ])('%s at half past six is cut at 06:00 on the clock', (day, before, elapsed) => {
    const at = (amsterdamDayHours(day)[elapsed] as number) + HOUR_MS / 2
    const result = compare(
      'day',
      day,
      [hours(day, 1, (index) => index < elapsed), hours(before, 1), null],
      { today: day, now: at },
    )
    expect(result?.title).toBe('Compared, up to 06:00')
    expect(kwh(result)).toEqual([elapsed, 6, null])
  })
})

describe('a week and a month', () => {
  test('missing days never read as a saving', () => {
    const result = compare('week', '2026-W48', [
      days('week', '2026-W48', 5, [4, 5]),
      days('week', '2026-W47', 5),
      days('week', '2025-W48', 5),
    ])
    expect(kwh(result)).toEqual([25, 25, 25])
    expect(result?.note).toBe(en.energy.usage.compareSharedDays)
  })

  test('a gap is not worth a note when no other period has a figure', () => {
    const result = compare('week', '2026-W48', [
      days('week', '2026-W48', 5, [1, 2]),
      days('week', '2026-W47', 5, [1, 2, 3, 4, 5, 6, 7]),
      null,
    ])
    expect(kwh(result)).toEqual([25, null, null])
    expect(result?.note).toBeNull()
  })

  test('a running week is cut at a weekday', () => {
    const periods = [
      days('week', '2026-W50', 5, [], '2026-12-09'),
      days('week', '2026-W49', 5),
      null,
    ]
    const result = compare('week', '2026-W50', periods, { words: nl.energy, locale: 'nl' })
    expect(result?.title).toBe('Vergeleken, t/m woensdag')
    expect(kwh(result)).toEqual([15, 15, null])
  })

  test('a running month stops where the shortest month ends', () => {
    const result = compare(
      'month',
      '2026-03',
      [days('month', '2026-03', 1), days('month', '2026-02', 1), days('month', '2025-03', 1)],
      { today: '2026-03-31' },
    )
    expect(result?.title).toBe('Compared, 1 to 28')
    expect(kwh(result)).toEqual([28, 28, 28])
    const leap = compare(
      'month',
      '2028-02',
      [days('month', '2028-02', 1), days('month', '2028-01', 1), days('month', '2027-02', 1)],
      { today: '2028-02-29' },
    )
    expect(leap?.title).toBe('Compared, 1 to 28')
    expect(kwh(leap)).toEqual([28, 28, 28])
  })

  test('a month that is over is compared whole', () => {
    const result = compare('month', '2026-03', [
      days('month', '2026-03', 1),
      days('month', '2026-02', 1),
      days('month', '2025-03', 1),
    ])
    expect(result?.title).toBe('Compared')
    expect(kwh(result)).toEqual([31, 28, 31])
    expect(result?.note).toBeNull()
  })

  test('nothing to compare without data in this period', () => {
    expect(
      compare('week', '2026-W48', [
        days('week', '2026-W48', 5, [1, 2, 3, 4, 5, 6, 7]),
        days('week', '2026-W47', 5),
        null,
      ]),
    ).toBeNull()
    expect(compare('week', '2026-W48', [null, null, null])).toBeNull()
  })
})
