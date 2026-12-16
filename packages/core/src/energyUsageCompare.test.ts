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

/** A day known from typed readings only: a total, and no hour measured. */
function typedDay(day: string, kwh: number): UsageComparePeriod {
  return { ...hours(day, 1, () => false), days: [row(day, kwh)] }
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

  test('caught-up solar cannot make a partial day look like a saving', () => {
    const recovered = (day: string, through: number): UsageComparePeriod => ({
      hasHourly: true,
      days: [row(day, through)],
      hours: hours(day, 1).hours.map((hour, index) => ({
        ...hour,
        usageMeasured: index !== 10 && index < through,
        usageCounted: index < through,
      })),
    })
    const past = { today: '2026-12-20' }
    const before = '2026-12-02'
    // The total includes solar from 10:00, so the measured hours alone
    // cannot reproduce it. The last six hours still have no grid reading.
    expect(compare('day', DAY, [recovered(DAY, 18), hours(before, 1), null], past)).toBeNull()
    expect(kwh(compare('day', DAY, [hours(DAY, 1), recovered(before, 18), null], past)))
      .toEqual([24, null, null])
    expect(kwh(compare('day', DAY, [recovered(DAY, 24), hours(before, 1), null], past)))
      .toEqual([24, 24, null])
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
    const typed = typedDay('2025-12-10', 7)
    const result = compare('day', DAY, [hours(DAY, 1), hours('2026-12-02', 1), typed], {
      today: '2026-12-20',
    })
    expect(kwh(result)).toEqual([24, 24, 7])
  })

  test('a gap on an excluded day does not rule out a typed comparison', () => {
    const gap = hours('2026-12-02', 2, (index) => index !== 4)
    const result = compare('day', DAY, [
      hours(DAY, 1),
      { ...gap, days: gap.days.map((day) => ({ ...day, solarUnmeasured: true })) },
      typedDay('2025-12-10', 20),
    ], { today: '2026-12-20' })
    expect(kwh(result)).toEqual([24, null, 20])
  })

  test('a running day with typed readings only has no hour to stop at', () => {
    const typed = { hasHourly: false, hours: [], days: [row(DAY, 7)] }
    expect(compare('day', DAY, [typed, typed, typed], { now })).toBeNull()
  })

  // The clock goes on an hour at 02:00 on 29 March 2026, and back on 25
  // October: 02:00 is then in none of the rows, so the same use stays the same.
  test.each([
    ['2026-03-29', '2026-03-22', 3, '04:00', 3],
    ['2026-03-29', '2026-03-22', 5, '06:00', 5],
    ['2026-04-05', '2026-03-29', 4, '04:00', 3],
    ['2026-10-25', '2026-10-18', 4, '02:00', 2],
    ['2026-10-25', '2026-10-18', 7, '06:00', 5],
    ['2026-11-01', '2026-10-25', 6, '06:00', 5],
  ])('%s next to %s, %i hours in, compares the same hours', (day, before, elapsed, until, same) => {
    const at = (amsterdamDayHours(day)[elapsed] as number) + HOUR_MS / 2
    const result = compare(
      'day',
      day,
      [hours(day, 1, (index) => index < elapsed), hours(before, 1), null],
      { today: day, now: at },
    )
    expect(result?.title).toBe(`Compared, up to ${until}`)
    expect(kwh(result)).toEqual([same, same, null])
  })

  test('a day over on which the clock changed compares the same hours, and says so', () => {
    const result = compare(
      'day',
      '2026-03-29',
      [hours('2026-03-29', 1), hours('2026-03-22', 1), hours('2025-03-30', 1)],
      { today: '2026-04-20' },
    )
    expect(kwh(result)).toEqual([23, 23, 23])
    expect(result?.note).toBe(en.energy.usage.compareSharedHours)
  })

  // Seen on the Sample household: its readings a year earlier have no hours.
  test.each([
    ['2026-03-29', '2026-03-22', '2025-03-30', 23],
    ['2026-10-25', '2026-10-18', '2025-10-26', 23],
  ])('%s is compared by the hour next to a day with typed readings only', (day, before, yearAgo, same) => {
    const result = compare('day', day, [hours(day, 1), hours(before, 1), typedDay(yearAgo, 14)], {
      today: '2026-11-20',
    })
    expect(kwh(result)).toEqual([same, same, null])
    expect(result?.note).toBe(en.energy.usage.compareSharedHours)
  })

  // At the same use an hour, 23 or 25 hours next to 24 is no saving and no rise.
  test.each([
    ['the clock-change day', '2026-03-29', '2026-03-22', [23, null, 23]],
    ['the clock-change day', '2026-10-25', '2026-10-18', [25, null, 25]],
    ['the day a week after it', '2026-04-05', '2026-03-29', [24, null, 24]],
    ['the day a week after it', '2026-11-01', '2026-10-25', [24, null, 24]],
  ])('%s, %s, is compared whole only with a day as long', (_, day, before, expected) => {
    const length = (each: string) => amsterdamDayHours(each).length
    const yearAgo = usageComparePlan('day', day, '2026-11-20', en.energy, 'en')[2]?.period ?? ''
    const typed = (each: string) => typedDay(each, length(each))
    expect(length(yearAgo)).toBe(expected[2])
    for (const current of [hours(day, 1), typed(day)]) {
      const result = compare('day', day, [current, typed(before), typed(yearAgo)], {
        today: '2026-11-20',
      })
      expect(kwh(result)).toEqual(expected)
    }
    const result = compare('day', day, [typed(day), hours(before, 1), null], {
      today: '2026-11-20',
    })
    expect(kwh(result)).toEqual([expected[0], null, null])
  })

  test('a day with typed readings only is never compared with part of a day', () => {
    const result = compare('day', DAY, [
      typedDay(DAY, 14),
      hours('2026-12-02', 1, (index) => index < 13),
      typedDay('2025-12-10', 12),
    ], { today: '2026-12-20' })
    expect(kwh(result)).toEqual([14, null, 12])
  })

  // As on the Sample household: solar by the hour, the grid from readings.
  test('hours that are only part of a day typed readings fill are no hours to compare', () => {
    const solarOnly = (each: string) => ({
      ...hours(each, 0.4),
      days: [row(each, 14)],
    })
    const changed = compare(
      'day',
      '2026-03-29',
      [hours('2026-03-29', 1), hours('2026-03-22', 1), solarOnly('2025-03-30')],
      { today: '2026-11-20' },
    )
    expect(kwh(changed)).toEqual([23, 23, null])
    // Whole days are still equal things.
    const whole = compare(
      'day',
      DAY,
      [hours(DAY, 1), hours('2026-12-02', 1), solarOnly('2025-12-10')],
      { today: '2026-12-20' },
    )
    expect(kwh(whole)).toEqual([24, 24, 14])
  })

  test('two days that share no hours never cost the card', () => {
    const result = compare('day', DAY, [
      hours(DAY, 1),
      hours('2026-12-02', 1, (index) => index < 13),
      hours('2025-12-10', 1, (index) => index >= 10),
    ], { today: '2026-12-20' })
    expect(kwh(result)).toEqual([14, null, 14])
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

  test.each([
    ['week', '2026-W50', '2026-W49', 2],
    ['month', '2026-12', '2026-11', 8],
  ] as const)('a grid-only day outside the running %s comparison does not hide it', (kind, period, before, end) => {
    const gridOnly = (key: string, index: number) => {
      const data = days(kind, key, 2)
      return {
        ...data,
        days: data.days.map((day, i) => i === index ? { ...day, solarUnmeasured: true } : day),
      }
    }
    const current = gridOnly(period, end)
    expect(kwh(compare(kind, period, [current, gridOnly(before, end), null]))).toEqual([
      end * 2, end * 2, null,
    ])
    expect(kwh(compare(kind, period, [current, gridOnly(before, end - 1), null]))).toEqual([
      end * 2, null, null,
    ])
    expect(compare(kind, period, [gridOnly(period, end - 1), days(kind, before, 2), null])).toBeNull()
  })

  test('a running week compares only completed days', () => {
    const periods = [
      days('week', '2026-W50', 5, [], '2026-12-09'),
      days('week', '2026-W49', 6),
      days('week', '2025-W50', 7),
    ]
    const result = compare('week', '2026-W50', periods, { words: nl.energy, locale: 'nl' })
    expect(result?.title).toBe('Vergeleken, t/m dinsdag')
    expect(kwh(result)).toEqual([10, 12, 14])
  })

  test('a running month compares only completed days', () => {
    const result = compare(
      'month',
      '2026-12',
      [days('month', '2026-12', 2), days('month', '2026-11', 3), days('month', '2025-12', 4)],
      { words: nl.energy, locale: 'nl' },
    )
    expect(result?.title).toBe('Vergeleken, 1 t/m 8')
    expect(kwh(result)).toEqual([16, 24, 32])
  })

  test.each([
    ['week', '2026-W50', '2026-W49', '2026-12-07'],
    ['month', '2026-12', '2026-11', '2026-12-01'],
  ] as const)('no comparison on the first day of a %s', (kind, period, before, today) => {
    const periods = [days(kind, period, 1, [], today), days(kind, before, 2), null]
    expect(compare(kind, period, periods, { today })).toBeNull()
  })

  test('a completed week includes Sunday', () => {
    const result = compare('week', '2026-W49', [
      days('week', '2026-W49', 2),
      days('week', '2026-W48', 3),
      null,
    ], { today: '2026-12-07' })
    expect(result?.title).toBe('Compared')
    expect(kwh(result)).toEqual([14, 21, null])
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

  test('a month with a gap leaves out the days a shorter one does not have', () => {
    const result = compare('month', '2026-03', [
      days('month', '2026-03', 1, [5]),
      days('month', '2026-02', 1),
      days('month', '2025-03', 1),
    ])
    expect(kwh(result)).toEqual([27, 27, 27])
    expect(result?.note).toBe(en.energy.usage.compareSharedDays)
  })

  test('a period with a day solar did not measure is left out, as one without data (APP-1439)', () => {
    const gridOnly = (period: UsageComparePeriod, day: number): UsageComparePeriod => ({
      ...period,
      days: period.days.map((each, index) =>
        index + 1 === day ? { ...each, solarUnmeasured: true } : each,
      ),
    })
    const result = compare('week', '2026-W48', [
      days('week', '2026-W48', 5),
      gridOnly(days('week', '2026-W47', 2), 3),
      days('week', '2025-W48', 4),
    ])
    expect(kwh(result)).toEqual([35, null, 28])
    expect(
      compare('week', '2026-W48', [
        gridOnly(days('week', '2026-W48', 5), 1),
        days('week', '2026-W47', 5),
        null,
      ]),
    ).toBeNull()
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
