import { describe, expect, test } from 'vitest'
import {
  addEnergyWeeks,
  amsterdamDayHours,
  energyWeekDays,
  energyWeekOf,
  energyWeekYearEarlier,
  isEnergyWeek,
} from './energyUsage'
import {
  type UsageCompareRow,
  type UsageDayRow,
  type UsageHourRow,
  usageBars,
  usageCallout,
  usageComparePlan,
  usageCompareSentence,
  usageCompareTitle,
  usageCompareWidths,
  usageCutKwh,
  usageCutOf,
  usageDaySentence,
  usageDaySlots,
  usageEmptyReason,
  usageEuroTotals,
  usageFirstFocus,
  usageHourSentence,
  usageHourSlots,
  usageMissingHours,
  usageMissingNote,
  usagePeriodOf,
  usagePeriodTitle,
} from './energyUsagePresent'
import { en } from './messages/en'
import { nl } from './messages/nl'

/** Verbruik's charts (APP-1313, designs/energy/usage_final.md). */

describe('ISO weeks', () => {
  test('a day belongs to the week its Thursday decides', () => {
    expect(energyWeekOf('2026-12-09')).toBe('2026-W50')
    expect(energyWeekOf('2026-11-30')).toBe('2026-W49')
    expect(energyWeekOf('2026-12-06')).toBe('2026-W49')
    // 29 December 2025 is a Monday whose Thursday is in 2026.
    expect(energyWeekOf('2025-12-29')).toBe('2026-W01')
    // 1 January 2027 is a Friday: still 2026's week 53.
    expect(energyWeekOf('2027-01-01')).toBe('2026-W53')
  })

  test('a week is Monday to Sunday', () => {
    expect(energyWeekDays('2026-W49')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ])
    expect(energyWeekDays('2026-W01')[0]).toBe('2025-12-29')
  })

  test('steps across years and checks which weeks exist', () => {
    expect(addEnergyWeeks('2026-W01', -1)).toBe('2025-W52')
    expect(addEnergyWeeks('2026-W53', 1)).toBe('2027-W01')
    expect(isEnergyWeek('2026-W53')).toBe(true)
    expect(isEnergyWeek('2025-W53')).toBe(false)
    expect(isEnergyWeek('2026-W00')).toBe(false)
    expect(isEnergyWeek('2026-49')).toBe(false)
    expect(energyWeekYearEarlier('2026-W53')).toBe('2025-W52')
    expect(energyWeekYearEarlier('2026-W49')).toBe('2025-W49')
  })
})

const DAY = '2026-12-09'
const HOURS = amsterdamDayHours(DAY)
const at = (index: number) => HOURS[index] as number

function hour(index: number, changes: Partial<UsageHourRow> = {}): UsageHourRow {
  return {
    hourStart: at(index),
    hasData: true,
    importKwh: 0.3,
    exportKwh: 0,
    consumptionKwh: 0.3,
    importCents: 8,
    exportCents: 0,
    importEurPerKwh: 0.24,
    ...changes,
  }
}

function day(date: string, changes: Partial<UsageDayRow> = {}): UsageDayRow {
  return {
    day: date,
    hasData: true,
    estimated: false,
    importKwh: 8,
    exportKwh: 0,
    consumptionKwh: 10,
    gasM3: 2,
    costWithoutNet: { importCents: 250, exportCents: -20 },
    costStatus: 'ok',
    ...changes,
  }
}

describe('the stacked bar', () => {
  test('splits the home’s use into grid and solar, export below, nothing twice', () => {
    const now = at(19) + 55 * 60_000
    const slots = usageHourSlots(
      DAY,
      [
        hour(0),
        hour(12, { importKwh: 0.1, consumptionKwh: 0.5, exportKwh: 1 }),
        hour(19),
      ],
      now,
    )
    expect(slots[12]).toMatchObject({ gridKwh: 0.1, exportKwh: 1, state: 'past' })
    expect(slots[12]?.selfKwh).toBeCloseTo(0.4)
    expect(slots[19]?.state).toBe('running')
    expect(slots[20]?.state).toBe('future')
    // A past hour without data is a gap, told apart from one still to come.
    expect(slots[5]?.state).toBe('missing')
    const early = usageHourSlots(DAY, [hour(0), hour(2)], at(5) + 1)
    // Today the hours after the last one in are not in yet, not a gap.
    expect(early.slice(0, 6).map((slot) => slot.state)).toEqual([
      'past',
      'missing',
      'past',
      'future',
      'future',
      'running',
    ])
    const bars = usageBars(slots, 'kwh')
    // Export is the tallest: 1 kWh sets the scale on both sides.
    expect(bars[12]).toMatchObject({ below: 1 })
    expect(bars[12]?.lower).toBeCloseTo(0.1)
    expect(bars[20]).toMatchObject({ lower: 0, upper: 0, below: 0, state: 'future' })
  })

  test('in euro draws the import cost above and what export earned below', () => {
    const slots = usageHourSlots(DAY, [hour(0, { exportCents: -4, exportKwh: 0.2 })], at(23))
    const bars = usageBars(slots, 'euro')
    expect(bars[0]).toMatchObject({ lower: 1, below: 0.5 })
    expect(slots[0]?.exportCents).toBe(4)
  })

  test('days take their cost before net metering, only when it is complete', () => {
    const slots = usageDaySlots(
      [
        day('2026-12-07'),
        day('2026-12-08', { costStatus: 'noPrices' }),
        day('2026-12-09'),
        day('2026-12-10', { hasData: false }),
      ],
      '2026-12-09',
    )
    expect(slots.map((slot) => slot.state)).toEqual(['past', 'past', 'running', 'future'])
    expect(slots[0]).toMatchObject({ importCents: 250, exportCents: 20, selfKwh: 2 })
    expect(slots[1]?.importCents).toBeNull()
  })
})

describe('the callout', () => {
  test('an hour says what was used, what came from the sun and the price', () => {
    const slots = usageHourSlots(
      DAY,
      [hour(10, { importKwh: 0.26, consumptionKwh: 0.48 })],
      at(23),
    )
    const callout = usageCallout(slots[10] as never, 'kwh', nl.energy, 'nl')
    expect(callout.value).toBe('0,48 kWh verbruikt · 0,22 kWh zon')
    expect(callout.period.replace(/\u00a0/g, ' ')).toBe('10:00–11:00 · € 0,24 per kWh')
    expect(callout.spoken).toBe(`${callout.period}, ${callout.value}`)
  })

  test('the running hour says so far, an hour to come is not known yet', () => {
    const slots = usageHourSlots(DAY, [hour(19)], at(19) + 60_000)
    expect(usageCallout(slots[19] as never, 'kwh', en.energy, 'en').period).toBe(
      '19:00–20:00 · €0.24 per kWh · so far',
    )
    expect(usageCallout(slots[20] as never, 'kwh', en.energy, 'en').value).toBe(
      'Not known yet',
    )
    expect(usageCallout(slots[3] as never, 'kwh', en.energy, 'en').value).toBe('No data')
    expect(usageCallout(slots[23] as never, 'kwh', en.energy, 'en').period).toContain(
      '23:00–24:00',
    )
  })

  test('in euro and for gas', () => {
    const [slot] = usageDaySlots([day('2026-12-08')], '2026-12-09')
    expect(usageCallout(slot as never, 'euro', en.energy, 'en').value).toBe(
      '€2.50 from the grid · €0.20 earned',
    )
    expect(usageCallout(slot as never, 'gas', en.energy, 'en').value).toBe('2.00 m³')
  })

  test('focus lands on the running bar, else the last with a figure', () => {
    const slots = usageHourSlots(DAY, [hour(0), hour(1)], at(19) + 1)
    expect(usageFirstFocus(slots)).toBe(19)
    const past = usageHourSlots(DAY, [hour(0), hour(1)], at(23) + 3_600_000)
    expect(usageFirstFocus(past)).toBe(1)
  })
})

describe('what a chart says', () => {
  test('a day: the peak so far and when power went back', () => {
    const slots = usageHourSlots(
      DAY,
      [
        hour(8),
        hour(11, { exportKwh: 0.6 }),
        hour(13, { exportKwh: 0.4 }),
        hour(18, { importKwh: 1.4, consumptionKwh: 1.4 }),
      ],
      at(19) + 1,
    )
    expect(usageHourSentence(slots, 'kwh', true, nl.energy, 'nl')).toBe(
      'Piek tot nu: 18:00, 1,40 kWh. Tussen 11:00 en 14:00 ging 1,0 kWh terug het net op.',
    )
  })

  test('a week names its busiest and quietest day; the running day waits', () => {
    const slots = usageDaySlots(
      [
        day('2026-12-07', { consumptionKwh: 12 }),
        day('2026-12-08', { consumptionKwh: 9 }),
        day('2026-12-09', { consumptionKwh: 3 }),
      ],
      '2026-12-09',
    )
    expect(usageDaySentence(slots, 'kwh', true, en.energy, 'en')).toBe(
      'Monday, December 7 was the busiest day: 12.0 kWh. Tuesday, December 8 the quietest: 9.0 kWh.',
    )
  })

  test('a partial day names its gap', () => {
    const slots = usageHourSlots(DAY, [hour(0), hour(4)], at(6))
    expect(usageMissingHours(slots, 'nl')).toEqual({ from: '01:00', to: '04:00' })
    expect(usageMissingHours(usageHourSlots(DAY, [], at(6)), 'nl')).toBeNull()
  })
})

describe('Vergeleken', () => {
  test('a running day compares the same hours, a running month the same days', () => {
    expect(usageCutOf([DAY], DAY, at(19) + 55 * 60_000)).toEqual({ hours: 19, days: null })
    expect(usageCutOf(['2026-12-08'], DAY, at(19))).toEqual({ hours: null, days: null })
    expect(
      usageCutOf(['2026-12-01', '2026-12-02', DAY, '2026-12-10'], DAY, 0),
    ).toEqual({ hours: null, days: 3 })
    const period = {
      hasHourly: true,
      hours: [hour(0), hour(1), hour(2, { consumptionKwh: 5 })],
      days: [day(DAY)],
    }
    expect(usageCutKwh(period, { hours: 2, days: null })).toBeCloseTo(0.6)
    expect(usageCutKwh(period, { hours: null, days: null })).toBe(10)
    expect(usageCutKwh({ ...period, hours: [], days: [] }, { hours: null, days: null })).toBeNull()
  })

  test('says the differences in one sentence, leaving out what has no figure', () => {
    const rows: UsageCompareRow[] = [
      { key: 'current', label: 'Vandaag', sub: '', what: 'vandaag', kwh: 9 },
      { key: 'previous', label: 'Vorige woensdag', sub: '', what: 'vorige woensdag', kwh: 10 },
      { key: 'yearEarlier', label: 'Een jaar eerder', sub: '', what: 'een jaar eerder', kwh: null },
    ]
    expect(usageCompareSentence(rows, nl.energy)).toBe('10% minder dan vorige woensdag.')
    expect(usageCompareWidths(rows)).toEqual([0.9, 1, 0])
    expect(
      usageCompareSentence([{ ...rows[0], kwh: null } as UsageCompareRow], nl.energy),
    ).toBeNull()
  })
})

describe('periods', () => {
  test('the chosen day carries into its week and month', () => {
    expect(usagePeriodOf('week', '2026-12-03')).toBe('2026-W49')
    expect(usagePeriodOf('month', '2026-12-03')).toBe('2026-12')
  })

  test('the stepper names the day, the week with its number, the month', () => {
    const say = (kind: 'day' | 'week' | 'month', period: string) =>
      usagePeriodTitle(kind, period, DAY, nl.energy, 'nl')
    expect(say('day', DAY)).toEqual({ label: 'Woensdag 9 december', sub: 'Vandaag' })
    // A small screen with larger text.
    expect(usagePeriodTitle('day', DAY, DAY, nl.energy, 'nl', true).label).toBe('Wo 9 dec')
    expect(say('day', '2026-12-08').sub).toBe('Gisteren')
    expect(say('day', '2026-12-01').sub).toBeNull()
    // Another year is named: "Dinsdag 9 december" alone could be any year.
    expect(say('day', '2025-12-09')).toEqual({ label: 'Dinsdag 9 december', sub: '2025' })
    expect(say('week', '2025-W50').sub).toBe('Week 50, 2025')
    expect(say('week', '2026-W49')).toEqual({ label: '30 nov – 6 dec', sub: 'Week 49' })
    expect(say('week', '2026-W50').sub).toBe('Week 50, lopend')
    expect(say('month', '2026-12')).toEqual({ label: 'December 2026', sub: 'Lopende maand' })
  })

  test('Vergeleken reads the weekday a week back and 364 days back', () => {
    const plan = usageComparePlan('day', DAY, DAY, nl.energy, 'nl')
    expect(plan.map((row) => row.period)).toEqual([DAY, '2026-12-02', '2025-12-10'])
    expect(plan[1]?.label).toBe('Vorige woensdag')
    expect(plan[1]?.what).toBe('vorige woensdag')
    expect(plan[2]?.sub).toBe('woensdag 10 dec 2025')
    const weeks = usageComparePlan('week', '2026-W50', DAY, nl.energy, 'nl')
    expect(weeks.map((row) => row.label)).toEqual(['Week 50', 'Week 49', 'Week 50, 2025'])
    const months = usageComparePlan('month', '2026-12', DAY, en.energy, 'en')
    expect(months.map((row) => row.period)).toEqual(['2026-12', '2026-11', '2025-12'])
    expect(usageCompareTitle({ hours: 19, days: null }, 'day', DAY, nl.energy, 'nl')).toBe('Vergeleken, t/m 19:00')
    expect(usageCompareTitle({ hours: null, days: 9 }, 'month', DAY, nl.energy, 'nl')).toBe(
      'Vergeleken, 1 t/m 9',
    )
    // A week is cut at a weekday, not at "1 t/m 3".
    expect(usageCompareTitle({ hours: null, days: 3 }, 'week', DAY, nl.energy, 'nl')).toBe(
      'Vergeleken, t/m woensdag',
    )
    expect(usageCompareTitle({ hours: null, days: 3 }, 'week', DAY, en.energy, 'en')).toBe(
      'Compared, up to Wednesday',
    )
    expect(usageCompareTitle({ hours: null, days: null }, 'week', DAY, nl.energy, 'nl')).toBe('Vergeleken')
  })

  test('an empty period says why', () => {
    const week = energyWeekDays('2026-W40')
    expect(usageEmptyReason('2026-11-01', week, nl.energy, 'nl')).toBe(
      'De gegevens beginnen op 1 november 2026.',
    )
    expect(usageEmptyReason('2026-01-01', week, en.energy, 'en')).toBe(
      en.energy.usage.emptyGap,
    )
    expect(usageEmptyReason(null, week, en.energy, 'en')).toBe(en.energy.usage.emptyNone)
  })

  test('a partial period names what is missing, and euro adds up the priced slots', () => {
    const slots = usageHourSlots(DAY, [hour(0), hour(3)], at(6) + 1)
    expect(usageMissingNote(slots, en.energy, 'en')).toBe(
      '01:00 to 03:00 is missing: the source sent no data. The total leaves those hours out.',
    )
    const days = usageDaySlots(
      [day('2026-12-01'), day('2026-12-02', { hasData: false }), day('2026-12-03')],
      DAY,
    )
    expect(usageMissingNote(days, en.energy, 'en')).toMatch(/^Days without data: 1;/)
    expect(usageEuroTotals(slots)).toEqual({ importCents: 16, exportCents: 0 })
  })
})
