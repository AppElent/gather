import { addDays } from '@gather/core/civil-date'
import {
  amsterdamDayHours,
  amsterdamDayStart,
  mergeEnergyPeriods,
} from '@gather/core/energy'
import { describe, expect, test } from 'vitest'
import { alice, bob, carol, testConvexWithLimits } from '../test/convexHarness'
import {
  DYNAMIC_TERMS,
  FIXED_TERMS,
  HOME,
  insertContract,
  insertManualMeters,
  insertReading,
  insertSite,
  seedEnergyGroups,
} from '../test/energyUsageFixture'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { MAX_CHANNELS } from './lib/energyChannelLimit'

/**
 * Usage and costs (APP-494), computed from typed readings and hourly
 * intervals when they are read.
 */

type Contract = Omit<
  Doc<'energyContracts'>,
  '_id' | '_creationTime' | 'groupId' | 'siteId'
>

/**
 * Readings at noon on 1 and 11 November 2026. Per whole day in between:
 * 4 kWh T1, 6 kWh T2, 3 kWh exported and 2 m³ gas; half that on the 1st and
 * the 11th. With the fixed contract that is the day worked out by hand in
 * `packages/core/src/energyUsage.test.ts`.
 */
async function seedReadSite(options: { contract?: Contract | null } = {}) {
  const seeded = await seedEnergyGroups()
  const { t, homeId, aliceId } = seeded
  const meters = await t.run(async (ctx) => {
    const siteId = await insertSite(ctx, homeId, aliceId)
    const meters = await insertManualMeters(ctx, homeId, siteId, aliceId)
    const read = (day: string, values: [number, number, number, number]) =>
      Promise.all(
        [meters.importT1, meters.importT2, meters.exportId, meters.gas].map(
          (channelId, index) =>
            insertReading(ctx, homeId, channelId, day, values[index] as number),
        ),
      )
    await read('2026-11-01', [1000, 2000, 500, 300])
    await read('2026-11-11', [1040, 2060, 530, 320])
    const contract =
      options.contract === undefined ? FIXED_TERMS : options.contract
    if (contract) await insertContract(ctx, homeId, siteId, contract)
    return { siteId, ...meters }
  })
  return { ...seeded, ...meters }
}

const NOVEMBER = { ...HOME, month: '2026-11', today: '2026-11-20' }

describe('a month from typed readings', () => {
  test('totals the days between the readings, all estimated', async () => {
    const { t } = await seedReadSite()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month).not.toBeNull()
    if (!month) return
    expect(month.siteName).toBe('Thuis')
    expect(month.hasHourly).toBe(false)
    expect(month.days).toHaveLength(30)
    expect(month.totals.importKwh).toBeCloseTo(100)
    expect(month.totals.exportKwh).toBeCloseTo(30)
    expect(month.totals.gasM3).toBeCloseTo(20)
    expect(month.totals.daysWithData).toBe(11)
    expect(month.totals.firstDay).toBe('2026-11-01')
    expect(month.totals.lastDay).toBe('2026-11-11')
    expect(month.totals.estimated).toBe(true)
    expect(month.contract).toMatchObject({ kind: 'fixed', supplierName: 'Eneco' })
    expect(month.netMeteringChoice).toBe(true)
  })

  test('costs a whole day to the cent, with and without net metering', async () => {
    const { t } = await seedReadSite()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const tenth = month?.days.find((day) => day.day === '2026-11-10')
    expect(tenth).toMatchObject({ hasData: true, estimated: true, costStatus: 'ok' })
    expect(tenth?.costWithoutNet).toEqual({
      importCents: 473,
      exportCents: -18,
      gasCents: 411,
      fixedCents: 113,
      creditCents: -174,
      totalCents: 805,
    })
    expect(tenth?.cost).toEqual({
      importCents: 473,
      exportCents: -142,
      gasCents: 411,
      fixedCents: 113,
      creditCents: -174,
      totalCents: 681,
    })
  })

  test('the month’s cost is the sum of its days', async () => {
    const { t } = await seedReadSite()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    if (!month?.totals.cost || !month.totals.costWithoutNet) {
      throw new Error('expected costs')
    }
    const { days } = month
    const sum = (pick: (day: (typeof days)[number]) => number) =>
      days.reduce((total, day) => total + pick(day), 0)
    expect(month.totals.cost.totalCents).toBe(
      sum((day) => day.cost?.totalCents ?? 0),
    )
    expect(month.totals.costWithoutNet.totalCents).toBe(
      sum((day) => day.costWithoutNet?.totalCents ?? 0),
    )
    // Net metering earns more for the same export; import is the same.
    expect(month.totals.cost.importCents).toBe(
      month.totals.costWithoutNet.importCents,
    )
    expect(month.totals.cost.exportCents).toBeLessThan(
      month.totals.costWithoutNet.exportCents,
    )
    expect(month.totals.costStatus).toBe('ok')
    expect(month.totals.costMissingDays).toBe(0)
  })

  test('days after today have no data, even with a later reading', async () => {
    const { t } = await seedReadSite()
    const month = await t
      .withIdentity(bob)
      .query(api.energyUsage.month, { ...NOVEMBER, today: '2026-11-05' })
    expect(month?.totals.daysWithData).toBe(5)
    expect(month?.totals.importKwh).toBeCloseTo(45) // 5 + 4 × 10
    for (const day of month?.days.filter((each) => each.day > '2026-11-05') ??
      []) {
      expect(day).toMatchObject({
        hasData: false,
        cost: null,
        costWithoutNet: null,
        costStatus: 'noData',
      })
    }
    // Days after the last reading have nothing either, never a zero.
    const later = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(later?.days.find((day) => day.day === '2026-11-15')).toMatchObject({
      hasData: false,
      costStatus: 'noData',
    })
  })

  test('without a contract the usage shows and the costs say why they are missing', async () => {
    const { t } = await seedReadSite({ contract: null })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month?.totals.importKwh).toBeCloseTo(100)
    expect(month?.totals.cost).toBeNull()
    expect(month?.totals.costWithoutNet).toBeNull()
    expect(month?.totals.costStatus).toBe('noContract')
    expect(month?.totals.costMissingDays).toBe(11)
    expect(month?.contract).toBeNull()
    expect(month?.netMeteringChoice).toBe(false)
  })

  test('from 2027 there is no net metering choice and costs are without', async () => {
    const { t, homeId, importT1, importT2, exportId, gas } = await seedReadSite()
    await t.run(async (ctx) => {
      const readings: [Id<'energyChannels'>, number][] = [
        [importT1, 1300],
        [importT2, 2400],
        [exportId, 600],
        [gas, 500],
      ]
      for (const [channelId, value] of readings) {
        await insertReading(ctx, homeId, channelId, '2027-01-20', value)
      }
    })
    const january = await t.withIdentity(bob).query(api.energyUsage.month, {
      ...HOME,
      month: '2027-01',
      today: '2027-01-31',
    })
    expect(january?.netMeteringChoice).toBe(false)
    expect(january?.contract?.netMetering).toBe(true)
    expect(january?.totals.daysWithData).toBe(20)
    expect(january?.totals.cost).not.toBeNull()
    expect(january?.totals.cost).toEqual(january?.totals.costWithoutNet)
    for (const day of january?.days ?? []) {
      expect(day.cost).toEqual(day.costWithoutNet)
    }
    // The same stretch in December 2026 still nets.
    const december = await t.withIdentity(bob).query(api.energyUsage.month, {
      ...HOME,
      month: '2026-12',
      today: '2026-12-31',
    })
    expect(december?.netMeteringChoice).toBe(true)
    expect(december?.totals.cost?.exportCents).toBeLessThan(
      december?.totals.costWithoutNet?.exportCents ?? 0,
    )
  })
})

describe('fixed costs and the tax credit', () => {
  // Per day in November: 113 ct fixed, 174 ct credit.
  test('run on every day of a month with gaps', async () => {
    const { t } = await seedReadSite()
    const month = await t
      .withIdentity(bob)
      .query(api.energyUsage.month, { ...NOVEMBER, today: '2026-11-30' })
    expect(month?.totals.daysWithData).toBe(11)
    expect(month?.totals.cost?.fixedCents).toBe(30 * 113)
    expect(month?.totals.cost?.creditCents).toBe(-30 * 174)
    const gap = month?.days.find((day) => day.day === '2026-11-25')
    expect(gap).toMatchObject({ hasData: false, costStatus: 'noData' })
    expect(gap?.cost).toEqual({
      importCents: 0,
      exportCents: 0,
      gasCents: 0,
      fixedCents: 113,
      creditCents: -174,
      totalCents: -61,
    })
  })

  test('run up to and including today, never on days to come', async () => {
    const { t } = await seedReadSite()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month?.totals.cost?.fixedCents).toBe(20 * 113)
    expect(month?.totals.costWithoutNet?.creditCents).toBe(-20 * 174)
    expect(month?.days.find((day) => day.day === '2026-11-20')?.cost).not.toBeNull()
    expect(month?.days.find((day) => day.day === '2026-11-21')?.cost).toBeNull()
  })

  test('run only from the day the contract starts', async () => {
    const { t } = await seedReadSite({
      contract: { ...FIXED_TERMS, validFrom: '2026-11-06' },
    })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month?.totals.cost?.fixedCents).toBe(15 * 113)
  })

  test('run in a month without any usage, with the status still saying so', async () => {
    const { t } = await seedReadSite()
    const month = await t
      .withIdentity(bob)
      .query(api.energyUsage.month, { ...NOVEMBER, month: '2026-10' })
    expect(month?.totals).toMatchObject({
      daysWithData: 0,
      costStatus: 'noData',
      cost: {
        importCents: 0,
        fixedCents: 31 * 109, // €33.94 over 31 days
        creditCents: -31 * 174,
        totalCents: 31 * (109 - 174),
      },
    })
  })
})

describe('a dynamic contract', () => {
  test('a month with an unpriced day totals the priced ones and all fixed costs', async () => {
    const { t } = await seedReadSite({
      contract: { ...DYNAMIC_TERMS, monthlyFixedCents: 3000, vatPercent: 0 },
    })
    await t.run(async (ctx) => {
      for (const day of ['2026-11-01', '2026-11-02', '2026-11-03']) {
        await priceDay(ctx, day, 'energyzero', 0.1)
      }
    })
    const month = await t
      .withIdentity(bob)
      .query(api.energyUsage.month, { ...NOVEMBER, today: '2026-11-04' })
    expect(month?.totals).toMatchObject({
      daysWithData: 4,
      costMissingDays: 1,
      costStatus: 'ok',
    })
    const fourth = month?.days.find((day) => day.day === '2026-11-04')
    expect(fourth?.costStatus).toBe('noPrices')
    expect(fourth?.cost).toMatchObject({
      importCents: 0,
      gasCents: 0,
      fixedCents: 100,
      totalCents: 100,
    })
    // 2.5 days of 10 kWh × (0.10 + 0.02 + 0.10), excl. VAT here.
    expect(month?.totals.cost?.importCents).toBe(550)
    expect(month?.totals.cost?.fixedCents).toBe(400)
    // Alone, that day has only its fixed cost, and says so.
    const day = await t.withIdentity(bob).query(api.energyUsage.day, {
      ...HOME,
      day: '2026-11-04',
      today: '2026-11-04',
    })
    expect(day?.totals).toMatchObject({
      costStatus: 'noPrices',
      cost: { importCents: 0, fixedCents: 100, totalCents: 100 },
    })
  })

  test('without prices has no costs, never a number', async () => {
    const { t } = await seedReadSite({ contract: DYNAMIC_TERMS })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month?.totals.importKwh).toBeCloseTo(100)
    expect(month?.totals.cost).toBeNull()
    expect(month?.totals.costWithoutNet).toBeNull()
    expect(month?.totals.costStatus).toBe('noPrices')
    for (const day of month?.days ?? []) {
      expect(day.cost).toBeNull()
      expect(day.costWithoutNet).toBeNull()
    }
  })

  test('with market prices costs each day at its average price', async () => {
    const { t } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      for (let date = 1; date <= 11; date++) {
        const day = `2026-11-${String(date).padStart(2, '0')}`
        const start = amsterdamDayStart(day)
        // 96 quarter hours alternating 0.08 and 0.12: an average of 0.10.
        for (let quarter = 0; quarter < 96; quarter++) {
          await ctx.db.insert('energyPrices', {
            provider: 'energyzero',
            carrier: 'electricity',
            start: start + quarter * 15 * 60_000,
            minutes: 15,
            eurPerUnit: quarter % 2 === 0 ? 0.08 : 0.12,
          })
        }
        await ctx.db.insert('energyPrices', {
          provider: 'energyzero',
          carrier: 'gas',
          start: start + 6 * 3_600_000,
          minutes: 1440,
          eurPerUnit: 0.5,
        })
      }
    })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(month?.totals.costStatus).toBe('ok')
    /*
     * A whole day: 10 kWh × (0.10 + 0.02 + 0.10) × 1.21 = 2.662 → 266 ct;
     * export 3 kWh × (0.10 − 0.01) = 0.27 → −27 ct; gas 2 m³ × (0.50 + 0.05
     * + 0.60) × 1.21 = 2.783 → 278 ct. No fixed costs, no credit.
     */
    expect(month?.days.find((day) => day.day === '2026-11-10')?.cost).toEqual({
      importCents: 266,
      exportCents: -27,
      gasCents: 278,
      fixedCents: 0,
      creditCents: 0,
      totalCents: 517,
    })
    expect(month?.totals.cost?.totalCents).toBeGreaterThan(0)
  })

  /** One price all day, of a provider or of a feed. */
  async function priceDay(
    ctx: MutationCtx,
    day: string,
    provider: 'energyzero' | 'entsoe' | 'tibber',
    eurPerUnit: number,
    feedId?: Id<'energyPriceFeeds'>,
  ) {
    await ctx.db.insert('energyPrices', {
      provider,
      feedId,
      carrier: 'electricity',
      start: amsterdamDayStart(day),
      minutes: 1440,
      eurPerUnit,
    })
    if (provider === 'energyzero') {
      await ctx.db.insert('energyPrices', {
        provider,
        carrier: 'gas',
        start: amsterdamDayStart(day) + 6 * 3_600_000,
        minutes: 1440,
        eurPerUnit: 0.5,
      })
    }
  }
  const feedRow = (
    homeId: Id<'groups'>,
    siteId: Id<'energySites'>,
    provider: 'entsoe' | 'tibber',
  ) => ({
    groupId: homeId,
    siteId,
    provider,
    scope: provider === 'tibber' ? ('account' as const) : ('market' as const),
    secret: 'key',
    includesTaxes: provider === 'tibber',
    status: 'ok' as const,
  })
  const costOn = async (
    t: Awaited<ReturnType<typeof seedReadSite>>['t'],
    day: string,
  ) => {
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    return month?.days.find((each) => each.day === day)
  }

  test("another Group's account prices never price this one (APP-493)", async () => {
    const { t, otherId, carolId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      const otherSite = await insertSite(ctx, otherId, carolId)
      const feedId = await ctx.db.insert(
        'energyPriceFeeds',
        feedRow(otherId, otherSite, 'tibber'),
      )
      await priceDay(ctx, '2026-11-10', 'energyzero', 0.1)
      await priceDay(ctx, '2026-11-10', 'tibber', 9, feedId)
    })
    expect((await costOn(t, '2026-11-10'))?.cost?.importCents).toBe(266)
  })

  test('account prices are the import price; gas and export keep the contract (APP-493)', async () => {
    const { t, homeId, siteId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      const feedId = await ctx.db.insert(
        'energyPriceFeeds',
        feedRow(homeId, siteId, 'tibber'),
      )
      await priceDay(ctx, '2026-11-10', 'energyzero', 0.1)
      await priceDay(ctx, '2026-11-10', 'tibber', 0.3, feedId)
    })
    // 10 kWh × 0.30, with no markup, tax or VAT on top; the rest as above.
    expect((await costOn(t, '2026-11-10'))?.cost).toEqual({
      importCents: 300,
      exportCents: -27,
      gasCents: 278,
      fixedCents: 0,
      creditCents: 0,
      totalCents: 551,
    })
  })

  test('another source later rewrites no account day (APP-493)', async () => {
    const { t, homeId, siteId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      const feedId = await ctx.db.insert('energyPriceFeeds', {
        ...feedRow(homeId, siteId, 'tibber'),
        provider: 'energyzero',
        scope: 'market',
        includesTaxes: false,
        secret: undefined,
      })
      for (const day of ['2026-11-09', '2026-11-10']) {
        await priceDay(ctx, day, 'energyzero', 0.1)
      }
      await priceDay(ctx, '2026-11-09', 'tibber', 0.3, feedId)
    })
    expect((await costOn(t, '2026-11-09'))?.cost?.importCents).toBe(300)
    expect((await costOn(t, '2026-11-10'))?.cost?.importCents).toBe(266)
  })

  test('a day an account feed missed has no price, never the market one (APP-493)', async () => {
    const { t, homeId, siteId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      const feedId = await ctx.db.insert(
        'energyPriceFeeds',
        feedRow(homeId, siteId, 'tibber'),
      )
      for (const day of ['2026-11-08', '2026-11-09', '2026-11-10']) {
        await priceDay(ctx, day, 'energyzero', 0.1)
      }
      await priceDay(ctx, '2026-11-09', 'tibber', 0.3, feedId)
    })
    // Before the feed's first day it was not the source yet.
    expect((await costOn(t, '2026-11-08'))?.cost?.importCents).toBe(266)
    expect(await costOn(t, '2026-11-10')).toMatchObject({
      cost: null,
      costStatus: 'noPrices',
    })
  })

  test('returning to an account source rewrites no day between (APP-493)', async () => {
    const { t, homeId, siteId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      const earlier = await ctx.db.insert('energyPriceFeeds', {
        ...feedRow(homeId, siteId, 'tibber'),
        provider: 'energyzero',
        scope: 'market',
        includesTaxes: false,
        secret: undefined,
      })
      const now = await ctx.db.insert(
        'energyPriceFeeds',
        feedRow(homeId, siteId, 'tibber'),
      )
      for (const day of ['2026-11-08', '2026-11-09', '2026-11-10']) {
        await priceDay(ctx, day, 'energyzero', 0.1)
      }
      await priceDay(ctx, '2026-11-08', 'tibber', 0.3, earlier)
      await priceDay(ctx, '2026-11-10', 'tibber', 0.4, now)
    })
    expect((await costOn(t, '2026-11-08'))?.cost?.importCents).toBe(300)
    expect((await costOn(t, '2026-11-09'))?.cost?.importCents).toBe(266)
    expect((await costOn(t, '2026-11-10'))?.cost?.importCents).toBe(400)
  })

  test('ENTSO-E prices a day it has, EnergyZero the others (APP-493)', async () => {
    const { t, homeId, siteId } = await seedReadSite({ contract: DYNAMIC_TERMS })
    await t.run(async (ctx) => {
      await ctx.db.insert('energyPriceFeeds', feedRow(homeId, siteId, 'entsoe'))
      for (const day of ['2026-11-09', '2026-11-10']) {
        await priceDay(ctx, day, 'energyzero', 0.1)
      }
      await priceDay(ctx, '2026-11-10', 'entsoe', 0.2)
    })
    expect((await costOn(t, '2026-11-09'))?.cost?.importCents).toBe(266)
    // 10 × (0.20 + 0.02 + 0.10) × 1.21
    expect((await costOn(t, '2026-11-10'))?.cost?.importCents).toBe(387)
  })
})

describe('net metering', () => {
  /** A grey 9 November (10 kWh bought) and a sunny 10th (10 kWh sold). */
  async function seedGreyAndSunny() {
    const seeded = await seedEnergyGroups()
    const { t, homeId, aliceId } = seeded
    await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      const channel = (kind: 'gridImport' | 'gridExport') =>
        ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind,
          unit: 'kWh',
        })
      const importId = await channel('gridImport')
      const exportId = await channel('gridExport')
      const at = (day: string) => amsterdamDayHours(day)[12] as number
      for (const [channelId, day] of [
        [importId, '2026-11-09'],
        [exportId, '2026-11-10'],
      ] as const) {
        await ctx.db.insert('energyIntervals', {
          groupId: homeId,
          channelId,
          hourStart: at(day),
          amount: 10,
          estimated: false,
        })
      }
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
    })
    return seeded
  }

  test('nets the month, so a sunny day offsets a grey one', async () => {
    const { t } = await seedGreyAndSunny()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const sunny = month?.days.find((day) => day.day === '2026-11-10')
    // Without: 10 kWh × 0.06 = −60 ct. With: all 10 netted at the 9th's
    // import price, so the month's electricity comes to nothing.
    expect(sunny?.costWithoutNet?.exportCents).toBe(-60)
    expect(sunny?.cost?.exportCents).toBe(-(month?.totals.cost?.importCents ?? 0))
    expect(
      (month?.totals.cost?.importCents ?? 0) + (month?.totals.cost?.exportCents ?? 0),
    ).toBe(0)
  })

  test('a supplier switch mid-month nets each contract on its own', async () => {
    const { t, homeId } = await seedGreyAndSunny()
    await t.run(async (ctx) => {
      const site = await ctx.db
        .query('energySites')
        .withIndex('by_group', (q) => q.eq('groupId', homeId))
        .first()
      if (site) {
        await insertContract(ctx, homeId, site._id, {
          ...FIXED_TERMS,
          validFrom: '2026-11-10',
        })
      }
    })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const sunny = month?.days.find((day) => day.day === '2026-11-10')
    // The 10th's contract had no import to net against.
    expect(sunny?.cost?.exportCents).toBe(-60)
  })

  test('a day shows its share of the month, as the month does', async () => {
    const { t } = await seedGreyAndSunny()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.days[0]?.cost).toEqual(
      month?.days.find((each) => each.day === '2026-11-10')?.cost,
    )
    expect(day?.totals.cost?.exportCents).toBeLessThan(-60)
  })
})

describe('a year', () => {
  test('is twelve months summed, without a rollup', async () => {
    const { t, homeId, aliceId } = await seedEnergyGroups()
    await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const meters = await insertManualMeters(ctx, homeId, siteId, aliceId)
      for (let month = 1; month <= 12; month++) {
        const day = `2026-${String(month).padStart(2, '0')}-01`
        await insertReading(ctx, homeId, meters.importT1, day, month * 100)
      }
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
    })
    const months = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        t.withIdentity(bob).query(api.energyUsage.month, {
          ...HOME,
          month: `2026-${String(index + 1).padStart(2, '0')}`,
          today: '2026-12-31',
        }),
      ),
    )
    const year = months.reduce(
      (total, month) => total + (month?.totals.importKwh ?? 0),
      0,
    )
    // From the first reading (1 January, 100) to the last (1 December, 1200).
    expect(year).toBeCloseTo(1100)
    expect(months[0]?.totals.importKwh).toBeCloseTo(100 * (30.5 / 31))
    expect(months[11]?.totals.daysWithData).toBe(1)
  })
})

/** A Home Assistant source with hourly import, export, solar and two batteries. */
async function seedHourlySite(day: string, terms: Contract = FIXED_TERMS) {
  const seeded = await seedEnergyGroups()
  const { t, homeId, aliceId } = seeded
  await t.run(async (ctx) => {
    const siteId = await insertSite(ctx, homeId, aliceId)
    const sourceId = await ctx.db.insert('energySources', {
      groupId: homeId,
      siteId,
      kind: 'homeAssistant',
      label: 'Home Assistant',
      status: 'ok',
      connectedByUserId: aliceId,
    })
    const channel = (
      kind: Doc<'energyChannels'>['kind'],
      unit: Doc<'energyChannels'>['unit'],
    ) =>
      ctx.db.insert('energyChannels', {
        groupId: homeId,
        siteId,
        sourceId,
        kind,
        unit,
      })
    const importId = await channel('gridImport', 'kWh')
    const exportId = await channel('gridExport', 'kWh')
    const solarId = await channel('solar', 'kWh')
    const socA = await channel('batterySoc', 'percent')
    const socB = await channel('batterySoc', 'percent')
    const hours = amsterdamDayHours(day)
    const interval = (
      channelId: Id<'energyChannels'>,
      hourStart: number,
      amount: number,
    ) =>
      ctx.db.insert('energyIntervals', {
        groupId: homeId,
        channelId,
        hourStart,
        amount,
        estimated: false,
      })
    for (const hourStart of hours) await interval(importId, hourStart, 0.5)
    const noon = hours[12] as number
    await interval(exportId, noon, 1)
    await interval(solarId, noon, 2)
    await interval(socA, hours[0] as number, 40)
    await interval(socB, hours[0] as number, 60)
    await insertContract(ctx, homeId, siteId, terms)
  })
  return seeded
}

describe('a day', () => {
  test('from an hourly source has its hours, with the average state of charge', async () => {
    const { t } = await seedHourlySite('2026-11-10')
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.hasHourly).toBe(true)
    expect(day?.channels).toMatchObject({ solar: true, batterySoc: true })
    expect(day?.hours).toHaveLength(24)
    expect(day?.hours[0]).toMatchObject({
      hourStart: amsterdamDayStart('2026-11-10'),
      hasData: true,
      importKwh: 0.5,
      socPercent: 50,
    })
    expect(day?.hours[1]?.socPercent).toBeNull()
    expect(day?.hours[12]).toMatchObject({ exportKwh: 1, solarKwh: 2 })
    expect(day?.days).toHaveLength(1)
    expect(day?.days[0]).toMatchObject({
      hasData: true,
      estimated: false,
      importKwh: 12,
      exportKwh: 1,
      solarKwh: 2,
      // Used = from the grid − exported + produced.
      consumptionKwh: 13,
      costStatus: 'ok',
    })
  })

  test('a dynamic contract prices each hour, even when solar is only an estimate', async () => {
    const { t } = await seedHourlySite('2026-11-10', DYNAMIC_TERMS)
    await t.run(async (ctx) => {
      // 0.10 a kWh in the night and morning, 0.30 from noon.
      for (const [index, start] of amsterdamDayHours('2026-11-10').entries()) {
        await ctx.db.insert('energyPrices', {
          provider: 'energyzero',
          carrier: 'electricity',
          start,
          minutes: 60,
          eurPerUnit: index < 12 ? 0.1 : 0.3,
        })
      }
      // More from the grid in the dear hours, so hour and day prices differ.
      const noon = amsterdamDayHours('2026-11-10')[12] as number
      for (const interval of await ctx.db.query('energyIntervals').collect()) {
        if (interval.amount === 0.5 && interval.hourStart >= noon) {
          await ctx.db.patch(interval._id, { amount: 1.5 })
        }
      }
    })
    const importCents = async () => {
      const day = await t
        .withIdentity(bob)
        .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
      return day?.days[0]?.cost?.importCents
    }
    const hourly = await importCents()
    await t.run(async (ctx) => {
      // An estimate on a channel that is not grid import or export.
      for (const interval of await ctx.db.query('energyIntervals').collect()) {
        if (interval.amount === 2) await ctx.db.patch(interval._id, { estimated: true })
      }
    })
    expect(hourly).toBeDefined()
    expect(await importCents()).toBe(hourly)
  })

  test('on the day the clocks go back has 25 hours', async () => {
    const { t } = await seedHourlySite('2026-10-25')
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-10-25', today: '2026-11-20' })
    expect(day?.hours).toHaveLength(25)
    expect(day?.days[0]?.importKwh).toBeCloseTo(12.5)
  })

  test('after today has nothing in it, not even fixed costs', async () => {
    const { t } = await seedReadSite()
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-06', today: '2026-11-05' })
    // The reading of the 11th reaches the 6th, but that day is still to come.
    expect(day?.days).toEqual([
      expect.objectContaining({
        day: '2026-11-06',
        hasData: false,
        importKwh: 0,
        cost: null,
        costWithoutNet: null,
        costStatus: 'noData',
      }),
    ])
    expect(day?.totals).toMatchObject({
      daysWithData: 0,
      cost: null,
      costWithoutNet: null,
      costStatus: 'noData',
    })
  })

  test('after today from an hourly source has empty hours', async () => {
    const { t } = await seedHourlySite('2026-11-21')
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-21', today: '2026-11-20' })
    expect(day?.hours).toHaveLength(24)
    expect(day?.hours.every((hour) => !hour.hasData)).toBe(true)
    expect(day?.hours[0]).toMatchObject({ importKwh: 0, solarKwh: null })
    expect(day?.totals.cost).toBeNull()
  })

  test('from typed readings is an estimate without hours', async () => {
    const { t } = await seedReadSite()
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.hasHourly).toBe(false)
    expect(day?.hours).toEqual([])
    expect(day?.days[0]).toMatchObject({ estimated: true, costStatus: 'ok' })
    expect(day?.days[0]?.importKwh).toBeCloseTo(10)
    expect(day?.netMeteringChoice).toBe(true)
  })
})

type HourlyChannel = {
  offPeriods?: Doc<'energyChannels'>['offPeriods']
  kind: Doc<'energyChannels'>['kind']
  tariff?: 't1' | 't2'
  /** Hour offsets from midnight, also just outside the day. */
  hours: number[]
  amount: number
}

/**
 * Two hourly sources on one address, each with its channels, added in the
 * order given (APP-727). The first is Home Assistant.
 */
async function createTwoSources(
  day: string,
  first: HourlyChannel[],
  second: { kind: 'enelogic' | 'homeWizard'; channels: HourlyChannel[] },
  /** Typed meters, read 0 five days before `day` and `value` at `until`. */
  typed: {
    kind: 'gridImport' | 'solar' | 'gas'
    value: number
    until: number
  }[] = [],
  terms: Contract = FIXED_TERMS,
) {
  const seeded = await seedEnergyGroups()
  const { t, homeId, aliceId } = seeded
  await t.run(async (ctx) => {
    const siteId = await insertSite(ctx, homeId, aliceId)
    const start = amsterdamDayStart(day)
    const add = async (
      kind: Doc<'energySources'>['kind'],
      channels: HourlyChannel[],
    ) => {
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind,
        label: kind,
        status: 'ok',
        connectedByUserId: aliceId,
      })
      for (const each of channels) {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind: each.kind,
          offPeriods: each.offPeriods,
          ...(each.tariff ? { tariff: each.tariff } : {}),
          unit: 'kWh',
        })
        for (const index of each.hours) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart: start + index * 3_600_000,
            amount: each.amount,
            estimated: false,
          })
        }
      }
    }
    await add('homeAssistant', first)
    await add(second.kind, second.channels)
    if (typed.length) {
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'manual',
        label: 'manual',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      for (const { kind, value, until } of typed) {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind,
          unit: kind === 'gas' ? 'm3' : 'kWh',
        })
        for (const [at, read] of [
          [amsterdamDayStart(addDays(day, -5)), 0],
          [until, value],
        ] as const) {
          await ctx.db.insert('energyReadings', {
            groupId: homeId,
            channelId,
            at,
            value: read,
          })
        }
      }
    }
    await insertContract(ctx, homeId, siteId, terms)
  })
  return t
}

async function seedTwoSources(...args: Parameters<typeof createTwoSources>) {
  const [day] = args
  const t = await createTwoSources(...args)
  const read = await t
    .withIdentity(bob)
    .query(api.energyUsage.day, { ...HOME, day, today: '2026-11-20' })
  const month = await t
    .withIdentity(bob)
    .query(api.energyUsage.month, { ...HOME, month: day.slice(0, 7), today: '2026-11-20' })
  // A day reads the same in its month as on its own.
  expect(month?.days.find((each) => each.day === day)).toMatchObject({
    consumptionKwh: expect.closeTo(read?.days[0]?.consumptionKwh ?? Number.NaN),
    usageMeasured: read?.days[0]?.usageMeasured,
  })
  return read
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => from + index)
const ALL_DAY = range(0, 24)

describe('two hourly sources of the same thing (APP-727)', () => {
  test('count each hour once, from the source added first', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [{ kind: 'gridImport', hours: ALL_DAY, amount: 0.5 }],
      {
        kind: 'enelogic',
        channels: [{ kind: 'gridImport', hours: ALL_DAY, amount: 0.4 }],
      },
    )
    expect(day?.days[0]?.importKwh).toBeCloseTo(12)
    expect(day?.hours.every((hour) => hour.importKwh === 0.5)).toBe(true)
  })

  test('the later source fills the hours the first has not, such as its history', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [{ kind: 'gridImport', hours: range(12, 24), amount: 0.5 }],
      {
        kind: 'enelogic',
        channels: [
          { kind: 'gridImport', tariff: 't1', hours: ALL_DAY, amount: 0.3 },
          { kind: 'gridImport', tariff: 't2', hours: ALL_DAY, amount: 0.1 },
        ],
      },
    )
    // Twelve hours of 0.4 from Enelogic, then twelve of 0.5 from Home Assistant.
    expect(day?.days[0]?.importKwh).toBeCloseTo(10.8)
    expect(day?.hours[0]?.importKwh).toBeCloseTo(0.4)
    expect(day?.hours[12]?.importKwh).toBeCloseTo(0.5)
  })

  test('a source with the whole hour wins over one with a single tariff', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [{ kind: 'gridImport', tariff: 't1', hours: ALL_DAY, amount: 0.3 }],
      {
        kind: 'homeWizard',
        channels: [{ kind: 'gridImport', hours: ALL_DAY, amount: 0.5 }],
      },
    )
    expect(day?.days[0]?.importKwh).toBeCloseTo(12)
  })

  test('both tariffs of the first beat the second’s total', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', tariff: 't1', hours: ALL_DAY, amount: 0.3 },
        { kind: 'gridImport', tariff: 't2', hours: ALL_DAY, amount: 0.1 },
      ],
      {
        kind: 'enelogic',
        channels: [{ kind: 'gridImport', hours: ALL_DAY, amount: 0.5 }],
      },
    )
    expect(day?.days[0]?.importKwh).toBeCloseTo(9.6)
  })

  test('a tariff each from two sources counts both; the same tariff once', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', tariff: 't1', hours: ALL_DAY, amount: 0.3 },
        { kind: 'gridExport', tariff: 't1', hours: ALL_DAY, amount: 0.2 },
      ],
      {
        kind: 'enelogic',
        channels: [
          { kind: 'gridImport', tariff: 't2', hours: ALL_DAY, amount: 0.1 },
          { kind: 'gridExport', tariff: 't1', hours: ALL_DAY, amount: 0.25 },
        ],
      },
    )
    expect(day?.days[0]?.importKwh).toBeCloseTo(9.6)
    expect(day?.days[0]?.exportKwh).toBeCloseTo(4.8)
  })

  test('a source keeps its rank after the channel that gave it retired', async () => {
    const { t, homeId, aliceId } = await seedEnergyGroups()
    const day = '2026-11-10'
    await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const source = (kind: Doc<'energySources'>['kind']) =>
        ctx.db.insert('energySources', {
          groupId: homeId,
          siteId,
          kind,
          label: kind,
          status: 'ok',
          connectedByUserId: aliceId,
        })
      const homeAssistant = await source('homeAssistant')
      const enelogic = await source('enelogic')
      const channel = (
        sourceId: Id<'energySources'>,
        retiredAt?: number,
      ) =>
        ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind: 'gridImport',
          unit: 'kWh',
          ...(retiredAt ? { retiredAt } : {}),
        })
      // Home Assistant's first meter, retired before the month; then
      // Enelogic; then Home Assistant's new meter.
      await channel(homeAssistant, amsterdamDayStart('2026-10-15'))
      const enelogicId = await channel(enelogic)
      const replacementId = await channel(homeAssistant)
      for (const hourStart of amsterdamDayHours(day)) {
        for (const [channelId, amount] of [
          [enelogicId, 0.4],
          [replacementId, 0.5],
        ] as const) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart,
            amount,
            estimated: false,
          })
        }
      }
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
    })
    const read = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day, today: '2026-11-20' })
    expect(read?.days[0]?.importKwh).toBeCloseTo(12)
  })

  test('solar counts once, and a kind only one source has is untouched', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'solar', hours: [12], amount: 2 },
        { kind: 'gridImport', hours: ALL_DAY, amount: 0.5 },
      ],
      {
        kind: 'homeWizard',
        channels: [
          { kind: 'solar', hours: [11, 12], amount: 1.5 },
          { kind: 'gridExport', hours: [12], amount: 1 },
        ],
      },
    )
    expect(day?.days[0]).toMatchObject({ solarKwh: 3.5, exportKwh: 1 })
    expect(day?.days[0]?.importKwh).toBeCloseTo(12)
    expect(day?.hours[12]).toMatchObject({ solarKwh: 2, exportKwh: 1 })
  })
})

describe('Verbruik charts (APP-1313)', () => {
  test('each hour carries its gas, its import cost and what export earned', async () => {
    const { t } = await seedHourlySite('2026-11-10')
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    // 0.5 kWh at (0.29 + 0.1088) × 1.21 = € 0.4825 a kWh.
    expect(day?.hours[0]).toMatchObject({ importCents: 24, exportCents: 0, gasM3: null })
    expect(day?.hours[0]?.importEurPerKwh).toBeCloseTo(0.4825, 4)
    // 1 kWh sent back at noon earns the fixed contract's 0.06.
    expect(day?.hours[12]?.exportCents).toBe(-6)
    // The hours add up to the day before net metering, to rounding.
    const hours = day?.hours ?? []
    const sum = hours.reduce((total, hour) => total + (hour.importCents ?? 0), 0)
    expect(Math.abs(sum - (day?.days[0]?.costWithoutNet?.importCents ?? 0))).toBeLessThanOrEqual(12)
  })

  test('typed solar on a fully caught-up day still contributes across a month boundary', async () => {
    const day = await seedTwoSources(
      '2026-10-31',
      [{ kind: 'gridImport', hours: [-1, 24], amount: 1 }],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'solar', value: 144, until: amsterdamDayStart('2026-11-01') }],
    )
    expect(day?.days[0]).toMatchObject({
      usageMeasured: false,
      usageCounted: true,
      consumptionKwh: 24,
    })
  })

  test('a discarded row does not interrupt another channel’s catch-up', async () => {
    const from = amsterdamDayStart('2026-11-10') + 12 * 3_600_000
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: [10, 14], amount: 1 },
        { kind: 'solar', hours: [11, 12, 13], amount: 1 },
      ],
      { kind: 'enelogic', channels: [
        { kind: 'gridImport', hours: [12], amount: 9, offPeriods: [{ from, to: from + 3_600_000 }] },
      ] },
    )
    expect(day?.days[0]?.consumptionKwh).toBe(5)
    expect(day?.hours.slice(11, 14).map((hour) => hour.usageCounted)).toEqual([true, true, true])
  })

  test.each([-1, 24])('an excluded boundary row at %i leaves another channel’s overnight gap intact', async (index) => {
    const from = amsterdamDayStart('2026-11-10') + index * 3_600_000
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: [index - 2, index + 2], amount: 1 },
        { kind: 'solar', hours: [index < 0 ? 0 : 23], amount: 1 },
      ],
      { kind: 'enelogic', channels: [
        { kind: 'gridImport', hours: [index], amount: 9, offPeriods: [{ from, to: from + 3_600_000 }] },
      ] },
    )
    expect(day?.days[0]).toMatchObject({ usageMeasured: false, usageCounted: true })
    expect(day?.hours[index < 0 ? 0 : 23]?.usageCounted).toBe(true)
  })

  test('a disabled row cannot catch up solar before the shutdown', async () => {
    const from = amsterdamDayHours('2026-11-10')[12] as number
    const to = amsterdamDayHours('2026-11-10')[14] as number
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: [10, 12, 14], amount: 1, offPeriods: [{ from, to }] },
        { kind: 'solar', hours: [11], amount: 3 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    expect(day?.hours[11]?.usageCounted).toBe(false)
    expect(day?.days[0]?.consumptionKwh).toBe(2)
  })

  test('an import channel switched off overnight has no catch-up, even without stored rows', async () => {
    const from = amsterdamDayHours('2026-11-10')[12] as number
    const to = amsterdamDayHours('2026-11-11')[2] as number
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: [11, 26], amount: 1, offPeriods: [{ from, to }] },
        { kind: 'solar', hours: [11, 12, 13], amount: 1 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    expect(day?.hours[12]?.usageCounted).toBe(false)
    expect(day?.days[0]).toMatchObject({ usageMeasured: true, consumptionKwh: 2 })
  })

  test('only the grid meter makes the use known, not the battery or the sun', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: range(0, 12), amount: 0.5 },
        { kind: 'solar', hours: range(8, 16), amount: 1 },
        { kind: 'batterySoc', hours: ALL_DAY, amount: 50 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    const measured = day?.hours.map((hour) => hour.usageMeasured)
    expect(measured).toEqual(ALL_DAY.map((index) => index < 12))
    expect(day?.hours[20]?.hasData).toBe(true)
    expect(day?.days[0]?.usageMeasured).toBe(true)
  })

  // 0.5 kWh an hour from the grid until 12:00, when its meter stops; the sun
  // and the battery go on. Only what they did before 12:00 says what was used.
  const noon = amsterdamDayHours('2026-11-10')[12] as number
  const evening = amsterdamDayStart('2026-11-15')
  test.each([
    ['sun', { kind: 'solar', hours: range(8, 17), amount: 1 }, [], 10],
    [
      'sun, and typed gas',
      { kind: 'solar', hours: range(8, 17), amount: 1 },
      [{ kind: 'gas', value: 20, until: evening }],
      10,
    ],
    [
      'a battery that charges, and typed gas',
      { kind: 'batteryCharge', hours: range(12, 21), amount: 1 },
      [{ kind: 'gas', value: 20, until: evening }],
      6,
    ],
    // 24 kWh a day: the 12 of the hours before the meter stopped.
    [
      'typed sun',
      { kind: 'batterySoc', hours: ALL_DAY, amount: 50 },
      [{ kind: 'solar', value: 240, until: evening }],
      18,
    ],
  ] as const)('a day the grid meter stopped counts the use until then: %s', async (_, other, typed, used) => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: range(0, 12), amount: 0.5 },
        // With a solar channel the battery counts too, also without sun.
        { kind: 'solar', hours: [], amount: 0 },
        { ...other, hours: [...other.hours] },
      ],
      { kind: 'enelogic', channels: [] },
      [...typed],
    )
    expect(day?.days[0]?.consumptionKwh).toBeCloseTo(used)
    expect(day?.totals.consumptionKwh).toBeCloseTo(used)
    // As its hours have it, but for typed sun, which has no hours.
    if (other.kind !== 'batterySoc') {
      const hours = day?.hours.filter((hour) => hour.usageMeasured) ?? []
      expect(hours.reduce((sum, hour) => sum + hour.consumptionKwh, 0)).toBeCloseTo(used)
    }
  })

  test.each([0, 12])('typed solar fills only hours outside hourly solar starting at %i', async (start) => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: range(0, 12), amount: 0.5 },
        { kind: 'solar', hours: range(start, start + 12), amount: 1 },
      ],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'solar', value: 240, until: evening }],
    )
    // Solar is 1 kWh/h across both sources. Only the first 12 hours count.
    expect(day?.days[0]?.consumptionKwh).toBeCloseTo(18)
  })

  test('typed grid readings make the sun count as far as they go', async () => {
    const sun = { kind: 'solar', hours: range(8, 17), amount: 1 } as const
    // 5.5 days of 24 kWh, until 12:00 on the day itself.
    const day = await seedTwoSources(
      '2026-11-10',
      [{ ...sun, hours: [...sun.hours] }],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'gridImport', value: 132, until: noon }],
    )
    expect(day?.days[0]).toMatchObject({ usageMeasured: true, solarKwh: 9 })
    expect(day?.days[0]?.consumptionKwh).toBeCloseTo(12 + 4)
  })

  test('a typed import reading at 12:05 does not cover an entire hourly solar reading', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [{ kind: 'solar', hours: [11, 12], amount: 3 }],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'gridImport', value: 132 + 5 / 60, until: noon + 5 * 60_000 }],
    )
    expect(day?.hours[11]?.usageCounted).toBe(true)
    expect(day?.hours[12]?.usageCounted).toBe(false)
    expect(day?.days[0]?.importKwh).toBeCloseTo(12 + 5 / 60)
    expect(day?.days[0]?.consumptionKwh).toBeCloseTo(12 + 5 / 60 + 3)
  })

  test('typed gas before the first grid meter is no use of 0 kWh', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [{ kind: 'gridImport', hours: [], amount: 0 }],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'gas', value: 20, until: evening }],
    )
    expect(day?.days[0]).toMatchObject({ hasData: true, usageMeasured: false })
    expect(day?.days[0]?.gasM3).toBeCloseTo(2)
  })

  test('without a grid meter a battery level alone is no use either', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'solar', hours: range(8, 12), amount: 1 },
        { kind: 'batterySoc', hours: ALL_DAY, amount: 50 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    expect(
      day?.hours.flatMap((hour, index) => (hour.usageMeasured ? [index] : [])),
    ).toEqual(range(8, 12))
    expect(day?.days[0]).toMatchObject({ usageMeasured: true, consumptionKwh: 4 })
  })

  test('a site with only typed gas has no electricity use, not 0 kWh (APP-1513)', async () => {
    const evening = amsterdamDayStart('2026-11-15')
    const day = await seedTwoSources(
      '2026-11-10',
      [],
      { kind: 'enelogic', channels: [] },
      [{ kind: 'gas', value: 20, until: evening }],
    )
    expect(day?.days[0]).toMatchObject({
      hasData: true,
      usageMeasured: false,
      usageCounted: false,
      consumptionKwh: 0,
    })
    expect(day?.totals.usageDays).toBe(0)
  })

  test('a day with only a battery level has no known use', async () => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: [], amount: 0 },
        { kind: 'solar', hours: range(8, 16), amount: 1 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    expect(day?.days[0]).toMatchObject({ hasData: true, usageMeasured: false })
    expect(day?.hours.some((hour) => hour.usageMeasured)).toBe(false)
  })

  test('an hour without a contract has no cost, never zero', async () => {
    const { t } = await seedHourlySite('2026-11-10', {
      ...FIXED_TERMS,
      validFrom: '2026-12-01',
    })
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.hours[0]).toMatchObject({ importCents: null, exportCents: null })
  })

  test('a discarded Sunday row cannot cut off solar carried into a non-netted week', async () => {
    const monday = amsterdamDayStart('2026-11-09')
    const t = await createTwoSources(
      '2026-11-08',
      [
        { kind: 'gridImport', hours: [11, 30], amount: 1 },
        { kind: 'solar', hours: range(12, 24), amount: 1 },
      ],
      { kind: 'enelogic', channels: [
        { kind: 'gridImport', hours: [23], amount: 9, offPeriods: [{ from: monday - 3_600_000, to: monday }] },
      ] },
      [],
      { ...FIXED_TERMS, netMetering: false },
    )
    const reader = t.withIdentity(bob)
    const week = await reader.query(api.energyUsage.week, { ...NOVEMBER, week: '2026-W46' })
    const month = await reader.query(api.energyUsage.month, NOVEMBER)
    const inMonth = month?.days.find((day) => day.day === '2026-11-09')
    expect(inMonth?.consumptionKwh).toBe(13)
    expect(week?.days[0]?.consumptionKwh).toBe(inMonth?.consumptionKwh)
    expect(week?.totals.consumptionKwh).toBe(13)
  })

  test('a week is its seven days, Monday first, as the month has them', async () => {
    const { t } = await seedReadSite()
    const week = await t.withIdentity(bob).query(api.energyUsage.week, {
      ...HOME,
      week: '2026-W45',
      month: '2026-11',
      today: '2026-11-20',
    })
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(week?.days.map((day) => day.day)).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
      '2026-11-08',
    ])
    for (const day of week?.days ?? []) {
      const same = month?.days.find((each) => each.day === day.day)
      expect(day.consumptionKwh).toBeCloseTo(same?.consumptionKwh ?? Number.NaN)
      expect(day.cost).toEqual(same?.cost)
    }
    expect(week?.totals.daysWithData).toBe(7)
    expect(week?.dataSince).toBeNull()
  })

  test('a week across two months nets each day as its month does', async () => {
    const { t } = await seedReadSite()
    // One question per month: a query never reads two months of hours.
    const part = (month: string) =>
      t.withIdentity(bob).query(api.energyUsage.week, {
        ...HOME,
        week: '2026-W44',
        month,
        today: '2026-11-20',
      })
    const october = await part('2026-10')
    const november = await part('2026-11')
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    expect(october?.days.map((day) => day.day)).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
    ])
    expect(november?.days.map((day) => day.day)).toEqual(['2026-11-01'])
    expect(november?.days[0]?.cost).toEqual(
      month?.days.find((day) => day.day === '2026-11-01')?.cost,
    )
    if (!october || !november) throw new Error('expected both parts')
    const week = mergeEnergyPeriods(october, november)
    expect(week.days).toHaveLength(7)
    expect(week.totals.consumptionKwh).toBeCloseTo(
      october.totals.consumptionKwh + november.totals.consumptionKwh,
    )
    expect(week.totals.lastDay).toBe('2026-11-01')
    expect(week.dataSince).toBeNull()
  })

  test('a week still running leaves the days to come empty', async () => {
    const { t } = await seedReadSite()
    const week = await t.withIdentity(bob).query(api.energyUsage.week, {
      ...HOME,
      week: '2026-W45',
      month: '2026-11',
      today: '2026-11-04',
    })
    expect(week?.days).toHaveLength(7)
    expect(week?.days.filter((day) => day.hasData).map((day) => day.day)).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
    ])
  })

  test('an empty period says when the data starts', async () => {
    const { t } = await seedReadSite()
    const september = await t.withIdentity(bob).query(api.energyUsage.month, {
      ...NOVEMBER,
      month: '2026-09',
    })
    expect(september?.totals.daysWithData).toBe(0)
    expect(september?.dataSince).toBe('2026-11-01')
  })

  test('refuses a week that is not one', async () => {
    const { t } = await seedReadSite()
    for (const [week, month] of [
      ['2026-W54', '2026-11'],
      ['2026-49', '2026-12'],
      ['2026-W00', '2026-01'],
      // A week that has no day in the month.
      ['2026-W45', '2026-10'],
    ] as const) {
      await expect(
        t.withIdentity(bob).query(api.energyUsage.week, {
          ...HOME,
          week,
          month,
          today: '2026-11-20',
        }),
      ).rejects.toThrow('energy:notFound')
    }
  })
})

describe('solar from before its first hour (APP-1439)', () => {
  /** A Home Assistant source on the site, with a solar channel and hours. */
  async function addHourly(
    t: Awaited<ReturnType<typeof seedEnergyGroups>>['t'],
    homeId: Id<'groups'>,
    aliceId: Id<'users'>,
    siteId: Id<'energySites'>,
  ) {
    const sourceId = await t.run((ctx) =>
      ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      }),
    )
    const channel = (kind: Doc<'energyChannels'>['kind']) =>
      t.run((ctx) =>
        ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind,
          unit: 'kWh',
        }),
      )
    const hours = (
      channelId: Id<'energyChannels'>,
      starts: readonly number[],
      amount: number,
    ) =>
      t.run(async (ctx) => {
        for (const hourStart of starts) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart,
            amount,
            estimated: false,
          })
        }
      })
    return { channel, hours }
  }

  const noonOf = (day: string) => amsterdamDayHours(day)[12] as number

  /**
   * Typed readings on 1 and 11 November: 10 kWh from the grid and 20 kWh
   * sent back each whole day, a summer's day for a roof without a solar
   * figure yet. With `solarFrom`, a solar channel whose first hour is noon
   * on that day.
   */
  async function seedTypedBeforeSolar(solarFrom: string | null, confirmZero = false) {
    const seeded = await seedEnergyGroups()
    const { t, homeId, aliceId } = seeded
    const siteId = await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const meters = await insertManualMeters(ctx, homeId, siteId, aliceId)
      const read = (day: string, values: [number, number, number]) =>
        Promise.all(
          [meters.importT1, meters.importT2, meters.exportId].map(
            (channelId, index) =>
              insertReading(ctx, homeId, channelId, day, values[index] as number),
          ),
        )
      await read('2026-11-01', [1000, 2000, 500])
      await read('2026-11-11', [1040, 2060, 700])
      if (confirmZero) await read('2026-11-16', [1040, 2060, 700])
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
      return siteId
    })
    if (solarFrom) {
      const { channel, hours } = await addHourly(t, homeId, aliceId, siteId)
      await hours(await channel('solar'), [noonOf(solarFrom)], 3)
    }
    return seeded
  }

  test('a day of typed readings before it shows its grid import, never a negative figure', async () => {
    const { t } = await seedTypedBeforeSolar('2026-11-15', true)
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const tenth = month?.days.find((day) => day.day === '2026-11-10')
    // Import − export would be 10 − 20 = −10.
    expect(tenth).toMatchObject({ solarUnmeasured: true, exportKwh: 20 })
    expect(tenth?.consumptionKwh).toBeCloseTo(10)
    // The unchanged grid readings through the 16th confirm zero import
    // and export on the 15th, so all 3 kWh of solar count as used.
    const fifteenth = month?.days.find((day) => day.day === '2026-11-15')
    expect(fifteenth).toMatchObject({ solarUnmeasured: false, consumptionKwh: 3 })
    // The month adds up those days (100 kWh from the grid), and says so.
    expect(month?.totals.solarUnmeasured).toBe(true)
    expect(month?.totals.consumptionKwh).toBeCloseTo(103)
  })

  test('solar after the last typed grid reading is generation, not known usage', async () => {
    const { t } = await seedTypedBeforeSolar('2026-11-15')
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const fifteenth = month?.days.find((day) => day.day === '2026-11-15')
    expect(fifteenth).toMatchObject({
      solarUnmeasured: false,
      solarKwh: 3,
      usageMeasured: false,
      usageCounted: false,
    })
    expect(month?.totals.consumptionKwh).toBeCloseTo(100)
  })

  test('costs stay as they are, as without solar', async () => {
    const before = await seedTypedBeforeSolar('2026-11-15')
    const without = await seedTypedBeforeSolar(null)
    const read = (seeded: typeof before) =>
      seeded.t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const [a, b] = [await read(before), await read(without)]
    expect(a?.totals.cost).toEqual(b?.totals.cost)
    expect(a?.totals.costWithoutNet).toEqual(b?.totals.costWithoutNet)
    // Without solar, usage was the grid import already, and nothing is marked.
    expect(b?.totals.solarUnmeasured).toBe(false)
    expect(b?.totals.consumptionKwh).toBeCloseTo(100)
  })

  /**
   * Hourly import of 0.5 kWh each hour from 1 to 20 November, 3 kWh sent back
   * at noon, and solar of 4 kWh at noon from `solarFrom` on.
   */
  async function seedHourlyBeforeSolar(solarFrom: string) {
    const seeded = await seedEnergyGroups()
    const { t, homeId, aliceId } = seeded
    const siteId = await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
      return siteId
    })
    const { channel, hours } = await addHourly(t, homeId, aliceId, siteId)
    const days = Array.from({ length: 20 }, (_, index) =>
      addDays('2026-11-01', index),
    )
    await hours(await channel('gridImport'), days.flatMap(amsterdamDayHours), 0.5)
    await hours(await channel('gridExport'), days.map(noonOf), 3)
    await hours(
      await channel('solar'),
      days.filter((day) => day >= solarFrom).map(noonOf),
      4,
    )
    return seeded
  }

  test.each([
    { grid: [10], measured: true, counted: false, kwh: 1 },
    { grid: [10, 14], measured: true, counted: true, kwh: 2 },
    { grid: [10, 25], measured: false, counted: true, kwh: 1 },
  ])('export before solar measurements does not change import across a grid gap ($grid)', async ({ grid, measured, counted, kwh }) => {
    const day = await seedTwoSources(
      '2026-11-10',
      [
        { kind: 'gridImport', hours: grid, amount: 1 },
        { kind: 'gridExport', hours: [12], amount: 3 },
        { kind: 'solar', hours: [26], amount: 4 },
      ],
      { kind: 'enelogic', channels: [] },
    )
    expect(day?.days[0]).toMatchObject({
      solarUnmeasured: true,
      usageMeasured: measured,
      consumptionKwh: kwh,
    })
    expect(day?.hours[12]).toMatchObject({
      usageMeasured: false,
      usageCounted: counted,
      consumptionKwh: 0,
    })
  })

  test('an hourly day before it shows its grid import, and so do its hours', async () => {
    const { t } = await seedHourlyBeforeSolar('2026-11-12')
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.days[0]).toMatchObject({
      solarUnmeasured: true,
      importKwh: 12,
      exportKwh: 3,
      consumptionKwh: 12,
    })
    expect(day?.totals).toMatchObject({ solarUnmeasured: true, consumptionKwh: 12 })
    // Noon sent 3 back: 0.5 − 3 would be −2.5.
    expect(day?.hours[12]?.consumptionKwh).toBe(0.5)
    const hours = day?.hours.reduce((total, hour) => total + hour.consumptionKwh, 0)
    expect(hours).toBeCloseTo(12)
  })

  test('a month in which solar starts halfway marks only the days before it', async () => {
    const { t } = await seedHourlyBeforeSolar('2026-11-10')
    const month = await t.withIdentity(bob).query(api.energyUsage.month, NOVEMBER)
    const of = (day: string) => month?.days.find((each) => each.day === day)
    expect(of('2026-11-09')).toMatchObject({ solarUnmeasured: true, consumptionKwh: 12 })
    // From the first solar hour on: 12 − 3 + 4.
    expect(of('2026-11-10')).toMatchObject({ solarUnmeasured: false, consumptionKwh: 13 })
    expect(of('2026-11-20')).toMatchObject({ solarUnmeasured: false, consumptionKwh: 13 })
    expect(month?.totals.solarUnmeasured).toBe(true)
    expect(month?.totals.consumptionKwh).toBeCloseTo(9 * 12 + 11 * 13)
  })

  test('an hour at night without a solar row, or a gap in solar, is still measured', async () => {
    const { t, homeId } = await seedHourlyBeforeSolar('2026-11-01')
    // No solar row on the 15th at all: a gap inside the measured period.
    await t.run(async (ctx) => {
      const rows = await ctx.db.query('energyIntervals').collect()
      for (const row of rows) {
        const channel = await ctx.db.get(row.channelId)
        if (
          row.groupId === homeId &&
          channel?.kind === 'solar' &&
          row.hourStart === noonOf('2026-11-15')
        ) {
          await ctx.db.delete(row._id)
        }
      }
    })
    const day = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' })
    expect(day?.days[0]).toMatchObject({ solarUnmeasured: false, consumptionKwh: 13 })
    expect(day?.hours[2]).toMatchObject({ solarKwh: null, consumptionKwh: 0.5 })
    expect(day?.hours[12]?.consumptionKwh).toBe(0.5 - 3 + 4)
    const gap = await t
      .withIdentity(bob)
      .query(api.energyUsage.day, { ...HOME, day: '2026-11-15', today: '2026-11-20' })
    expect(gap?.days[0]).toMatchObject({ solarUnmeasured: false, consumptionKwh: 9 })
  })
})

describe('who may read usage', () => {
  test('nothing while the Group has no address', async () => {
    const { t } = await seedEnergyGroups()
    expect(
      await t.withIdentity(alice).query(api.energyUsage.month, NOVEMBER),
    ).toBeNull()
    expect(
      await t
        .withIdentity(alice)
        .query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' }),
    ).toBeNull()
  })

  test('a Member of another Group, or nobody, cannot', async () => {
    const { t } = await seedReadSite()
    await expect(
      t.withIdentity(carol).query(api.energyUsage.month, NOVEMBER),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(carol).query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' }),
    ).rejects.toThrow()
    await expect(t.query(api.energyUsage.month, NOVEMBER)).rejects.toThrow()
    await expect(
      t.query(api.energyUsage.day, { ...HOME, day: '2026-11-10', today: '2026-11-20' }),
    ).rejects.toThrow()
  })

  test('refuses a month or day that is not one', async () => {
    const { t } = await seedReadSite()
    await expect(
      t
        .withIdentity(bob)
        .query(api.energyUsage.month, { ...NOVEMBER, month: '2026-13' }),
    ).rejects.toThrow('energy:notFound')
    await expect(
      t.withIdentity(bob).query(api.energyUsage.day, { ...HOME, day: 'nope', today: '2026-11-20' }),
    ).rejects.toThrow('energy:notFound')
  })
})

describe('the most channels a connection may have', () => {
  /** October 2026, the longest month: 745 hours. */
  const OCTOBER = { ...HOME, month: '2026-10', today: '2026-11-20' }
  const start = amsterdamDayStart('2026-10-01')
  const hours = Array.from({ length: 745 }, (_, index) => start + index * 3_600_000)

  async function seedFullSite() {
    const seeded = await seedEnergyGroups(testConvexWithLimits())
    const { t, homeId, aliceId } = seeded
    const { siteId, sourceId } = await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      await insertManualMeters(ctx, homeId, siteId, aliceId)
      await insertContract(ctx, homeId, siteId, {
        ...DYNAMIC_TERMS,
        netMetering: true,
      })
      return { siteId, sourceId }
    })
    const channel = (
      hourStarts: readonly number[],
      fields: { kind: Doc<'energyChannels'>['kind']; retiredAt?: number },
    ) =>
      t.run(async (ctx) => {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          unit: 'kWh',
          ...fields,
        })
        for (const hourStart of hourStarts) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart,
            amount: 1,
            estimated: false,
          })
        }
      })
    for (let index = 0; index < MAX_CHANNELS; index += 1) {
      // Half of them retired since, and the month still counts them.
      await channel(hours, {
        kind: 'gridImport',
        ...(index % 2 ? { retiredAt: amsterdamDayStart('2026-11-10') } : {}),
      })
    }
    // Retired ones without hours in October, as many again.
    await t.run(async (ctx) => {
      for (let index = 0; index < MAX_CHANNELS; index += 1) {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind: 'solar',
          unit: 'kWh',
          retiredAt: amsterdamDayStart('2026-11-10'),
        })
        // Read for its first and last hour only.
        for (const hourStart of [start - 3_600_000, start - 7_200_000]) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart,
            amount: 1,
            estimated: false,
          })
        }
      }
    })
    // Market prices for every quarter, the account's too, and gas.
    const feedId = await t.run((ctx) =>
      ctx.db.insert('energyPriceFeeds', {
        groupId: homeId,
        siteId,
        provider: 'tibber',
        scope: 'account',
        includesTaxes: true,
        status: 'ok',
      }),
    )
    await t.run(async (ctx) => {
      for (const at of hours) {
        await ctx.db.insert('energyPrices', {
          provider: 'energyzero',
          carrier: 'gas',
          start: at,
          minutes: 60,
          eurPerUnit: 1,
        })
        for (const quarter of [0, 1, 2, 3]) {
          const price = {
            carrier: 'electricity' as const,
            start: at + quarter * 900_000,
            minutes: 15,
            eurPerUnit: 0.1,
          }
          await ctx.db.insert('energyPrices', { provider: 'energyzero', ...price })
          await ctx.db.insert('energyPrices', { provider: 'tibber', feedId, ...price })
        }
      }
    })
    return { ...seeded, channel }
  }

  // Each check reads the full site once, in a test of its own: here every
  // index range scans the whole table, so one read takes seconds, and several
  // in one test came close to its limit on CI (APP-1776). Seeding is cheap.
  test('a month stays within Convex limits', async () => {
    const { t } = await seedFullSite()
    const month = await t.withIdentity(bob).query(api.energyUsage.month, OCTOBER)
    expect(month?.totals.importKwh).toBe(MAX_CHANNELS * 745)
    expect(month?.totals.costStatus).toBe('ok')
  }, 60_000)

  test('a day of that month stays within Convex limits', async () => {
    const { t } = await seedFullSite()
    const day = await t.withIdentity(bob).query(api.energyUsage.day, {
      ...HOME,
      day: '2026-10-25',
      today: '2026-11-20',
    })
    expect(day?.hours).toHaveLength(25)
    expect(day?.days).toEqual([
      expect.objectContaining({
        day: '2026-10-25',
        importKwh: MAX_CHANNELS * 25,
        costStatus: 'ok',
        cost: expect.anything(),
      }),
    ])
  }, 60_000)

  test('four channels more are over the limits, so the limits are on', async () => {
    const { t, channel } = await seedFullSite()
    for (let more = 0; more < 4; more += 1) {
      await channel(hours, { kind: 'solar' })
    }
    await expect(
      t.withIdentity(bob).query(api.energyUsage.month, OCTOBER),
    ).rejects.toThrow(/documents/i)
  }, 60_000)

  test('a channel is not read for a range it retired before', async () => {
    const { t, channel } = await seedHourlyOnly()
    await channel(start)
    const importKwh = async () =>
      (await t.withIdentity(bob).query(api.energyUsage.month, OCTOBER))?.totals
        .importKwh
    // It cannot have this hour; were it read, it would count.
    expect(await importKwh()).toBe(0)
    await channel(start + 1)
    expect(await importKwh()).toBe(1)
  })

  async function seedHourlyOnly() {
    const { t, homeId, aliceId } = await seedEnergyGroups()
    const ids = await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      return { siteId, sourceId }
    })
    const channel = (retiredAt: number) =>
      t.run(async (ctx) => {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          ...ids,
          kind: 'gridImport',
          unit: 'kWh',
          retiredAt,
        })
        await ctx.db.insert('energyIntervals', {
          groupId: homeId,
          channelId,
          hourStart: start,
          amount: 1,
          estimated: false,
        })
      })
    return { t, channel }
  }
})

describe('a month priced by a feed that leaves days open', () => {
  /** October 2026: 745 hours, and an own feed (ENTSO-E) with four days open. */
  const OCTOBER = { ...HOME, month: '2026-10', today: '2026-11-20' }
  const OPEN = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']
  const start = amsterdamDayStart('2026-10-01')
  const hours = Array.from({ length: 745 }, (_, index) => start + index * 3_600_000)
  const isOpen = (at: number) =>
    OPEN.some(
      (day) =>
        at >= amsterdamDayStart(day) && at < amsterdamDayStart(addDays(day, 1)),
    )
  // More hourly channels than a connection may have (`MAX_CHANNELS`), so the
  // month is within the limits only while EnergyZero is read for the open days.
  const CHANNELS = 35

  test('EnergyZero is read for those days only, so the month stays within the limits', async () => {
    const seeded = await seedEnergyGroups(testConvexWithLimits())
    const { t, homeId, aliceId } = seeded
    const { siteId, sourceId } = await t.run(async (ctx) => {
      const siteId = await insertSite(ctx, homeId, aliceId)
      const sourceId = await ctx.db.insert('energySources', {
        groupId: homeId,
        siteId,
        kind: 'homeAssistant',
        label: 'Home Assistant',
        status: 'ok',
        connectedByUserId: aliceId,
      })
      await insertContract(ctx, homeId, siteId, DYNAMIC_TERMS)
      await ctx.db.insert('energyPriceFeeds', {
        groupId: homeId,
        siteId,
        provider: 'entsoe',
        scope: 'market',
        secret: 'key',
        includesTaxes: false,
        status: 'ok',
      })
      return { siteId, sourceId }
    })
    // One channel that is priced, and solar ones that only take up reads. A
    // function may write 16,000 documents, so one run for each.
    for (let index = 0; index < CHANNELS; index += 1) {
      await t.run(async (ctx) => {
        const channelId = await ctx.db.insert('energyChannels', {
          groupId: homeId,
          siteId,
          sourceId,
          kind: index === 0 ? 'gridImport' : 'solar',
          unit: 'kWh',
        })
        for (const hourStart of hours) {
          await ctx.db.insert('energyIntervals', {
            groupId: homeId,
            channelId,
            hourStart,
            amount: 1,
            estimated: false,
          })
        }
      })
    }
    await t.run(async (ctx) => {
      for (const at of hours) {
        await ctx.db.insert('energyPrices', {
          provider: 'energyzero',
          carrier: 'gas',
          start: at,
          minutes: 60,
          eurPerUnit: 1,
        })
        for (const quarter of [0, 1, 2, 3]) {
          const slot = {
            carrier: 'electricity' as const,
            start: at + quarter * 900_000,
            minutes: 15,
          }
          // EnergyZero has every quarter; ENTSO-E all but the open days.
          await ctx.db.insert('energyPrices', {
            provider: 'energyzero',
            eurPerUnit: 0.1,
            ...slot,
          })
          if (!isOpen(at)) {
            await ctx.db.insert('energyPrices', {
              provider: 'entsoe',
              eurPerUnit: 0.2,
              ...slot,
            })
          }
        }
      }
    })

    const month = await t.withIdentity(bob).query(api.energyUsage.month, OCTOBER)
    expect(month?.totals.costStatus).toBe('ok')
    const cost = (day: string) =>
      month?.days.find((each) => each.day === day)?.cost?.importCents
    // 24 kWh × (price + 0.02 + 0.10) × 1.21. A day ENTSO-E has is its price
    // alone, never mixed with EnergyZero's 0.10 (an average of 0.15 is 782).
    expect(cost('2026-10-06')).toBe(929)
    expect(cost('2026-10-27')).toBe(929)
    // A day it left open is EnergyZero's: 24 × 0.22 × 1.21.
    for (const day of OPEN) expect(cost(day)).toBe(639)
  }, 120_000)
})
