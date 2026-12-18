import migrations from '@convex-dev/migrations/test'
import type {
  DataModelFromSchemaDefinition,
  GenericMutationCtx,
} from 'convex/server'
import { expect, test } from 'vitest'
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

// The deploy step starts nothing only when this answers []. Dev and production
// still hold the rows of migrations that have left the series.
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
  expect(await t.query(internal.migrations.status, {})).toEqual([])
})
