import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { testConvexWithLimits } from '../test/convexHarness'
import { api } from './_generated/api'
import { resetSample } from './lib/seed/apply'
import {
  addLocalEnergySource,
  localEnergyAmount,
  localEnergyHours,
  requireLocalBackend,
  writeLocalEnergyHours,
} from './lib/seed/localEnergyHours'

const LOCAL = 'http://127.0.0.1:3210'
const HOUR_MS = 3_600_000
/** Noon in Amsterdam, 23 months before the last reading two days ago. */
const FIRST_READING = Date.parse('2025-01-07T11:00:00Z')
const KINDS = ['gas', 'gridExport', 'gridImport', 'solar'] as const

/** A test that writes all hours: about two seconds here, longer on CI. */
const SEED_MS = 20_000

/** Run every step of the seed or the purge: more than the default of 100. */
const finishJobs = (t: ReturnType<typeof testConvexWithLimits>) =>
  t.finishAllScheduledFunctions(vi.runAllTimers, 200)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-09T14:20:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('seedLocal only runs on this machine (APP-1395)', () => {
  test.each([
    ['production', 'https://limitless-bulldog-972.convex.cloud'],
    ['shared dev', 'https://basic-ibex-235.convex.cloud'],
    ['plain http to a cloud host', 'http://basic-ibex-235.convex.cloud'],
    ['a look-alike host', 'http://127.0.0.1.example.com'],
    ['a look-alike user name', 'http://127.0.0.1@example.com'],
    ['no address', ''],
    ['an unreadable address', 'local'],
  ])('refuses on %s and writes nothing', async (_name, url) => {
    vi.stubEnv('CONVEX_CLOUD_URL', url)
    // Shared dev and previews set this one, so it must not open the seed.
    vi.stubEnv('ENABLE_SAMPLE_DATA', 'true')
    const t = testConvexWithLimits()
    await expect(t.mutation(api.seed.seedLocal, {})).rejects.toThrow(
      'only runs on a local Convex backend',
    )
    const groups = await t.run((ctx) => ctx.db.query('groups').collect())
    expect(groups).toEqual([])
  })

  test('refuses when Convex names no address at all', () => {
    vi.stubEnv('CONVEX_CLOUD_URL', undefined)
    expect(requireLocalBackend).toThrow('only runs on a local Convex backend')
  })
})

describe('hourly energy', () => {
  test('fills every hour once, and a reset removes it', { timeout: SEED_MS }, async () => {
    vi.stubEnv('CONVEX_CLOUD_URL', LOCAL)
    const t = testConvexWithLimits()
    const now = Date.now()
    expect(await t.mutation(api.seed.seedLocal, {})).toEqual({
      groupSlug: 'willow-street',
    })
    await finishJobs(t)

    const channels = await t.run((ctx) =>
      ctx.db.query('energyChannels').collect(),
    )
    const hourly: (typeof KINDS)[number][] = []
    for (const channel of channels) {
      // One channel at a time: all rows are over what one function may read.
      const rows = await t.run((ctx) =>
        ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) => q.eq('channelId', channel._id))
          .collect(),
      )
      if (rows.length === 0) continue
      const kind = channel.kind as (typeof KINDS)[number]
      hourly.push(kind)
      expect(rows.map((row) => row.hourStart)).toEqual(
        localEnergyHours(kind, now, FIRST_READING),
      )
    }
    expect(hourly.sort()).toEqual(KINDS)

    await t.run((ctx) => resetSample(ctx))
    await finishJobs(t)
    const left = await t.run(async (ctx) => [
      await ctx.db.query('energyChannels').first(),
      await ctx.db.query('energyIntervals').first(),
    ])
    expect(left).toEqual([null, null])
  })

  // A few months, as each one reads slowly here (every index range scans the
  // whole table), and two to a test so each stays well within its limit on CI
  // (APP-1776): the first meter reading and a summer of typed readings, the
  // first hour of the grid and now, and two that were empty while the hours
  // had a gap.
  test.for([
    ['2025-01', '2025-06'],
    ['2025-11', '2026-12'],
    ['2026-03', '2026-07'],
  ])('leaves no month of the Sample household empty (APP-1422): %s, %s', { timeout: SEED_MS }, async (months) => {
    vi.stubEnv('CONVEX_CLOUD_URL', LOCAL)
    const t = testConvexWithLimits()
    const { groupSlug } = await t.mutation(api.seed.seedLocal, {})
    await finishJobs(t)
    const subject = await t.run(async (ctx) => {
      const site = await ctx.db.query('energySites').first()
      const owner = site && (await ctx.db.get(site.createdByUserId))
      if (!owner) throw new Error('no Sample household')
      return owner.clerkId
    })
    for (const month of months) {
      const usage = await t
        .withIdentity({ subject })
        .query(api.energyUsage.month, { groupSlug, month, today: '2026-12-09' })
      expect(usage?.totals.importKwh, `import ${month}`).toBeGreaterThan(0)
      expect(usage?.totals.exportKwh, `export ${month}`).toBeGreaterThan(0)
      expect(usage?.totals.gasM3, `gas ${month}`).toBeGreaterThan(0)
      expect(usage?.totals.solarKwh, `solar ${month}`).toBeGreaterThan(0)
      // The bar of the year chart.
      expect(usage?.totals.consumptionKwh, `used ${month}`).toBeGreaterThan(0)
    }
  })

  test('stops when the household was reset halfway', async () => {
    const t = testConvexWithLimits()
    vi.stubEnv('CONVEX_CLOUD_URL', LOCAL)
    await t.mutation(api.seed.seedLocal, {})
    const rows = await t.run(async (ctx) => {
      const source = await ctx.db
        .query('energySources')
        .filter((q) => q.eq(q.field('kind'), 'homeAssistant'))
        .first()
      if (!source) throw new Error('no source')
      await resetSample(ctx)
      return await writeLocalEnergyHours(ctx, source._id, Date.now(), 0)
    })
    expect(rows).toBe(0)
    await finishJobs(t)
    const left = await t.run((ctx) => ctx.db.query('energyIntervals').collect())
    expect(left).toEqual([])
  })

  test('needs the Sample household address', async () => {
    const t = testConvexWithLimits()
    await expect(
      t.run(async (ctx) => {
        const groupId = await ctx.db.insert('groups', {
          name: 'Empty',
          slug: 'empty',
          inviteCode: 'empty-code',
        })
        await addLocalEnergySource(ctx, groupId, Date.now())
      }),
    ).rejects.toThrow('no energy address')
  })

  test.each(KINDS)('runs without a gap to the last whole hour: %s', (kind) => {
    const hours = localEnergyHours(kind, Date.now(), FIRST_READING)
    expect(hours[0]).toBe(
      kind === 'solar' ? FIRST_READING : Date.parse('2025-11-29T14:00:00Z'),
    )
    expect(hours.at(-1)).toBe(Date.parse('2026-12-09T13:00:00Z'))
    const gaps = hours.filter(
      (hour, index) => index > 0 && hour - hours[index - 1] !== HOUR_MS,
    )
    expect(gaps).toEqual([])
  })

  test('never both imports and exports in one hour', () => {
    for (const hour of localEnergyHours('solar', Date.now(), FIRST_READING)) {
      const [imported, exported] = (['gridImport', 'gridExport'] as const).map(
        (kind) => localEnergyAmount(kind, hour),
      )
      expect(Math.min(imported, exported)).toBe(0)
    }
  })
})
