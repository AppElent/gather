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
  test('fills every hour once, and a reset removes it', async () => {
    vi.stubEnv('CONVEX_CLOUD_URL', LOCAL)
    const t = testConvexWithLimits()
    const now = Date.now()
    expect(await t.mutation(api.seed.seedLocal, {})).toEqual({
      groupSlug: 'willow-street',
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const hours = localEnergyHours(now)
    const read = () =>
      t.run(async (ctx) => ({
        channels: await ctx.db.query('energyChannels').collect(),
        intervals: await ctx.db.query('energyIntervals').collect(),
      }))
    const { channels, intervals } = await read()
    const hourly = channels.filter((channel) =>
      intervals.some((row) => row.channelId === channel._id),
    )
    expect(hourly.map((channel) => channel.kind).sort()).toEqual([
      'gas',
      'gridExport',
      'gridImport',
      'solar',
    ])
    for (const channel of hourly)
      expect(
        intervals
          .filter((row) => row.channelId === channel._id)
          .map((row) => row.hourStart)
          .sort((a, b) => a - b),
      ).toEqual(hours)

    await t.run((ctx) => resetSample(ctx))
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await read()).toEqual({ channels: [], intervals: [] })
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
    await t.finishAllScheduledFunctions(vi.runAllTimers)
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

  test('runs up to the last whole hour, with a year-ago stretch', () => {
    const hours = localEnergyHours(Date.now())
    expect(hours.at(-1)).toBe(Date.parse('2026-12-09T13:00:00Z'))
    expect(new Set(hours).size).toBe(hours.length)
    expect(hours.every((hour) => hour % HOUR_MS === 0)).toBe(true)
    expect(new Date(hours[0]).getUTCFullYear()).toBe(2025)
  })

  test('never both imports and exports in one hour', () => {
    for (const hour of localEnergyHours(Date.now())) {
      const [imported, exported] = (['gridImport', 'gridExport'] as const).map(
        (kind) => localEnergyAmount(kind, hour),
      )
      expect(Math.min(imported, exported)).toBe(0)
    }
  })
})
