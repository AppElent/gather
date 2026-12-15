import { describe, expect, test } from 'vitest'
import { usageCallout } from './energyCalloutPresent'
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
  usageChartLabel,
  usageChartTotal,
  usageComparePlan,
  usageCompareSentence,
  usageCompareWidths,
  usageDaySentence,
  usageDaySlots,
  usageEmptyReason,
  usageEuroSplit,
  usageEuroTotals,
  usageEuroTurns,
  usageFirstFocus,
  usageHourSentence,
  usageHourSlots,
  usageMissingHours,
  usageMissingNotes,
  usagePeriodKwh,
  usagePeriodOf,
  usagePeriodTitle,
  usageSlotState,
  usageSplitDay,
  usageUnpricedNote,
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
    expect(usageEuroTurns(slots)).toBe(false)
  })

  test('export that costs money is a cost, import that is paid for is not', () => {
    // 20 cents of import, and 10 cents charged for sending power back.
    const slots = usageHourSlots(
      DAY,
      [
        hour(0, { importCents: 20, exportCents: 10, exportKwh: 1 }),
        hour(1, { importCents: -10, exportCents: 0 }),
      ],
      at(2),
    )
    const bars = usageBars(slots, 'euro')
    expect(bars[0]?.lower).toBeCloseTo(2 / 3)
    expect(bars[0]?.upper).toBeCloseTo(1 / 3)
    expect(bars[0]?.below).toBe(0)
    expect(bars[1]).toMatchObject({ lower: 0, upper: 0, below: 0 })
    expect(bars[1]?.belowGrid).toBeCloseTo(1 / 3)
    expect(usageEuroTurns(slots)).toBe(true)
    expect(usageEuroTotals(slots.slice(0, 1))).toEqual({ importCents: 20, exportCents: -10 })
    const say = (index: number) =>
      usageCallout(slots[index] as never, 'euro', en.energy, 'en').value
    expect(say(0)).toBe('€0.20 from the grid · €0.10 for export')
    expect(say(1)).toBe('€0.10 received for grid power')
    expect(usageEuroSplit({ importCents: 20, exportCents: -10 }, en.energy, 'en')).toBe(
      '€0.20 from the grid, €0.10 paid for export.',
    )
    expect(usageEuroSplit({ importCents: 20, exportCents: 5 }, en.energy, 'en')).toBe(
      '€0.20 from the grid, €0.05 back for export.',
    )
  })

  test('a measured hour without a price is a gap in euro, and is counted', () => {
    const slots = usageHourSlots(
      DAY,
      [
        hour(0),
        hour(1, { importCents: null, exportCents: null }),
        hour(2, { exportKwh: 1, exportCents: null }),
      ],
      at(3),
    )
    expect(usageBars(slots, 'kwh')[1]?.state).toBe('past')
    expect(usageBars(slots, 'euro').slice(0, 3).map((bar) => bar.state)).toEqual([
      'past',
      'missing',
      'missing',
    ])
    expect(usageUnpricedNote(slots, en.energy)).toBe(
      'Hours without a price: 2. The total leaves them out.',
    )
    expect(usageUnpricedNote(slots.slice(0, 1), en.energy)).toBeNull()
    expect(usageEuroTotals(slots)).toEqual({ importCents: 8, exportCents: 0 })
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
      true,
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

  test('a running hour with nothing in yet is not 0 kWh', () => {
    const slots = usageHourSlots(DAY, [hour(18), hour(19, { hasData: false })], at(19) + 1)
    const callout = usageCallout(slots[19] as never, 'kwh', en.energy, 'en')
    expect(slots[19]?.state).toBe('running')
    expect(callout.value).toBe('Not known yet')
    expect(callout.period).not.toContain('so far')
  })

  test('in euro and for gas', () => {
    const [slot] = usageDaySlots([day('2026-12-08')], '2026-12-09', true)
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
      true,
    )
    expect(usageDaySentence(slots, 'kwh', true, en.energy, 'en')).toBe(
      'Monday, December 7 was the busiest day: 12.0 kWh. Tuesday, December 8 the quietest: 9.0 kWh.',
    )
  })

  test('a chart without a bar that stands out still says its total', () => {
    const days = ['2026-12-07', '2026-12-08'].map((date) => day(date, { exportKwh: 1 }))
    const slots = usageDaySlots(days, DAY, true)
    const sentence = usageDaySentence(slots, 'kwh', true, en.energy, 'en')
    expect(sentence).toBe('')
    const answer = { usedKwh: 20, selfKwh: 4, exportKwh: 2, euro: null }
    const total = usageChartTotal(answer, en.energy, 'en')
    expect(usageChartLabel('Per day', total, sentence)).toBe(
      'Per day: 20.0 kWh used, 4.0 kWh solar, 2.0 kWh returned.',
    )
    const euro = usageDaySentence(slots, 'euro', true, en.energy, 'en')
    expect(euro).toBe('')
    const costs = usageChartTotal({ ...answer, euro: usageEuroTotals(slots) }, en.energy, 'en')
    expect(usageChartLabel('Cost per day', costs, euro)).toBe(
      'Cost per day: €5.00 from the grid, €0.40 earned.',
    )
    const hours = usageHourSlots(DAY, [hour(0), hour(1)], at(2))
    expect(usageHourSentence(hours, 'euro', true, en.energy, 'en')).toBe('')
    expect(usageChartLabel('Per hour', '', 'No usage.')).toBe(
      'Per hour. No usage.',
    )
  })

  test('a partial day names its gap', () => {
    const slots = usageHourSlots(DAY, [hour(0), hour(4)], at(6))
    expect(usageMissingHours(slots, 'nl')).toEqual({ from: '01:00', to: '04:00' })
    expect(usageMissingHours(usageHourSlots(DAY, [], at(6)), 'nl')).toBeNull()
  })
})

describe('a silent grid meter (APP-1513)', () => {
  // 04:00 and 05:00 came in with 06:00's row: in the total, without a figure.
  // From 07:00 the meter is silent, and only gas goes on.
  const caughtUp = { usageMeasured: false, usageCounted: true, importKwh: 0, consumptionKwh: 0.4 }
  const silent = {
    usageMeasured: false,
    usageCounted: false,
    importKwh: 0,
    consumptionKwh: 0,
    importCents: null,
    gasM3: 0.1,
  }
  const slots = usageHourSlots(
    DAY,
    [
      ...[0, 1, 2, 3].map((index) => hour(index)),
      hour(4, caughtUp),
      hour(5, caughtUp),
      hour(6),
      ...[7, 8, 9].map((index) => hour(index, silent)),
    ],
    at(20) + 30 * 60_000,
  )

  test('an hour without its use is a gap in kWh, and still shows its gas', () => {
    expect(slots[4]).toMatchObject({
      state: 'missing',
      hasData: true,
      usageKnown: false,
      inTotal: true,
      gridKwh: 0,
      selfKwh: 0,
    })
    expect(slots[7]).toMatchObject({ state: 'missing', inTotal: false, gasM3: 0.1 })
    expect(usageSlotState(slots[7] as (typeof slots)[number], 'kwh')).toBe('missing')
    expect(usageSlotState(slots[7] as (typeof slots)[number], 'gas')).toBe('past')
    expect(usageBars(slots, 'kwh')[4]).toMatchObject({ lower: 0, upper: 0 })
    expect(usageCallout(slots[4] as (typeof slots)[number], 'kwh', en.energy, 'en').value).toBe(
      en.energy.usage.calloutNoData,
    )
  })

  test('touching a bar reports each meter independently while the grid is silent', () => {
    const running = usageHourSlots(DAY, [hour(7, silent)], at(7) + 1)
    for (const [bars, expected] of [[slots, 'No data'], [running, 'Not known yet']] as const) {
      const slot = bars[7] as (typeof slots)[number]
      const usage = usageCallout(slot, 'kwh', en.energy, 'en')
      expect(usage.value).toBe(expected)
      expect(usage.spoken).not.toContain('0.00 kWh')
      expect(usage.period).not.toContain('so far')
      expect(usageCallout(slot, 'gas', en.energy, 'en').value).toBe('0.10 m³')
    }
    const unpriced = usageHourSlots(DAY, [hour(0, { importCents: null })], at(2))
    expect(usageCallout(unpriced[0] as (typeof slots)[number], 'euro', en.energy, 'en').value).toBe(
      en.energy.usage.costNotAvailable,
    )
    const priced = slots[4] as (typeof slots)[number]
    expect(usageCallout(priced, 'euro', en.energy, 'en').value).toContain('from the grid')
  })

  test('a price can be the highest even without a usage figure', () => {
    const hours = usageHourSlots(DAY, [hour(0), hour(1, { ...caughtUp, importCents: 90 })], at(3))
    expect(usageHourSentence(hours, 'euro', false, en.energy, 'en')).toContain('01:00–02:00, €0.90')
    const days = usageDaySlots([
      day('2026-12-07'),
      day('2026-12-08', { usageMeasured: false, costWithoutNet: { importCents: 900, exportCents: 0 } }),
    ], DAY, true)
    expect(usageDaySentence(days, 'euro', true, en.energy, 'en')).toContain('€9.00')
  })

  test('says which hours the total leaves out and which it counts', () => {
    expect(usageMissingNotes(slots, en.energy, 'en')).toEqual([
      '07:00 to 20:00 is missing: the source sent no data. The total leaves those hours out.',
      '04:00 to 06:00 has no figure per hour. The total does count those hours.',
    ])
    // A day without a total says nothing about what it counts.
    expect(usageMissingNotes(slots, en.energy, 'en', { counted: false })).toHaveLength(1)
  })

  test('a day sent partly with another has no total, but its week does', () => {
    const split = day('2026-12-07', { usageMeasured: false, usageCounted: true, consumptionKwh: 7 })
    expect(usageSplitDay(split)).toBe(true)
    const totals = { consumptionKwh: 7, daysWithData: 1, usageDays: 1 }
    expect(usagePeriodKwh('day', { days: [split], totals })).toBeNull()
    expect(usagePeriodKwh('week', { days: [split], totals })).toBe(7)
    const days = usageDaySlots([day('2026-12-06'), split], DAY, true)
    expect(usageMissingNotes(days.slice(1), en.energy, 'en')).toEqual(
      usageMissingNotes(days, en.energy, 'en'),
    )
    expect(usageMissingNotes(days, en.energy, 'en')).toEqual([
      'Days without a figure of their own: 1; the source sent their use later, in one go. The total does count them.',
    ])
  })

  test('a week the grid meter was silent all of has no total', () => {
    const quiet = day('2026-12-07', { usageMeasured: false, usageCounted: false, consumptionKwh: 0 })
    expect(
      usagePeriodKwh('week', {
        days: [quiet],
        totals: { consumptionKwh: 0, daysWithData: 1, usageDays: 0 },
      }),
    ).toBeNull()
  })

  test('a HomeWizard hour of 0 kWh from the grid, without any row, is no gap', () => {
    // No meter stored a row for 03:00: the server knows its import was 0.
    const zero = {
      hasData: false,
      usageMeasured: true,
      usageCounted: true,
      importKwh: 0,
      consumptionKwh: 0,
      importCents: 0,
      exportCents: null,
    }
    const hours = usageHourSlots(
      DAY,
      [0, 1, 2, 4].map((index) => hour(index)).concat(hour(3, zero)),
      at(6),
    )
    expect(hours[3]).toMatchObject({ state: 'past', usageKnown: true, gridKwh: 0 })
    expect(usageSlotState(hours[3] as (typeof hours)[number], 'kwh')).toBe('past')
    expect(usageSlotState(hours[3] as (typeof hours)[number], 'euro')).toBe('past')
    expect(usageMissingNotes(hours, en.energy, 'en')).toEqual([])
  })

  test('an hour over that waits for the grid keeps its gas and its prices', () => {
    // 06:00 is over; its export and gas are in, its import not yet.
    const waiting = {
      usageMeasured: false,
      usageCounted: false,
      importKwh: 0,
      exportKwh: 0.5,
      consumptionKwh: 0,
      importCents: 0,
      exportCents: -6,
      gasM3: 0.2,
    }
    const hours = usageHourSlots(
      DAY,
      [0, 1, 2, 3, 4, 5].map((index) => hour(index)).concat(hour(6, waiting)),
      at(7) + 30 * 60_000,
    )
    const slot = hours[6] as (typeof hours)[number]
    expect(slot).toMatchObject({ state: 'future', hasData: true, gasM3: 0.2 })
    expect(usageSlotState(slot, 'kwh')).toBe('future')
    expect(usageSlotState(slot, 'gas')).toBe('past')
    expect(usageSlotState(slot, 'euro')).toBe('past')
    expect(usageEuroTotals(hours)).toEqual({ importCents: 6 * 8, exportCents: 6 })
    expect(usageMissingNotes(hours, en.energy, 'en')).toEqual([])
  })

  test('a server older than APP-1513 is read as it was: data is use', () => {
    const old = day('2026-12-07')
    expect(usageSplitDay(old)).toBe(false)
    expect(
      usagePeriodKwh('week', { days: [old], totals: { consumptionKwh: 10, daysWithData: 1 } }),
    ).toBe(10)
    expect(usageHourSlots(DAY, [hour(0)], at(2))[0]).toMatchObject({ usageKnown: true, state: 'past' })
  })
})

describe('Vergeleken', () => {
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
    expect(usageMissingNotes(slots, en.energy, 'en')).toEqual([
      '01:00 to 03:00 is missing: the source sent no data. The total leaves those hours out.',
      'Data up to 04:00; the hours after it are not in yet.',
    ])
    const days = usageDaySlots(
      [day('2026-12-01'), day('2026-12-02', { hasData: false }), day('2026-12-03')],
      DAY,
      true,
    )
    expect(usageMissingNotes(days, en.energy, 'en')).toEqual([
      expect.stringMatching(/^Days without data: 1;/),
    ])
    expect(usageEuroTotals(slots)).toEqual({ importCents: 16, exportCents: 0 })
  })

  test('two gaps apart are counted, never named as one stretch', () => {
    const slots = usageHourSlots(DAY, [hour(0), hour(2), hour(4)], at(5) + 1)
    expect(usageMissingNotes(slots, en.energy, 'en')).toEqual([
      expect.stringMatching(/^Hours without data: 2;/),
    ])
  })

  test('a meter that stopped is said at once and is a gap once nothing can follow', () => {
    const morning = Array.from({ length: 12 }, (_, index) => hour(index))
    const states = (slots: ReturnType<typeof usageHourSlots>) =>
      slots.slice(11, 19).map((slot) => slot.state)
    // Half past six: the hours from 12:00 may still come from a late source.
    const evening = usageHourSlots(DAY, morning, at(18) + 30 * 60_000)
    expect(states(evening)).toEqual([
      'past',
      'future',
      'future',
      'future',
      'future',
      'future',
      'future',
      'running',
    ])
    expect(usageMissingNotes(evening, en.energy, 'en')).toEqual([
      'Data up to 12:00; the hours after it are not in yet.',
    ])
    // One hour on its way is how a source works, not something to say.
    const oneLate = usageHourSlots(DAY, morning, at(13) + 60_000)
    expect(usageMissingNotes(oneLate, en.energy, 'en')).toEqual([])
    // Too late for the first of them: one gap, not a gap and hours to come.
    const later = usageHourSlots(DAY, morning, at(20) + 30 * 60_000)
    expect(later[19]?.state).toBe('missing')
    expect(usageMissingNotes(later, en.energy, 'en')).toEqual([
      '12:00 to 20:00 is missing: the source sent no data. The total leaves those hours out.',
    ])
    // Seen the next day, every hour after it is a gap.
    const tomorrow = usageHourSlots(DAY, morning, at(23) + 12 * 3_600_000)
    expect(usageMissingNotes(tomorrow, en.energy, 'en')).toEqual([
      '12:00 to 24:00 is missing: the source sent no data. The total leaves those hours out.',
    ])
  })

  test('days after the last one wait for a typed reading, not for a source', () => {
    const rows = [day('2026-12-07'), day('2026-12-08', { hasData: false }), day(DAY, { hasData: false })]
    const states = (hasHourly: boolean) =>
      usageDaySlots(rows, DAY, hasHourly).map((slot) => slot.state)
    expect(states(false)).toEqual(['past', 'future', 'running'])
    expect(states(true)).toEqual(['past', 'missing', 'running'])
  })
})
