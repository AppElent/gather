/**
 * The deploy's migration series (`convex/migrations.ts`): each migration over
 * a row before and after, and a second run that changes nothing. Migrations
 * that belong to one feature are tested beside it (`backfillDoneAt` in
 * groceryRecent and groceryPrune, `backfillExportCreditCharge`,
 * `migrateSplitScenarios`).
 */
import migrations from '@convex-dev/migrations/test'
import type {
  DataModelFromSchemaDefinition,
  GenericMutationCtx,
} from 'convex/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { runMigration, testConvex } from '../test/convexHarness'
import { insertSite, seedEnergyGroups } from '../test/energyUsageFixture'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'

// convex-test has this at runtime but leaves it out of its types.
interface ComponentRunner {
  runInComponent: (
    name: string,
    run: (
      ctx: GenericMutationCtx<
        DataModelFromSchemaDefinition<typeof migrations.schema>
      >,
    ) => Promise<unknown>,
  ) => Promise<unknown>
}


describe('the series', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test('runAll runs every migration to success', async () => {
    const t = testConvex()
    migrations.register(t)
    await t.mutation(internal.migrations.runAll, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const status = await t.query(internal.migrations.status, {})
    // Status lists the newest first; the order they ran is the series'.
    expect(status.map((row) => [row.name, row.state]).reverse()).toEqual(
      [
        'backfillExportCreditCharge',
        'backfillChannelAssetIds',
        'migrateSplitScenarios',
        'backfillDoneAt',
      ].map((name) => [`migrations:${name}`, 'success']),
    )
  })
})

describe('backfillChannelAssetIds', () => {
  /**
   * Three sites of one Group:
   * - `single`: one solar and one battery asset; an unset solar, an unset
   *   retired solar, an unset battery charge and a grid channel.
   * - `double`: two solar assets; one unset solar and one already tied to
   *   the second.
   * - `bare`: no assets; one unset solar.
   */
  async function withChannels() {
    const seeded = await seedEnergyGroups()
    const ids = await seeded.t.run(async (ctx) => {
      const groupId = seeded.homeId
      const site = async (name: string) => {
        const siteId = await insertSite(ctx, groupId, seeded.aliceId, name)
        const sourceId = await ctx.db.insert('energySources', {
          groupId,
          siteId,
          kind: 'homeAssistant',
          label: 'Home Assistant',
          status: 'ok',
          connectedByUserId: seeded.aliceId,
        })
        return { siteId, sourceId }
      }
      const asset = async (
        siteId: Id<'energySites'>,
        kind: 'solar' | 'battery',
        name: string,
      ) => await ctx.db.insert('energyAssets', { groupId, siteId, kind, name })
      const channel = async (
        { siteId, sourceId }: { siteId: Id<'energySites'>; sourceId: Id<'energySources'> },
        kind: Doc<'energyChannels'>['kind'],
        extra: { assetId?: Id<'energyAssets'>; retiredAt?: number } = {},
      ) =>
        await ctx.db.insert('energyChannels', {
          groupId,
          siteId,
          sourceId,
          kind,
          unit: 'kWh',
          ...extra,
        })

      const single = await site('single')
      const roof = await asset(single.siteId, 'solar', 'Roof')
      const battery = await asset(single.siteId, 'battery', 'Battery')
      const solar = await channel(single, 'solar')
      const retired = await channel(single, 'solar', { retiredAt: 1 })
      const charge = await channel(single, 'batteryCharge')
      const grid = await channel(single, 'gridImport')

      const double = await site('double')
      await asset(double.siteId, 'solar', 'East')
      const west = await asset(double.siteId, 'solar', 'West')
      const unclear = await channel(double, 'solar')
      const picked = await channel(double, 'solar', { assetId: west })

      const bare = await site('bare')
      const lonely = await channel(bare, 'solar')

      return { roof, battery, west, solar, retired, charge, grid, unclear, picked, lonely }
    })
    const assetOf = async (channelId: Id<'energyChannels'>) =>
      (await seeded.t.run(async (ctx) => await ctx.db.get(channelId)))?.assetId
    return { t: seeded.t, ids, assetOf }
  }

  const counts = async (t: ReturnType<typeof testConvex>) =>
    (await t.query(internal.migrations.report, {}))
      .filter((row) => row.migration === 'migrations:backfillChannelAssetIds')
      .map((row) => [row.count, row.value])

  test('ties each channel to the one asset of its kind, leaves the rest alone, and nothing the second time', async () => {
    const { t, ids, assetOf } = await withChannels()
    for (const channel of [ids.solar, ids.retired, ids.charge, ids.unclear])
      expect(await assetOf(channel)).toBeUndefined()

    // Three channels a batch, so the run resumes from its cursor.
    expect(
      await runMigration(t, internal.migrations.backfillChannelAssetIds, 3),
    ).toBe(7)
    expect(await assetOf(ids.solar)).toBe(ids.roof)
    expect(await assetOf(ids.retired)).toBe(ids.roof)
    expect(await assetOf(ids.charge)).toBe(ids.battery)
    expect(await assetOf(ids.grid)).toBeUndefined()
    expect(await assetOf(ids.unclear)).toBeUndefined()
    expect(await assetOf(ids.picked)).toBe(ids.west)
    expect(await assetOf(ids.lonely)).toBeUndefined()
    // The report counts the ones left for a Member to pick, and the assetless.
    expect(await counts(t)).toEqual([
      ['ambiguous', 1],
      ['noAsset', 1],
    ])

    const channels = () =>
      t.run((ctx) => ctx.db.query('energyChannels').collect())
    const once = await channels()
    await runMigration(t, internal.migrations.backfillChannelAssetIds)
    expect(await channels()).toEqual(once)
  })
})

// The deploy step watches only the series. Dev and production still hold the
// rows of migrations that have left it, which must not show.
test('status leaves out a finished migration that is not in the series', async () => {
  const t = testConvex()
  migrations.register(t)
  await (t as unknown as ComponentRunner).runInComponent('migrations', (ctx) =>
    ctx.db.insert('migrations', {
      name: 'migrations:retired',
      cursor: null,
      isDone: true,
      processed: 1,
      latestStart: 1,
      latestEnd: 2,
    }),
  )
  const names = (await t.query(internal.migrations.status, {})).map(
    (row) => row.name,
  )
  expect(names).toHaveLength(4)
  expect(names).not.toContain('migrations:retired')
})
