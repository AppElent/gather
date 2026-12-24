/**
 * The deploy's migration series (`convex/migrations.ts`): each migration over
 * a row before and after, and a second run that changes nothing. Migrations
 * that belong to one feature are tested beside it
 * (`backfillExportCreditCharge`, `migrateSplitScenarios`).
 */
import migrations from '@convex-dev/migrations/test'
import type {
  DataModelFromSchemaDefinition,
  GenericMutationCtx,
} from 'convex/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { seedGroup, testConvex } from '../test/convexHarness'
import { internal } from './_generated/api'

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
        'migrateSplitScenarios',
      ].map((name) => [`migrations:${name}`, 'success']),
    )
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
  expect(names).toHaveLength(2)
  expect(names).not.toContain('migrations:retired')
})

// APP-976: the report counts both kinds of orphaned `recipeShares` row, and
// leaves a row its recipe still shares alone.
test('report counts orphaned recipe share rows', async () => {
  const t = testConvex()
  await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      clerkId: 'clerk_alice',
      name: 'Alice',
      email: 'a@example.com',
    })
    const home = await seedGroup(ctx, { name: 'Home', slug: 'home' })
    const shared = await seedGroup(ctx, { name: 'Club', slug: 'club' })
    const unshared = await seedGroup(ctx, { name: 'Old', slug: 'old' })
    const recipe = (title: string) =>
      ctx.db.insert('recipes', {
        groupId: home,
        sharedGroupIds: [shared],
        createdByUserId: userId,
        title,
        ingredients: [],
        steps: [],
        tags: [],
      })
    const kept = await recipe('Kept')
    const gone = await recipe('Gone')
    await ctx.db.insert('recipeShares', { recipeId: kept, groupId: shared })
    await ctx.db.insert('recipeShares', { recipeId: kept, groupId: unshared })
    await ctx.db.insert('recipeShares', { recipeId: gone, groupId: shared })
    await ctx.db.insert('recipeShares', { recipeId: gone, groupId: unshared })
    await ctx.db.delete(gone)
  })
  const counts = (await t.query(internal.migrations.report, {})).filter(
    (row) => row.migration === 'recipeShares',
  )
  expect(counts.map((row) => [row.count, row.value])).toEqual([
    ['orphaned: recipe gone', 2],
    ['orphaned: Group not shared', 1],
  ])
})
