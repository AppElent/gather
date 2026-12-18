/**
 * The deploy's migration series (`convex/migrations.ts`): each migration over
 * a row before and after, and a second run that changes nothing. Migrations
 * that belong to one feature are tested beside it (`backfillDoneAt` in
 * groceryRecent and groceryPrune, `backfillEventReminders`,
 * `backfillExportCreditCharge`, `backfillGroceryListKind`,
 * `migrateSplitScenarios`).
 */
import migrations from '@convex-dev/migrations/test'
import type {
  DataModelFromSchemaDefinition,
  GenericMutationCtx,
} from 'convex/server'
import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import { convexTest } from 'convex-test'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice as asAlice,
  bob as asBob,
  modules,
  runMigration,
  testConvex,
} from '../test/convexHarness'
import { insertSite, seedEnergyGroups } from '../test/energyUsageFixture'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import schema from './schema'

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
        'removePersonalGroupSemantics',
        'backfillGroceryListKind',
        'repairAdminlessGroups',
        'backfillExportCreditCharge',
        'backfillChannelAssetIds',
        'migrateSplitScenarios',
        'backfillEventReminders',
        'backfillDoneAt',
        'declineByOmission',
        'retireNutritionTargets',
        'retireComboItems',
        'retireCombos',
        'retireConsumptionEntries',
        'retireFoods',
        'deleteFinanceSettings',
      ].map((name) => [`migrations:${name}`, 'success']),
    )
  })
})

describe('removePersonalGroupSemantics', () => {
  test('drops isPersonal and keeps every other field, once', async () => {
    const t = testConvex()
    const { personal, plain } = await t.run(async (ctx) => ({
      personal: await ctx.db.insert('groups', {
        name: 'Alice things',
        inviteCode: 'me-alice-code',
        slug: 'me-alice',
        isPersonal: true,
        icon: 'home',
        timeZone: 'Europe/Amsterdam',
        kitLeadDays: 3,
      }),
      plain: await ctx.db.insert('groups', {
        name: 'Household',
        inviteCode: 'household-code',
        slug: 'household',
        isPersonal: false,
      }),
    }))
    const groups = () => t.run((ctx) => ctx.db.query('groups').collect())
    const before = await groups()

    await runMigration(t, internal.migrations.removePersonalGroupSemantics)
    const once = await groups()
    expect(once).toEqual(
      before.map(({ isPersonal: _, ...rest }) => rest),
    )
    expect(once.find((g) => g._id === personal)).toMatchObject({
      timeZone: 'Europe/Amsterdam',
      kitLeadDays: 3,
      icon: 'home',
    })
    expect(once.find((g) => g._id === plain)).not.toHaveProperty('isPersonal')

    await runMigration(t, internal.migrations.removePersonalGroupSemantics)
    expect(await groups()).toEqual(once)
  })
})

describe('declineByOmission', () => {
  test('turns acceptances into the refusals of the catalogue as it stood, once', async () => {
    const t = testConvex()
    const ids = await t.run(async (ctx) => {
      const groupId = await ctx.db.insert('groups', {
        name: 'Household',
        inviteCode: 'household-code',
        slug: 'household',
      })
      const baby = (name: string, extra: Partial<Doc<'babies'>>) =>
        ctx.db.insert('babies', {
          groupId,
          name,
          birthDate: '2026-01-05',
          order: 0,
          ...extra,
        })
      return {
        chose: await baby('Noor', { trackedTypes: ['feeding', 'sleep'] }),
        // Already converted: its refusals stand, the old field is not read.
        converted: await baby('Sem', {
          untrackedTypes: ['growth'],
          trackedTypes: ['feeding'],
        }),
        // Never chose, so nothing was refused.
        never: await baby('Lot', {}),
      }
    })
    const babies = () => t.run((ctx) => ctx.db.query('babies').collect())
    const before = await babies()

    await runMigration(t, internal.migrations.declineByOmission)
    const once = await babies()
    const byId = (id: Id<'babies'>) => once.find((b) => b._id === id)
    expect(byId(ids.chose)?.untrackedTypes).toEqual([
      'temperature',
      'diaper',
      'growth',
      'medication',
      'vaccination',
      'note',
    ])
    expect(byId(ids.chose)).not.toHaveProperty('trackedTypes')
    expect(byId(ids.converted)).toEqual(
      before.find((b) => b._id === ids.converted),
    )
    expect(byId(ids.never)).toEqual(before.find((b) => b._id === ids.never))

    await runMigration(t, internal.migrations.declineByOmission)
    expect(await babies()).toEqual(once)
  })
})

/**
 * What the retired Nutrition Module left behind (docs/migrations/0008). The
 * tables are gone from the schema, so the backend is built on the shape the
 * rows still have on disk, the way a deployment that had the Module holds them.
 */
const retiredNutritionSchema = defineSchema({
  ...schema.tables,
  foods: defineTable({
    name: v.string(),
    imageId: v.optional(v.id('_storage')),
  }),
  consumptionEntries: defineTable({ userId: v.id('users'), date: v.string() }),
  combos: defineTable({ userId: v.id('users'), name: v.string() }),
  comboItems: defineTable({ comboId: v.id('combos'), label: v.string() }),
})


/** The five migrations of 0008, in the series' order. */
async function retireNutrition(t: ReturnType<typeof convexTest>) {
  const harness = t as unknown as ReturnType<typeof testConvex>
  for (const migration of [
    internal.migrations.retireNutritionTargets,
    internal.migrations.retireComboItems,
    internal.migrations.retireCombos,
    internal.migrations.retireConsumptionEntries,
    internal.migrations.retireFoods,
  ])
    await runMigration(harness, migration)
}

describe('retireNutrition (0008)', () => {
  async function withNutrition() {
    const t = convexTest(retiredNutritionSchema, modules)
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', {
        clerkId: asAlice.subject,
        name: 'Alice',
        email: asAlice.email,
        nutritionTargets: { calories: 2000 },
      })
      const otherId = await ctx.db.insert('users', {
        clerkId: asBob.subject,
        name: 'Bob',
        email: asBob.email,
      })
      const imageId = await ctx.storage.store(new Blob(['jpeg']))
      await ctx.db.insert('foods', { name: 'Granola', imageId })
      await ctx.db.insert('foods', { name: 'Flour' })
      await ctx.db.insert('consumptionEntries', { userId, date: '2026-11-09' })
      const comboId = await ctx.db.insert('combos', { userId, name: 'Lunch' })
      await ctx.db.insert('comboItems', { comboId, label: 'Bread' })
      await ctx.db.insert('comboItems', { comboId, label: 'Cheese' })
      return { userId, otherId, imageId }
    })
    const left = async () =>
      await t.run(async (ctx) => ({
        foods: (await ctx.db.query('foods').collect()).length,
        consumptionEntries: (await ctx.db.query('consumptionEntries').collect())
          .length,
        combos: (await ctx.db.query('combos').collect()).length,
        comboItems: (await ctx.db.query('comboItems').collect()).length,
        image: (await ctx.storage.getUrl(ids.imageId)) !== null,
        targets: (await ctx.db.get(ids.userId))?.nutritionTargets,
      }))
    return { t, ids, left }
  }

  test('keeps a picture a surviving recipe was handed too', async () => {
    const { t, ids } = await withNutrition()
    await t.run(async (ctx) => {
      const groupId = await ctx.db.insert('groups', {
        name: 'Household',
        inviteCode: 'household-code',
        slug: 'household',
      })
      await ctx.db.insert('recipes', {
        groupId,
        sharedGroupIds: [],
        createdByUserId: ids.userId,
        title: 'Granola bars',
        imageId: ids.imageId,
        ingredients: ['granola'],
        steps: ['bake'],
        tags: [],
      })
    })

    await retireNutrition(t)

    const kept = await t.run(
      async (ctx) => (await ctx.storage.getUrl(ids.imageId)) !== null,
    )
    expect(kept).toBe(true)
  })

  test('deletes every row, the pictures and the targets, and nothing else the second time', async () => {
    const { t, ids, left } = await withNutrition()
    expect(await left()).toEqual({
      comboItems: 2,
      combos: 1,
      consumptionEntries: 1,
      foods: 2,
      image: true,
      targets: { calories: 2000 },
    })
    await retireNutrition(t)

    expect(await left()).toEqual({
      foods: 0,
      consumptionEntries: 0,
      combos: 0,
      comboItems: 0,
      image: false,
      targets: undefined,
    })
    const people = () =>
      t.run(async (ctx) => [
        await ctx.db.get(ids.userId),
        await ctx.db.get(ids.otherId),
      ])
    const once = await people()
    expect(once.map((person) => person?.name)).toEqual(['Alice', 'Bob'])
    await retireNutrition(t)
    expect(await people()).toEqual(once)
  })

  test('a deployment that never had the tables reads them as empty', async () => {
    const t = testConvex()
    await retireNutrition(t as unknown as ReturnType<typeof convexTest>)
    expect(await t.run((ctx) => ctx.db.query('users').collect())).toEqual([])
  })
})

describe('deleteFinanceSettings', () => {
  test('deletes every row, and nothing else the second time', async () => {
    const t = testConvex()
    await t.run(async (ctx) => {
      const groupId = await ctx.db.insert('groups', {
        name: 'Household',
        inviteCode: 'INVITE',
        slug: 'household',
      })
      for (const homeCurrency of ['EUR', 'USD'])
        await ctx.db.insert('financeSettings', {
          groupId,
          homeCurrency,
          rates: [{ currency: 'USD', rate: 0.9, asOf: 0 }],
        })
    })
    const rows = () => t.run((ctx) => ctx.db.query('financeSettings').collect())
    expect(await rows()).toHaveLength(2)
    // One row a batch, so it resumes after deleting what it read.
    await runMigration(t, internal.migrations.deleteFinanceSettings, 1)
    expect(await rows()).toEqual([])
    await runMigration(t, internal.migrations.deleteFinanceSettings)
    expect(await rows()).toEqual([])
    expect(
      await t.run((ctx) => ctx.db.query('groups').collect()),
    ).toHaveLength(1)
  })
})

describe('repairAdminlessGroups', () => {
  /**
   * One Group per case, memberships inserted oldest first:
   * - `stranded`: its admin's user record is gone, two live Members stay.
   * - `leaving`: its admin is gone and its oldest Member is being deleted.
   * - `kept`: a live admin and a Member, nothing to do.
   * - `empty`: only a gone admin and a Member being deleted, nobody to promote.
   */
  async function withGroups() {
    const t = testConvex()
    const ids = await t.run(async (ctx) => {
      const user = async (name: string, deletedAt?: number) =>
        await ctx.db.insert('users', {
          clerkId: `clerk_${name}`,
          name,
          email: `${name}@example.com`,
          ...(deletedAt ? { deletedAt } : {}),
        })
      const group = async (slug: string) =>
        await ctx.db.insert('groups', {
          name: slug,
          inviteCode: `${slug}-code`,
          slug,
        })
      const join = async (
        groupId: Id<'groups'>,
        userId: Id<'users'>,
        role: 'admin' | 'member',
      ) => await ctx.db.insert('memberships', { groupId, userId, role })

      const gone = await user('gone')
      await ctx.db.delete(gone)
      const dana = await user('dana')
      const erin = await user('erin')
      const frank = await user('frank', 1)
      const gina = await user('gina')

      const stranded = await group('stranded')
      await join(stranded, gone, 'admin')
      const danaInStranded = await join(stranded, dana, 'member')
      const erinInStranded = await join(stranded, erin, 'member')

      const leaving = await group('leaving')
      await join(leaving, gone, 'admin')
      await join(leaving, frank, 'member')
      const ginaInLeaving = await join(leaving, gina, 'member')

      const kept = await group('kept')
      await join(kept, dana, 'admin')
      const erinInKept = await join(kept, erin, 'member')

      const empty = await group('empty')
      await join(empty, gone, 'admin')
      const frankInEmpty = await join(empty, frank, 'member')

      return {
        stranded,
        leaving,
        danaInStranded,
        erinInStranded,
        ginaInLeaving,
        erinInKept,
        frankInEmpty,
      }
    })
    const role = async (membershipId: Id<'memberships'>) =>
      (await t.run(async (ctx) => await ctx.db.get(membershipId)))?.role
    return { t, ids, role }
  }

  test('promotes the longest-standing live Member only, and nothing the second time', async () => {
    const { t, ids, role } = await withGroups()
    expect(await role(ids.danaInStranded)).toBe('member')
    expect(await role(ids.ginaInLeaving)).toBe('member')

    // One Group a batch, so the run resumes from its cursor.
    await runMigration(t, internal.migrations.repairAdminlessGroups, 1)

    expect(await role(ids.danaInStranded)).toBe('admin')
    expect(await role(ids.erinInStranded)).toBe('member')
    expect(await role(ids.ginaInLeaving)).toBe('admin')
    expect(await role(ids.erinInKept)).toBe('member')
    expect(await role(ids.frankInEmpty)).toBe('member')

    const memberships = () =>
      t.run((ctx) => ctx.db.query('memberships').collect())
    const once = await memberships()
    await runMigration(t, internal.migrations.repairAdminlessGroups)
    expect(await memberships()).toEqual(once)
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
  expect(names).toHaveLength(15)
  expect(names).not.toContain('migrations:retired')
})
