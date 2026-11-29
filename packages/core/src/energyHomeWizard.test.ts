import { describe, expect, test } from 'vitest'
import {
  HOMEWIZARD_SPREAD_HOURS,
  homeWizardChannels,
  homeWizardHours,
  homeWizardProduct,
  homeWizardRef,
  isHomeNetworkAddress,
  parseHomeWizardRef,
  readHomeWizardCounters,
  readHomeWizardKeys,
  writeHomeWizardKeys,
} from './energyHomeWizard'

const HOUR = 3_600_000
const SERIAL = '5c2fafabcdef'
/** `GET /api/measurement` of a P1 meter, as the v2 API documents it. */
const P1 = {
  protocol_version: 50,
  meter_model: 'ISKRA 2M550T-101',
  energy_import_kwh: 13779.338,
  energy_import_t1_kwh: 10830.511,
  energy_import_t2_kwh: 2948.827,
  energy_export_kwh: 1.0,
  energy_export_t1_kwh: 0.5,
  energy_export_t2_kwh: 0.5,
  power_w: -543,
  external: [
    { unique_id: 'W1', type: 'water_meter', value: 9, unit: 'm3' },
    { unique_id: 'G1', type: 'gas_meter', value: 2569.646, unit: 'm3' },
  ],
}

describe('homeWizardProduct', () => {
  test('knows the P1 meter, the kWh meters and the battery', () => {
    expect(homeWizardProduct('HWE-P1')).toBe('p1')
    expect(homeWizardProduct('HWE-KWH1')).toBe('kwhMeter')
    expect(homeWizardProduct('HWE-KWH3')).toBe('kwhMeter')
    expect(homeWizardProduct('HWE-BAT')).toBe('battery')
    expect(homeWizardProduct('HWE-SKT')).toBeNull()
  })
})

describe('homeWizardRef', () => {
  test('round-trips a serial and a counter', () => {
    const ref = homeWizardRef('5C2FAFABCDEF', 'gas')
    expect(ref).toBe('homewizard:5c2fafabcdef:gas')
    expect(parseHomeWizardRef(ref)).toEqual({ serial: SERIAL, field: 'gas' })
  })

  test('refuses anything else', () => {
    expect(parseHomeWizardRef('sensor.p1_import')).toBeNull()
    expect(parseHomeWizardRef('homewizard:xyz:gas')).toBeNull()
    expect(parseHomeWizardRef(`homewizard:${SERIAL}:power_w`)).toBeNull()
    expect(parseHomeWizardRef(`homewizard:${SERIAL}:gas:x`)).toBeNull()
  })
})

describe('readHomeWizardCounters', () => {
  test('reads the counters and the gas meter of a P1 meter', () => {
    expect(readHomeWizardCounters(P1)).toEqual({
      energy_import_kwh: 13779.338,
      energy_import_t1_kwh: 10830.511,
      energy_import_t2_kwh: 2948.827,
      energy_export_kwh: 1.0,
      energy_export_t1_kwh: 0.5,
      energy_export_t2_kwh: 0.5,
      gas: 2569.646,
    })
  })

  test('leaves out what is missing, negative or not a number', () => {
    expect(
      readHomeWizardCounters({
        energy_import_kwh: '12',
        energy_export_kwh: -1,
        state_of_charge_pct: 140,
      }),
    ).toEqual({})
    expect(readHomeWizardCounters(null)).toEqual({})
    expect(readHomeWizardCounters([1, 2])).toEqual({})
  })
})

describe('homeWizardChannels', () => {
  test('a P1 meter offers both tariffs both ways, and gas', () => {
    expect(homeWizardChannels('HWE-P1', SERIAL, readHomeWizardCounters(P1))).toEqual([
      { kind: 'gridImport', tariff: 't1', statisticId: `homewizard:${SERIAL}:energy_import_t1_kwh` },
      { kind: 'gridImport', tariff: 't2', statisticId: `homewizard:${SERIAL}:energy_import_t2_kwh` },
      { kind: 'gridExport', tariff: 't1', statisticId: `homewizard:${SERIAL}:energy_export_t1_kwh` },
      { kind: 'gridExport', tariff: 't2', statisticId: `homewizard:${SERIAL}:energy_export_t2_kwh` },
      { kind: 'gas', statisticId: `homewizard:${SERIAL}:gas` },
    ])
  })

  test('a meter without tariffs offers its totals', () => {
    expect(
      homeWizardChannels('HWE-P1', SERIAL, {
        energy_import_kwh: 10,
        energy_export_kwh: 2,
      }).map((each) => [each.kind, each.tariff]),
    ).toEqual([
      ['gridImport', undefined],
      ['gridExport', undefined],
    ])
  })

  test('a kWh meter is solar, read the way it counts most', () => {
    expect(
      homeWizardChannels('HWE-KWH1', SERIAL, {
        energy_import_kwh: 0.2,
        energy_export_kwh: 3120.5,
      }),
    ).toEqual([
      { kind: 'solar', statisticId: `homewizard:${SERIAL}:energy_export_kwh` },
    ])
    expect(
      homeWizardChannels('HWE-KWH3', SERIAL, { energy_import_kwh: 400 })[0]
        ?.statisticId,
    ).toBe(`homewizard:${SERIAL}:energy_import_kwh`)
  })

  test('a battery offers charged, discharged and its charge', () => {
    expect(
      homeWizardChannels('HWE-BAT', SERIAL, {
        energy_import_kwh: 120,
        energy_export_kwh: 100,
        state_of_charge_pct: 64,
      }).map((each) => each.kind),
    ).toEqual(['batteryCharge', 'batteryDischarge', 'batterySoc'])
  })

  test('an unknown product or serial offers nothing', () => {
    expect(homeWizardChannels('HWE-SKT', SERIAL, readHomeWizardCounters(P1))).toEqual([])
    expect(homeWizardChannels('HWE-P1', 'not-a-serial', readHomeWizardCounters(P1))).toEqual([])
  })
})

describe('homeWizardHours', () => {
  const t0 = Date.UTC(2026, 10, 28, 18, 30)

  test('two reads within an hour count in that hour, exactly', () => {
    expect(
      homeWizardHours({ at: t0, value: 100 }, { at: t0 + 15 * 60_000, value: 100.25 }),
    ).toEqual({
      hours: [{ hourStart: Date.UTC(2026, 10, 28, 18), amount: 0.25 }],
      estimated: false,
    })
  })

  test('across an hour, each hour gets its share by time', () => {
    const read = homeWizardHours(
      { at: t0, value: 100 },
      { at: t0 + HOUR, value: 101 },
    )
    expect(read.hours).toEqual([
      { hourStart: Date.UTC(2026, 10, 28, 18), amount: 0.5 },
      { hourStart: Date.UTC(2026, 10, 28, 19), amount: 0.5 },
    ])
    expect(read.estimated).toBe(false)
  })

  test('a long gap is one flat, estimated block whose total is right', () => {
    const read = homeWizardHours(
      { at: Date.UTC(2026, 10, 28, 8), value: 100 },
      { at: Date.UTC(2026, 10, 28, 18), value: 103 },
    )
    expect(read.estimated).toBe(true)
    expect(read.hours).toHaveLength(10)
    expect(new Set(read.hours.map((each) => each.amount))).toEqual(new Set([0.3]))
    expect(read.hours.reduce((sum, each) => sum + each.amount, 0)).toBeCloseTo(3, 9)
  })

  test('a gap over a week keeps its total in the window', () => {
    const read = homeWizardHours(
      { at: Date.UTC(2026, 9, 1), value: 0 },
      { at: Date.UTC(2026, 10, 28), value: 1000 },
    )
    expect(read.hours).toHaveLength(HOMEWIZARD_SPREAD_HOURS)
    expect(read.hours.reduce((sum, each) => sum + each.amount, 0)).toBeCloseTo(1000, 6)
    // Everything before the window landed in its first hour.
    expect(read.hours[0]?.amount).toBeGreaterThan(read.hours[1]?.amount ?? 0)
  })

  test('a counter that went down, or a read out of order, counts nothing', () => {
    expect(
      homeWizardHours({ at: t0, value: 100 }, { at: t0 + HOUR, value: 3 }).hours,
    ).toEqual([])
    expect(
      homeWizardHours({ at: t0, value: 100 }, { at: t0 - HOUR, value: 101 }).hours,
    ).toEqual([])
  })
})

describe('HomeWizard keys', () => {
  const key = { token: 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6', certificate: 'ab'.repeat(32) }

  test('round-trip per serial', () => {
    expect(readHomeWizardKeys(writeHomeWizardKeys({ [SERIAL]: key }))).toEqual({
      [SERIAL]: key,
    })
  })

  test('a garbled secret holds no keys', () => {
    expect(readHomeWizardKeys(undefined)).toEqual({})
    expect(readHomeWizardKeys('not json')).toEqual({})
    expect(
      readHomeWizardKeys(
        JSON.stringify({ devices: { [SERIAL]: { token: 'x', certificate: 'y' } } }),
      ),
    ).toEqual({})
  })
})

describe('isHomeNetworkAddress', () => {
  test('takes home network addresses only', () => {
    for (const ip of ['192.168.1.42', '10.0.0.7', '172.20.1.1', '169.254.3.4']) {
      expect(isHomeNetworkAddress(ip)).toBe(true)
    }
    for (const ip of ['8.8.8.8', '172.32.0.1', '192.168.1', '192.168.1.256', 'p1.local', 1]) {
      expect(isHomeNetworkAddress(ip)).toBe(false)
    }
  })
})
