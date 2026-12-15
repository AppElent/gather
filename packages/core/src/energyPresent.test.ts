import { describe, expect, test } from 'vitest'
import {
  comparableMonths,
  compareYears,
  distinctPeakOf,
  energyChannelRows,
  energyHomeHasProblem,
  energyHomeSourceLine,
  energyHomeSources,
  energyRemovalLines,
  energySourceLine,
  energyStaleStatistics,
  highestCostDay,
  highestUsageSlot,
  signedDifference,
} from './energyPresent'
import { en } from './messages/en'
import { nl } from './messages/nl'

const kwh = (size: number) => `${size.toFixed(0)} kWh`

describe('signedDifference', () => {
  test('says more or less with a sign', () => {
    expect(signedDifference(12.4, kwh)).toBe('+12 kWh')
    expect(signedDifference(-3, kwh)).toBe('−3 kWh')
  })

  test('a difference that rounds to nothing has no sign', () => {
    // Twelve months summed in two orders differ by float noise.
    const months = [0.1, 0.2, 0.3, 310.7, 280.2, 199.9]
    const compared = compareYears(
      [...months, ...months],
      [...months].reverse().concat([...months].reverse()),
      null,
    )
    expect(signedDifference(compared?.difference ?? 1, kwh)).toBe('0 kWh')
    expect(signedDifference(-0.2, kwh)).toBe('0 kWh')
  })
})

describe('the year comparison (APP-1439)', () => {
  test('leaves out a month of grid import alone, as one without figures', () => {
    const previous = [100, 100, 100, null, null, null, null, null, null, null, null, null]
    const current = [90, 90, 40, null, null, null, null, null, null, null, null, null]
    const unmeasured = [false, false, true, ...Array<boolean>(9).fill(false)]
    // March is grid import alone this year: it is no saving.
    expect(
      compareYears(previous, comparableMonths(current, unmeasured), null),
    ).toMatchObject({ fromIndex: 0, toIndex: 1, current: 180, previous: 200 })
    // Last year's months are left out the same way.
    expect(
      compareYears(comparableMonths(previous, unmeasured), current, null),
    ).toMatchObject({ toIndex: 1, current: 180 })
    // The figure itself stays, for the chart's bar.
    expect(comparableMonths(current, Array<boolean>(12).fill(false))).toEqual(current)
  })
})

describe('energyHomeSources', () => {
  const ha = (over: object = {}) => ({
    kind: 'homeAssistant',
    status: 'ok' as const,
    ...over,
  })
  const manual = { kind: 'manual', status: 'ok' as const }
  const gone = ha({ status: 'needsReconnect', lastError: 'disconnected' })

  test('typed meters are named beside Home Assistant only while there are some', () => {
    expect(energyHomeSources([ha(), manual], 0)).toEqual([ha()])
    expect(energyHomeSources([ha(), manual], 2)).toEqual([ha(), manual])
    expect(energyHomeSources([manual], 0)).toEqual([manual])
  })

  test('a disconnected source gives way to typed meters', () => {
    expect(energyHomeSources([gone, manual], 2)).toEqual([manual])
    expect(energyHomeSources([gone], 0)).toEqual([gone])
  })

  test('a refused token is a problem, a first sync is not', () => {
    expect(energyHomeHasProblem([ha({ status: 'needsReconnect' })])).toBe(true)
    expect(energyHomeHasProblem([ha({ status: 'syncing' })])).toBe(false)
  })
})

describe('a sensor that stopped reporting (APP-728)', () => {
  const NOW = Date.UTC(2026, 10, 20, 9, 25)
  const source = {
    kind: 'homeAssistant',
    label: 'Home Assistant',
    status: 'ok' as const,
    lastSyncedAt: Date.UTC(2026, 10, 20, 9, 5),
    lastError: 'statisticStale|sensor.p1_import',
    channelCount: 2,
  }

  test('Sources says it in danger words while the source reads on', () => {
    expect(energySourceLine(source, NOW, en.energy, 'en')).toEqual({
      text: 'A sensor stopped reporting to Home Assistant: sensor.p1_import. Last updated 10:05.',
      problem: true,
    })
    expect(energyStaleStatistics(source)).toEqual(['sensor.p1_import'])
  })

  test('Home and a source in error are not told', () => {
    expect(energyHomeSourceLine(source, NOW, en.energy, 'en')).toBe(
      'Home Assistant · updated 10:05',
    )
    expect(energyHomeHasProblem([source])).toBe(false)
    expect(energyStaleStatistics({ ...source, status: 'error' })).toEqual([])
  })

  test('only the channel whose statistic stopped is flagged', () => {
    const rows = energyChannelRows(
      [
        { sourceId: 's', kind: 'gridImport', statisticId: 'sensor.p1_import' },
        { sourceId: 's', kind: 'batteryCharge', statisticId: 'sensor.charge' },
        { sourceId: 's', kind: 'batteryDischarge', statisticId: 'sensor.out' },
        { sourceId: 's', kind: 'gas', statisticId: 'sensor.gas' },
      ],
      en.energy,
      ['sensor.p1_import', 'sensor.out'],
    )
    expect(rows.map((each) => [each.key, each.stale])).toEqual([
      ['s:gridImport', true],
      ['s:batteryCharge', true],
      ['s:gas', false],
    ])
  })

  test('two assets of a kind give each of its channels a row and an Asset row', () => {
    const assets = [
      { _id: 'roof', kind: 'solar' as const, name: 'Roof' },
      { _id: 'shed', kind: 'solar' as const, name: 'Shed' },
      { _id: 'home', kind: 'battery' as const, name: 'Home battery' },
    ]
    const rows = energyChannelRows(
      [
        { _id: 'c1', sourceId: 's', kind: 'solar', statisticId: 'sensor.inv1', assetId: 'roof' },
        { _id: 'c2', sourceId: 's', kind: 'solar', statisticId: 'sensor.inv2' },
        { _id: 'c3', sourceId: 's', kind: 'batteryCharge', statisticId: 'sensor.in' },
        { _id: 'c4', sourceId: 's', kind: 'batteryDischarge', statisticId: 'sensor.out' },
      ],
      en.energy,
      [],
      assets,
    )
    const options = [
      { _id: 'roof', name: 'Roof' },
      { _id: 'shed', name: 'Shed' },
    ]
    expect(rows).toEqual([
      {
        key: 'c1',
        sourceId: 's',
        stale: false,
        name: en.energy.channels.solar,
        detail: 'sensor.inv1',
        asset: { channelId: 'c1', assetId: 'roof', options },
      },
      {
        key: 'c2',
        sourceId: 's',
        stale: false,
        name: en.energy.channels.solar,
        detail: 'sensor.inv2',
        asset: { channelId: 'c2', assetId: null, options },
      },
      // One battery: its two directions stay one row, with no Asset row.
      { key: 's:batteryCharge', sourceId: 's', stale: false, name: en.energy.sources.battery },
    ])
  })

  test('an asset of another kind is no choice', () => {
    const [row] = energyChannelRows(
      [{ _id: 'c1', sourceId: 's', kind: 'solar', assetId: 'home' }],
      en.energy,
      [],
      [
        { _id: 'roof', kind: 'solar', name: 'Roof' },
        { _id: 'shed', kind: 'solar', name: 'Shed' },
        { _id: 'home', kind: 'battery', name: 'Home battery' },
      ],
    )
    expect(row?.asset?.assetId).toBeNull()
    expect(row?.detail).toBeUndefined()
  })
})

describe('distinctPeakOf', () => {
  const peak = (values: (number | null)[]) =>
    distinctPeakOf(values, (value) => value)?.value ?? null
  test('is the highest when days differ', () => {
    expect(peak([1, null, 3, 2])).toBe(3)
    expect(peak([-5, 0, 1])).toBe(1)
  })
  test('a cent of net metering rounding is no highest day', () => {
    expect(highestCostDay([633, 634, 634], (cents) => cents)).toBeNull()
    expect(highestCostDay([633, 635], (cents) => cents)?.value).toBe(635)
  })
  test('is nothing when every day is the same, zero, or there are none', () => {
    expect(peak([3, null, 3])).toBeNull()
    expect(peak([0, 0])).toBeNull()
    expect(peak([null])).toBeNull()
    expect(peak([])).toBeNull()
  })
})

describe('highestUsageSlot', () => {
  const peak = (values: (number | null)[]) =>
    highestUsageSlot(values, (value) => value)?.value ?? null
  test('names the highest slot when one stands out', () => {
    expect(peak([10, 10, 18, 10])).toBe(18)
  })
  test('names none when every slot uses the same, or differs by noise', () => {
    expect(peak([10, 10, 10])).toBeNull()
    expect(peak([10, 10.001, 9.999])).toBeNull()
    expect(peak([10])).toBeNull()
  })
})

describe('what removing an address lists (APP-579)', () => {
  const full = {
    name: 'Thuis',
    sources: ['Home Assistant', 'Meterstanden'],
    channels: 7,
    hours: { count: 41_280, more: false },
    readings: { count: 96, more: false },
    contracts: 3,
    priceFeed: true,
    solar: 1,
    batteries: 1,
  }

  test('reads as the design does, counts in the reader’s language', () => {
    expect(energyRemovalLines(full, nl.energy, 'nl-NL')).toEqual([
      '2 bronnen (Home Assistant, Meterstanden)',
      '7 kanalen met 41.280 uurwaarden en 96 meterstanden',
      '3 contracten en de prijsbron',
      'Zonnepanelen en batterij',
    ])
    expect(energyRemovalLines(full, en.energy, 'en-GB')[1]).toBe(
      '7 channels with 41,280 hourly values and 96 meter readings',
    )
  })

  test('says "more than" past what it counted', () => {
    const lines = energyRemovalLines(
      { ...full, hours: { count: 20_000, more: true } },
      en.energy,
      'en-GB',
    )
    expect(lines[1]).toBe(
      '7 channels with more than 20,000 hourly values and 96 meter readings',
    )
  })

  test('leaves out what the address does not have', () => {
    expect(
      energyRemovalLines(
        {
          ...full,
          sources: ['Meterstanden'],
          channels: 0,
          contracts: 0,
          priceFeed: true,
          batteries: 0,
        },
        en.energy,
        'en-GB',
      ),
    ).toEqual(['1 source (Meterstanden)', 'The price source', 'Solar panels'])
    expect(
      energyRemovalLines(
        {
          ...full,
          sources: [],
          channels: 0,
          contracts: 1,
          priceFeed: false,
          solar: 0,
          batteries: 0,
        },
        en.energy,
        'en-GB',
      ),
    ).toEqual(['1 contract'])
  })
})

describe('a HomeWizard source (APP-498)', () => {
  const NOW = Date.UTC(2026, 10, 20, 17, 30)
  const source = {
    kind: 'homeWizard',
    label: 'HomeWizard',
    status: 'ok' as const,
    channelCount: 5,
  }

  test('says when and by whom it was last read at home', () => {
    expect(
      energySourceLine(
        { ...source, lastSyncedAt: Date.UTC(2026, 10, 20, 17, 2), lastReadBy: 'Bram' },
        NOW,
        en.energy,
        'en',
      ),
    ).toEqual({ text: 'Last read 18:02 by Bram · at home', problem: false })
    expect(
      energySourceLine(
        { ...source, lastSyncedAt: Date.UTC(2026, 10, 20, 17, 2) },
        NOW,
        en.energy,
        'en',
      ).text,
    ).toBe('Last read 18:02 · at home')
  })

  test('says it waits for someone at home before its first read', () => {
    expect(energySourceLine(source, NOW, en.energy, 'en')).toEqual({
      text: 'Not read yet: it reads when someone opens the app at home',
      problem: false,
    })
  })
})
