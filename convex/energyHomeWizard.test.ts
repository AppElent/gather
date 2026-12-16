// @vitest-environment node
import { readEnergyRefusal } from '@gather/core/refusals'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { alice, bob, carol } from '../test/convexHarness'
import {
  FIXED_TERMS,
  HOME,
  insertContract,
  insertManualMeters,
  insertSite,
  OTHER,
  seedEnergyGroups,
} from '../test/energyUsageFixture'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * HomeWizard on the phone (APP-498): pairing, what a Member's phone may hold,
 * and how the counters a phone reads at home become hours.
 */

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 10, 28, 17, 30)
const P1 = '5c2fafabcdef'
const KWH = '5c2faf000001'
const TOKEN = 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6'
const CERT = 'ab'.repeat(32)

const p1 = (counters: Record<string, number> = {}) => ({
  serial: P1,
  productType: 'HWE-P1',
  ip: '192.168.1.42',
  token: TOKEN,
  certificate: CERT,
  counters: {
    energy_import_t1_kwh: 1000,
    energy_import_t2_kwh: 2000,
    energy_export_t1_kwh: 10,
    energy_export_t2_kwh: 20,
    gas: 500,
    ...counters,
  },
})

async function setup() {
  const seeded = await seedEnergyGroups()
  const siteId = await seeded.t.run((ctx) =>
    insertSite(ctx, seeded.homeId, seeded.aliceId),
  )
  return { ...seeded, siteId, admin: seeded.t.withIdentity(alice) }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (caught) {
    return readEnergyRefusal(caught)
  }
  throw new Error('expected a refusal')
}

describe('pair', () => {
  test('stores the source, the meter, its channels and a baseline', async () => {
    const { t, admin, siteId } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, {
      ...HOME,
      devices: [p1()],
    })
    const stored = await t.run(async (ctx) => {
      const source = await ctx.db
        .query('energySources')
        .withIndex('by_site_kind', (q) =>
          q.eq('siteId', siteId).eq('kind', 'homeWizard'),
        )
        .first()
      const channels = await ctx.db.query('energyChannels').collect()
      const devices = await ctx.db.query('energyHomeWizardDevices').collect()
      const readings = await ctx.db.query('energyReadings').collect()
      return { source, channels, devices, readings }
    })
    expect(stored.source?.label).toBe('HomeWizard')
    expect(stored.channels.map((each) => [each.kind, each.tariff])).toEqual([
      ['gridImport', 't1'],
      ['gridImport', 't2'],
      ['gridExport', 't1'],
      ['gridExport', 't2'],
      ['gas', undefined],
    ])
    expect(stored.devices).toMatchObject([
      { serial: P1, productType: 'HWE-P1', lastIp: '192.168.1.42', lastReadAt: expect.any(Number) },
    ])
    expect(stored.readings.map((each) => each.value).sort((a, b) => a - b)).toEqual([
      10, 20, 500, 1000, 2000,
    ])

    // The token never reaches the list Sources reads.
    const list = await admin.query(api.energySources.list, HOME)
    expect(JSON.stringify(list)).not.toContain(TOKEN)
    expect(list?.sources[0]).toMatchObject({
      kind: 'homeWizard',
      lastReadBy: 'Alice',
    })
  })

  test('is for admins, with a meter Gather can read', async () => {
    const { t, admin } = await setup()
    expect(
      await refusal(
        t.withIdentity(bob).mutation(api.energyHomeWizard.pair, {
          ...HOME,
          devices: [p1()],
        }),
      ),
    ).toBe('adminOnly')
    for (const device of [
      { ...p1(), productType: 'HWE-SKT' },
      { ...p1(), serial: 'nope' },
      { ...p1(), ip: '8.8.8.8' },
      { ...p1(), token: 'x' },
      { ...p1(), certificate: 'not-a-hash' },
    ]) {
      expect(
        await refusal(
          admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [device] }),
        ),
      ).toBe('homeWizardInvalid')
    }
  })

  test('leaves out what another connected source measures', async () => {
    const { t, admin, homeId, siteId, aliceId } = await setup()
    await t.run(async (ctx) => {
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'enelogic',
        label: 'Enelogic',
        secret: 'refresh',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      await ctx.db.insert('energyChannels', {
        groupId: homeId,
        siteId,
        sourceId,
        kind: 'gridImport',
        unit: 'kWh',
        externalRef: '11:180',
      })
    })
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    const kinds = await t.run(async (ctx) =>
      (await ctx.db.query('energyChannels').collect())
        .filter((each) => each.externalRef?.startsWith('homewizard:'))
        .map((each) => each.kind),
    )
    expect(kinds).toEqual(['gridExport', 'gridExport', 'gas'])
  })

  test('pairing another meter keeps the first one', async () => {
    const { t, admin } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    await admin.mutation(api.energyHomeWizard.pair, {
      ...HOME,
      devices: [
        {
          serial: KWH,
          productType: 'HWE-KWH1',
          ip: '192.168.1.57',
          token: 'F'.repeat(32),
          certificate: 'cd'.repeat(32),
          counters: { energy_import_kwh: 0.1, energy_export_kwh: 3120 },
        },
      ],
    })
    const devices = await admin.query(api.energyHomeWizard.localDevices, HOME)
    expect(devices.map((each) => each.serial).sort()).toEqual([KWH, P1])
    const active = await t.run(async (ctx) =>
      (await ctx.db.query('energyChannels').collect()).filter(
        (each) => each.retiredAt === undefined,
      ),
    )
    expect(active.map((each) => each.kind)).toContain('solar')
    expect(active).toHaveLength(6)
  })
})

describe('localDevices', () => {
  test('gives a Member the token and where the meter was, in their Group only', async () => {
    const { t, admin } = await setup()
    expect(await admin.query(api.energyHomeWizard.localDevices, HOME)).toEqual([])
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    expect(
      await t.withIdentity(bob).query(api.energyHomeWizard.localDevices, HOME),
    ).toEqual([
      {
        serial: P1,
        productType: 'HWE-P1',
        lastIp: '192.168.1.42',
        token: TOKEN,
        certificate: CERT,
      },
    ])
    // Carol is in another Group.
    await expect(
      t.withIdentity(carol).query(api.energyHomeWizard.localDevices, HOME),
    ).rejects.toThrow()
    expect(
      await t.withIdentity(carol).query(api.energyHomeWizard.localDevices, OTHER),
    ).toEqual([])
  })

  test('disconnecting makes phones forget the meters', async () => {
    const { admin } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    await admin.mutation(api.energySources.disconnect, {
      ...HOME,
      kind: 'homeWizard',
    })
    expect(await admin.query(api.energyHomeWizard.localDevices, HOME)).toEqual([])
  })
})

describe('ingestLocal', () => {
  const hours = (t: Awaited<ReturnType<typeof setup>>['t']) =>
    t.run(async (ctx) => {
      const channels = await ctx.db.query('energyChannels').collect()
      const byId = new Map(channels.map((each) => [each._id, each]))
      const rows = await ctx.db.query('energyIntervals').collect()
      return rows.map((row) => {
        const channel = byId.get(row.channelId as Id<'energyChannels'>)
        return {
          channel: `${channel?.kind}${channel?.tariff ? `:${channel.tariff}` : ''}`,
          hourStart: row.hourStart,
          amount: row.amount,
          estimated: row.estimated,
        }
      })
    })

  test('a read soon after counts in its own hour, exactly', async () => {
    const { t, admin } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    vi.setSystemTime(NOW + 20 * 60_000)
    await t.withIdentity(bob).mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [
        { serial: P1, ip: '192.168.1.42', counters: { ...p1().counters, energy_import_t2_kwh: 2000.4, gas: 500.1 } },
      ],
    })
    const stored = await hours(t)
    expect(stored).toEqual(
      expect.arrayContaining([
        { channel: 'gridImport:t2', hourStart: Date.UTC(2026, 10, 28, 17), amount: 0.4, estimated: false },
        { channel: 'gas', hourStart: Date.UTC(2026, 10, 28, 17), amount: 0.1, estimated: false },
      ]),
    )
    expect(stored).toHaveLength(2)
    const list = await admin.query(api.energySources.list, HOME)
    expect(list?.sources[0]).toMatchObject({
      lastSyncedAt: NOW + 20 * 60_000,
      lastReadBy: 'Bob',
    })
  })

  test('after a day away, the gap is one estimated block with the right total', async () => {
    const { t, admin } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    vi.setSystemTime(NOW + 24 * HOUR)
    await admin.mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [
        { serial: P1, ip: '192.168.1.42', counters: { ...p1().counters, energy_import_t1_kwh: 1012 } },
      ],
    })
    const t1 = (await hours(t)).filter((each) => each.channel === 'gridImport:t1')
    expect(t1).toHaveLength(25)
    expect(t1.every((each) => each.estimated)).toBe(true)
    expect(t1.reduce((sum, each) => sum + each.amount, 0)).toBeCloseTo(12, 6)
  })

  test('a second phone within a minute, a lower counter or a stranger counts nothing', async () => {
    const { t, admin } = await setup()
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    vi.setSystemTime(NOW + 30_000)
    await t.withIdentity(bob).mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [{ serial: P1, ip: '192.168.1.42', counters: { energy_import_t1_kwh: 1001 } }],
    })
    expect(await hours(t)).toEqual([])
    vi.setSystemTime(NOW + 10 * 60_000)
    await admin.mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [{ serial: P1, ip: '192.168.1.42', counters: { energy_import_t1_kwh: 3 } }],
    })
    expect(await hours(t)).toEqual([])
    // The lower counter left the baseline alone: the next read counts from 1000.
    vi.setSystemTime(NOW + 20 * 60_000)
    await admin.mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [{ serial: P1, ip: '192.168.1.42', counters: { energy_import_t1_kwh: 1000.5 } }],
    })
    const t1 = (await hours(t)).filter((each) => each.channel === 'gridImport:t1')
    expect(t1.reduce((sum, each) => sum + each.amount, 0)).toBeCloseTo(0.5, 9)
    await expect(
      t.withIdentity(carol).mutation(api.energyHomeWizard.ingestLocal, {
        ...HOME,
        devices: [{ serial: P1, ip: '192.168.1.42', counters: { energy_import_t1_kwh: 9999 } }],
      }),
    ).rejects.toThrow()
  })

  test('refused before anything is paired', async () => {
    const { admin } = await setup()
    expect(
      await refusal(
        admin.mutation(api.energyHomeWizard.ingestLocal, { ...HOME, devices: [] }),
      ),
    ).toBe('homeWizardNotPaired')
  })

  test('a manual meter of the same thing stops being asked for', async () => {
    const { t, admin, homeId, siteId, aliceId } = await setup()
    await t.run((ctx) => insertManualMeters(ctx, homeId, siteId, aliceId))
    await admin.mutation(api.energyHomeWizard.pair, { ...HOME, devices: [p1()] })
    const manual = await t.run(async (ctx) => {
      const source = await ctx.db
        .query('energySources')
        .withIndex('by_site_kind', (q) => q.eq('siteId', siteId).eq('kind', 'manual'))
        .first()
      return (await ctx.db.query('energyChannels').collect()).filter(
        (each) => each.sourceId === source?._id && each.retiredAt === undefined,
      )
    })
    expect(manual).toEqual([])
  })
})

// HomeWizard stores no hour of 0 kWh, and a read after hours away is an
// estimate: neither may turn an afternoon on the sun into a gap (APP-1313).
test('a sunny afternoon read a few times a day has no gap in energyUsage.day', async () => {
  const at = (hour: number) => Date.UTC(2026, 10, 10, hour - 1)
  vi.setSystemTime(at(8))
  const { admin, siteId, t, homeId } = await setup()
  await t.run((ctx) => insertContract(ctx, homeId, siteId, FIXED_TERMS))
  const counters = (energy_import_kwh: number, energy_export_kwh: number) => ({
    energy_import_kwh,
    energy_export_kwh,
  })
  await admin.mutation(api.energyHomeWizard.pair, {
    ...HOME,
    devices: [{ ...p1(), counters: counters(1000, 10) }],
  })
  for (const [hour, imported, exported] of [
    [10, 1001, 10],
    [17, 1001, 17],
    [22, 1003.5, 17],
  ] as const) {
    vi.setSystemTime(at(hour))
    await admin.mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [
        { serial: P1, ip: '192.168.1.42', counters: counters(imported, exported) },
      ],
    })
  }
  const read = await admin.query(api.energyUsage.day, {
    ...HOME,
    day: '2026-11-10',
    today: '2026-11-20',
  })
  const known = (read?.hours ?? []).flatMap((hour, index) =>
    hour.hasData ? [index] : [],
  )
  expect(known).toEqual(Array.from({ length: 14 }, (_, index) => index + 8))
  expect(read?.hours[13]).toMatchObject({ exportKwh: 1, importCents: 0 })
})

describe('hours of 0 kWh in energyUsage (APP-1313)', () => {
  /** 10 November 2026 and the days around it, by the hour on the clock. */
  const at = (hour: number, minutes = 0, day = 10) =>
    Date.UTC(2026, 10, day, hour - 1, minutes)
  type Admin = Awaited<ReturnType<typeof setup>>['admin']

  const pairAt = async (time: number, counters: Record<string, number>, netMetering = true) => {
    vi.setSystemTime(time)
    const { admin, siteId, t, homeId } = await setup()
    await t.run((ctx) => insertContract(ctx, homeId, siteId, { ...FIXED_TERMS, netMetering }))
    await admin.mutation(api.energyHomeWizard.pair, {
      ...HOME,
      devices: [{ ...p1(), counters }],
    })
    return admin
  }
  const readAt = async (
    admin: Admin,
    time: number,
    counters: Record<string, number>,
  ) => {
    vi.setSystemTime(time)
    await admin.mutation(api.energyHomeWizard.ingestLocal, {
      ...HOME,
      devices: [{ serial: P1, ip: '192.168.1.42', counters }],
    })
  }
  const dayOf = async (admin: Admin, day = '2026-11-10') => {
    const read = await admin.query(api.energyUsage.day, {
      ...HOME,
      day,
      today: '2026-11-20',
    })
    return {
      hours: read?.hours ?? [],
      day: read?.days[0],
      known: (read?.hours ?? []).flatMap((hour, index) =>
        hour.usageMeasured ? [index] : [],
      ),
    }
  }
  const from = (first: number, until: number) =>
    Array.from({ length: until - first }, (_, index) => first + index)

  test('zero import across midnight keeps the next day measured in day and month', async () => {
    const admin = await pairAt(at(8), { energy_import_kwh: 1000 }, false)
    await readAt(admin, at(20), { energy_import_kwh: 1001 })
    await readAt(admin, at(9, 0, 11), { energy_import_kwh: 1001 })
    const next = await dayOf(admin, '2026-11-11')
    expect(next.known).toEqual(from(0, 9))
    expect(next.day).toMatchObject({ usageMeasured: true, consumptionKwh: 0 })
    const month = await admin.query(api.energyUsage.month, {
      ...HOME,
      month: '2026-11',
      today: '2026-11-20',
    })
    expect(month?.days[10]).toMatchObject({ usageMeasured: true, consumptionKwh: 0 })
  })

  test('a sunny afternoon read a few times a day has no gap', async () => {
    const admin = await pairAt(at(8), { energy_import_kwh: 1000, energy_export_kwh: 10 })
    await readAt(admin, at(10), { energy_import_kwh: 1001, energy_export_kwh: 10 })
    await readAt(admin, at(17), { energy_import_kwh: 1001, energy_export_kwh: 17 })
    await readAt(admin, at(22), { energy_import_kwh: 1003.5, energy_export_kwh: 17 })
    const evening = await dayOf(admin)
    expect(evening.known).toEqual(from(8, 22))
    expect(evening.hours[13]).toMatchObject({
      consumptionKwh: 0,
      exportKwh: 1,
      importCents: 0,
    })
    expect(evening.day).toMatchObject({ usageMeasured: true, exportKwh: 7 })
    // The evening before the next read, an estimate, fills its own hours.
    await readAt(admin, at(9, 0, 11), { energy_import_kwh: 1005, energy_export_kwh: 17 })
    expect((await dayOf(admin)).known).toEqual(from(8, 24))
  })

  test('both tariffs: hours that were read stay 0 after a night without reads', async () => {
    const admin = await pairAt(at(8), { energy_import_t1_kwh: 1000, energy_import_t2_kwh: 2000 })
    const t1 = (hour: number) =>
      1000 + Math.min(hour, 11) - 8 + Math.max(0, hour - 17) * 0.5
    for (const hour of from(9, 23)) {
      await readAt(admin, at(hour), {
        energy_import_t1_kwh: t1(hour),
        energy_import_t2_kwh: 2000,
      })
    }
    await readAt(admin, at(22, 30), { energy_import_t1_kwh: t1(22), energy_import_t2_kwh: 2000 })
    expect((await dayOf(admin)).known).toEqual(from(8, 22))
    await readAt(admin, at(7, 30, 11), {
      energy_import_t1_kwh: t1(22) + 0.2,
      energy_import_t2_kwh: 2003,
    })
    expect((await dayOf(admin)).known).toEqual(from(8, 24))
  })

  test('the hour still running is 0 so far while the same meter counts export', async () => {
    const admin = await pairAt(at(11), { energy_import_kwh: 1000, energy_export_kwh: 10 })
    await readAt(admin, at(12, 30), { energy_import_kwh: 1000, energy_export_kwh: 11.5 })
    expect((await dayOf(admin)).known).toEqual([11, 12])
  })

  test('after more than a week away the hours before the last week are a gap', async () => {
    const admin = await pairAt(at(8), { energy_import_kwh: 1000, energy_export_kwh: 10 })
    await readAt(admin, at(10), { energy_import_kwh: 1001, energy_export_kwh: 10 })
    await readAt(admin, at(12), { energy_import_kwh: 1001, energy_export_kwh: 12 })
    // Nine days later: the last week by the hour, all before it in its first.
    await readAt(admin, at(12, 0, 19), { energy_import_kwh: 1091, energy_export_kwh: 12 })
    expect((await dayOf(admin)).known).toEqual(from(8, 12))
    expect(await dayOf(admin, '2026-11-11')).toMatchObject({
      known: [],
      day: { usageMeasured: false },
    })
    expect((await dayOf(admin, '2026-11-12')).known).toEqual(from(12, 24))
    // Every kWh of the nine days counts in the month, once (APP-1513).
    const month = await admin.query(api.energyUsage.month, {
      ...HOME,
      month: '2026-11',
      today: '2026-11-20',
    })
    expect(month?.totals.consumptionKwh).toBeCloseTo(91)
  })

  test.each([
    [91, 1, 100],
    [78, 10, 168],
  ])('after more than a week away, %i kWh import and %i kWh sun per day give %i kWh', async (grid, sun, total) => {
    vi.setSystemTime(at(8))
    const { admin, siteId, t, homeId, aliceId } = await setup()
    await t.run((ctx) => insertContract(ctx, homeId, siteId, FIXED_TERMS))
    await admin.mutation(api.energyHomeWizard.pair, {
      ...HOME,
      devices: [{ ...p1(), counters: { energy_import_kwh: 1000, energy_export_kwh: 10 } }],
    })
    // Solar at 12:00 every day, from 10 to 19 November.
    await t.run(async (ctx) => {
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      const channelId = await ctx.db.insert('energyChannels', {
        groupId: homeId,
        siteId,
        sourceId,
        kind: 'solar',
        unit: 'kWh',
      })
      for (let day = 10; day <= 19; day++) {
        await ctx.db.insert('energyIntervals', {
          groupId: homeId,
          channelId,
          hourStart: at(12, 0, day),
          amount: sun,
          estimated: false,
        })
      }
    })
    await readAt(admin, at(10), { energy_import_kwh: 1001, energy_export_kwh: 10 })
    await readAt(admin, at(12), { energy_import_kwh: 1001, energy_export_kwh: 10 })
    await readAt(admin, at(12, 0, 19), { energy_import_kwh: 1000 + grid, energy_export_kwh: 10 })
    const month = await admin.query(api.energyUsage.month, {
      ...HOME,
      month: '2026-11',
      today: '2026-11-20',
    })
    // All imports, and the sun of the nine days the late read
    // covers. 19 November's sun came after the last read: it waits for the next.
    expect(month?.totals.consumptionKwh).toBeCloseTo(total)
    expect(month?.days.every((each) => each.consumptionKwh >= 0)).toBe(true)
  })
})
