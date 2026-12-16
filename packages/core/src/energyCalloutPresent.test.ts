import { describe, expect, test } from 'vitest'
import {
  type EnergyChartAxis,
  energyAmountValues,
  energyChargeValues,
  energyChartHint,
  energyMirrorValues,
  energyPriceValues,
  energyUsageValues,
  energyYearPairValues,
  usageCallout,
} from './energyCalloutPresent'
import type { EnergyPriceDay } from './energyPricePresent'
import { amsterdamDayHours } from './energyUsage'
import {
  type UsageDayRow,
  type UsageHourRow,
  usageDaySlots,
  usageHourSlots,
} from './energyUsagePresent'
import { en } from './messages/en'
import { nl } from './messages/nl'

const DAY = '2026-12-09'
const HOURS = amsterdamDayHours(DAY)
const at = (index: number) => HOURS[index] as number
const MINUTE = 60_000
const plain = (text: string | undefined) => text?.replace(/\u00a0/g, ' ')

const prices = (): EnergyPriceDay => ({
  day: DAY,
  provider: 'energyzero',
  basis: 'allIn',
  terms: null,
  exportFeeEurPerKwh: null,
  hours: HOURS.map((start, index) => ({
    start,
    price: index >= 2 && index < 5 ? 0.18 : 0.24,
    market: null,
  })),
})

describe('price per hour', () => {
  test('says the price with its unit, then the hour', () => {
    const values = energyPriceValues(prices(), at(19) + MINUTE, nl.energy, 'nl')
    const hour = values.at(14)
    expect(plain(hour?.value)).toBe('€ 0,24 per kWh')
    expect(hour?.period).toBe('14:00–15:00')
    expect(plain(hour?.spoken)).toBe('14:00–15:00, € 0,24 per kWh')
    expect(hour?.parts.map((part) => part.quiet)).toEqual([false, true])
    expect(values.count).toBe(24)
    expect(values.firstFocus).toBe(19)
    expect(values.at(24)).toBeNull()
  })

  test('names now and the cheapest three hours, both when both apply', () => {
    const at19 = energyPriceValues(prices(), at(19) + MINUTE, nl.energy, 'nl')
    expect(at19.at(19)?.period).toBe('19:00–20:00 · nu')
    expect(at19.at(2)?.period).toBe('02:00–03:00 · goedkoopste 3 uur')
    const at3 = energyPriceValues(prices(), at(3) + MINUTE, en.energy, 'en')
    expect(at3.at(3)?.period).toBe('03:00–04:00 · now · cheapest 3 hours')
  })

  test('tomorrow names the day and ends at 24:00', () => {
    const values = energyPriceValues(prices(), null, nl.energy, 'nl')
    expect(values.at(23)?.period).toBe('morgen 23:00–24:00')
    expect(values.firstFocus).toBe(23)
  })
})

describe('usage against solar', () => {
  const axis: EnergyChartAxis = {
    slot: 'hour',
    hours: HOURS,
    now: at(12) + MINUTE,
  }
  const slots = HOURS.map((_, index) => ({
    up: index <= 10 && index !== 4 ? 0.48 : null,
    down: index === 10 ? 0.22 : index === 9 ? 0 : null,
  }))

  test('a solar bar without grid usage still speaks its own value', () => {
    const data = slots.map((slot, index) => index === 4 ? { up: null, down: 3 } : slot)
    const value = energyMirrorValues(axis, data, en.energy, 'en').at(4)
    expect(value?.value).toBe('3.00 kWh solar')
    expect(value?.spoken).toContain('3.00 kWh solar')
  })

  test('even a small solar-only day has a spoken value', () => {
    const values = energyMirrorValues(
      { slot: 'day', days: ['2026-12-08'], today: DAY },
      [{ up: null, down: 0.04 }],
      en.energy,
      'en',
    )
    expect(values.at(0)?.value).toBe('0.04 kWh solar')
    expect(values.at(0)?.spoken).toContain('0.04 kWh solar')
  })

  test('names solar only when there was any', () => {
    const values = energyMirrorValues(axis, slots, nl.energy, 'nl')
    expect(values.at(10)?.value).toBe('0,48 kWh verbruikt · 0,22 kWh zon')
    expect(values.at(9)?.value).toBe('0,48 kWh verbruikt')
  })

  test('never reads an unknown slot as 0', () => {
    const values = energyMirrorValues(axis, slots, nl.energy, 'nl')
    expect(values.at(4)?.value).toBe('Geen gegevens')
    // Over, but the source has not sent it yet.
    expect(values.at(11)?.value).toBe('Nog niet bekend')
    expect(values.at(12)).toMatchObject({
      value: 'Nog niet bekend',
      period: '12:00–13:00',
    })
    expect(values.at(18)?.value).toBe('Nog niet bekend')
  })

  test('a day has one decimal and today says so far', () => {
    const values = energyMirrorValues(
      { slot: 'day', days: ['2026-12-08', DAY, '2026-12-10'], today: DAY },
      [
        { up: 12.34, down: 0.01 },
        { up: 4, down: 1.5 },
        { up: null, down: null },
      ],
      en.energy,
      'en',
    )
    expect(values.at(0)?.value).toBe('12.3 kWh used')
    expect(values.at(1)?.value).toBe('4.0 kWh used · 1.5 kWh solar')
    expect(values.at(1)?.period).toContain('· so far')
    expect(values.at(2)?.value).toBe('Not known yet')
    expect(values.firstFocus).toBe(1)
  })
})

describe('one amount per bar', () => {
  const days: EnergyChartAxis = {
    slot: 'day',
    days: ['2026-12-07', '2026-12-08', DAY],
    today: DAY,
  }

  test('costs, self-sufficiency and generated solar each keep their unit', () => {
    expect(
      plain(
        energyAmountValues(days, [null, 123, null], 'euro', nl.energy, 'nl').at(1)
          ?.value,
      ),
    ).toBe('€ 1,23')
    const own = energyAmountValues(days, [64.4, null, 20], 'percent', nl.energy, 'nl')
    expect(own.at(0)).toMatchObject({ value: '64%', period: 'ma 7 december' })
    expect(own.at(1)?.value).toBe('Geen gegevens')
    const hours: EnergyChartAxis = { slot: 'hour', hours: HOURS, now: at(23) }
    expect(
      energyAmountValues(
        hours,
        HOURS.map(() => 1.234),
        'kwh',
        en.energy,
        'en',
      ).at(0)?.value,
    ).toBe('1.23 kWh')
  })

  test('a period without any figure has no data, today included is not known yet', () => {
    const values = energyAmountValues(days, [null, null, null], 'euro', en.energy, 'en')
    expect(values.at(0)?.value).toBe('No data')
    expect(values.at(2)?.value).toBe('Not known yet')
  })

  test('gas per month', () => {
    const values = energyAmountValues(
      { slot: 'month', year: 2026, runningIndex: 11 },
      Array.from({ length: 12 }, (_, index) => index * 10),
      'm3',
      nl.energy,
      'nl',
    )
    expect(values.at(2)).toMatchObject({ value: '20 m³', period: 'maart' })
    expect(values.at(11)?.period).toBe('december · tot nu')
  })
})

describe('a month in two years', () => {
  const pair = {
    year: 2026,
    previous: [400, 100, 344, null, 100, 50, 50, 50, 50, 50, 300, 360],
    current: [400, 110, 312, 90, null, 50, 50, 50, 50, 50, 280, 80],
    runningIndex: 11,
  }
  const values = energyYearPairValues(pair, 'kwh', nl.energy, 'nl')

  test('says both years and the difference', () => {
    expect(values.at(2)).toMatchObject({
      value: '2026: 312 kWh · 2025: 344 kWh',
      period: 'maart · 9% minder',
      spoken: 'maart · 9% minder, 2026: 312 kWh · 2025: 344 kWh',
    })
    expect(values.at(1)?.period).toBe('februari · 10% meer')
    expect(values.at(0)?.period).toBe('januari')
  })

  test('grid-only months keep both amounts and only compare costs', () => {
    const mixed = {
      ...pair,
      solarUnmeasured: {
        previous: [false, true, false],
        current: [false, false, true],
      },
    }
    const usage = energyYearPairValues(mixed, 'kwh', nl.energy, 'nl')
    expect(usage.at(1)?.period).toBe('februari')
    expect(usage.at(2)).toMatchObject({
      period: 'maart',
      spoken: 'maart, 2026: 312 kWh · 2025: 344 kWh',
    })
    const costs = energyYearPairValues(mixed, 'euro', nl.energy, 'nl')
    expect(costs.at(1)?.period).toBe('februari · 10% meer')
    expect(costs.at(2)?.period).toBe('maart · 9% minder')
  })

  test('the running month is so far, without a difference', () => {
    expect(values.at(11)?.period).toBe('december · tot nu')
    expect(values.firstFocus).toBe(11)
  })

  test('a year without a figure is left out or said', () => {
    expect(values.at(3)?.value).toBe('2026: 90 kWh')
    expect(values.at(4)?.value).toBe('2026: geen gegevens · 2025: 100 kWh')
    const early = energyYearPairValues(
      { ...pair, current: [400, ...Array(11).fill(null)], runningIndex: 1 },
      'euro',
      nl.energy,
      'nl',
    )
    expect(plain(early.at(5)?.value)).toBe('2026: nog niet bekend · 2025: € 0,50')
    expect(early.at(3)?.value).toBe('Nog niet bekend')
  })
})

describe('the battery', () => {
  test('says how full it was and what it did', () => {
    const values = energyChargeValues(
      { slot: 'hour', hours: HOURS, now: at(13) + MINUTE },
      HOURS.map((_, index) => (index <= 13 ? 64 : null)),
      HOURS.map((_, index) =>
        index > 13
          ? 'future'
          : index === 5
            ? 'unknown'
            : index === 12
              ? 'discharging'
              : 'charging',
      ),
      nl.energy,
      'nl',
    )
    expect(values.at(12)).toMatchObject({
      value: '64%',
      period: '12:00–13:00 · ontladen',
    })
    expect(values.at(13)?.period).toBe('13:00–14:00 · tot nu · laden')
    expect(values.at(5)?.period).toBe('05:00–06:00')
    expect(values.at(14)).toMatchObject({
      value: 'Nog niet bekend',
      period: '14:00–15:00',
    })
  })
})

test('the hint names the step', () => {
  expect(energyChartHint('hour', nl.energy)).toBe(
    'Veeg omhoog of omlaag om per uur te horen.',
  )
  expect(energyChartHint('month', en.energy)).toBe(
    'Swipe up or down to hear each month.',
  )
})

describe('Verbruik', () => {
  const hour = (index: number, changes: Partial<UsageHourRow> = {}): UsageHourRow => ({
    hourStart: at(index),
    hasData: true,
    importKwh: 0.3,
    exportKwh: 0,
    consumptionKwh: 0.3,
    importCents: 8,
    exportCents: 0,
    importEurPerKwh: 0.24,
    ...changes,
  })

  test('an hour says what was used, what came from the sun and the price', () => {
    const slots = usageHourSlots(
      DAY,
      [hour(10, { importKwh: 0.26, consumptionKwh: 0.48 })],
      at(23),
    )
    const said = usageCallout(slots[10] as never, 'kwh', nl.energy, 'nl')
    expect(said.value).toBe('0,48 kWh verbruikt · 0,22 kWh zon')
    expect(plain(said.period)).toBe('10:00–11:00 · € 0,24 per kWh')
    expect(said.spoken).toBe(`${said.period}, ${said.value}`)
  })

  test('the running hour says so far, an hour to come is not known yet', () => {
    const slots = usageHourSlots(DAY, [hour(19)], at(19) + MINUTE)
    const values = energyUsageValues(slots, 'kwh', en.energy, 'en')
    expect(values.firstFocus).toBe(19)
    expect(values.slot).toBe('hour')
    expect(values.at(19)?.period).toBe('19:00–20:00 · €0.24 per kWh · so far')
    expect(values.at(20)?.value).toBe('Not known yet')
    expect(values.at(3)?.value).toBe('No data')
    expect(values.at(23)?.period).toContain('23:00–24:00')
  })

  test('a running hour without a figure yet is not 0', () => {
    const slots = usageHourSlots(DAY, [hour(18)], at(19) + MINUTE)
    expect(usageCallout(slots[19] as never, 'kwh', en.energy, 'en')).toMatchObject({
      value: 'Not known yet',
      period: '19:00–20:00',
    })
  })

  test('in euro and for gas', () => {
    const row: UsageDayRow = {
      day: '2026-12-08',
      hasData: true,
      estimated: false,
      importKwh: 8,
      exportKwh: 0,
      consumptionKwh: 10,
      gasM3: 2,
      costWithoutNet: { importCents: 250, exportCents: -20 },
      costStatus: 'ok',
    }
    const values = (measure: 'euro' | 'gas') =>
      energyUsageValues(usageDaySlots([row], DAY, true), measure, en.energy, 'en')
    expect(values('euro').at(0)?.value).toBe('€2.50 from the grid · €0.20 earned')
    expect(values('gas').at(0)?.value).toBe('2.00 m³')
    expect(values('gas').slot).toBe('day')
  })
})
