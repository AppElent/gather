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
import { testConvex } from '../test/convexHarness'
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
