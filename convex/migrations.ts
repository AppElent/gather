/**
 * One-shot data migrations, run by every deploy of dev and production through
 * the `runAll` series (`scripts/run-migrations.sh`). Each one says here what
 * retires it; `docs/migrations/README.md` records the runs.
 *
 * Each `migrateOne` changes nothing on a row already done, so a second run, or
 * a hand run before this series existed, finds nothing to do. Errors name ids,
 * never user content.
 */
import {
  type MigrationFunctionReference,
  Migrations,
} from '@convex-dev/migrations'
import { energyExportTerms } from '@gather/core/energy'
import { components, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { internalQuery } from './_generated/server'
import { savedSplitPot, savedSplitSettles } from './lib/savedSplitPot'
import schema from './schema'

const migrations = new Migrations(components.migrations, { schema })

/**
 * Splits each energy contract's signed export fee into export credit and
 * export charge (APP-634): above 0 the credit, below 0 the charge as a positive
 * number, 0 both. Credit minus charge is the old fee. A contract with either
 * field already is left alone. Retire with the `exportFeeEurPerKwh` narrow
 * step.
 */
export const backfillExportCreditCharge = migrations.define({
  table: 'energyContracts',
  migrateOne: (_ctx, contract) => {
    if (
      contract.exportCreditEurPerKwh !== undefined ||
      contract.exportChargeEurPerKwh !== undefined
    )
      return
    const split = energyExportTerms(contract)
    return {
      exportCreditEurPerKwh: split.creditEurPerKwh,
      exportChargeEurPerKwh: split.chargeEurPerKwh,
    }
  },
})

/**
 * Turns each saved split without a pot into a closed pot (APP-328, ADR-0048):
 * payments as expenses, the frozen owed as their parts, the frozen transfers
 * as settlements. The scenario keeps its row and gets `potId`. `report` counts
 * the converted ones whose figures never added up. Retire with the
 * `splitScenarios` table.
 */
export const migrateSplitScenarios = migrations.define({
  table: 'splitScenarios',
  // Each one writes a pot, its expenses, parts and settlements.
  batchSize: 10,
  migrateOne: async (ctx, scenario) => {
    if (scenario.potId === undefined) await savedSplitPot(ctx, scenario)
  },
})

// The migrations each deploy runs, in order: what fills or converts first,
// then what deletes or clears, so a failure stops before data goes.
const series: MigrationFunctionReference[] = [
  internal.migrations.backfillExportCreditCharge,
  internal.migrations.migrateSplitScenarios,
]
export const runAll = migrations.runner(series)
export const status = internalQuery({
  args: {},
  handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
})

/**
 * The counts the deploy step publishes under the series, which a batch cannot
 * write to the run summary itself. Counts and ids only. Read after the series
 * completes, so it describes the data as the migrations left it. Reads the
 * whole of `splitScenarios` and `recipeShares`, which is fine at Gather's
 * size; the deploy step only warns when it fails.
 */
export const report = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows: { migration: string; count: string; value: number }[] = []
    const add = (migration: string, count: string, value: number) =>
      rows.push({ migration: `migrations:${migration}`, count, value })

    let unbalanced = 0
    for (const scenario of await ctx.db.query('splitScenarios').collect())
      if (!savedSplitSettles(scenario)) unbalanced++
    add('migrateSplitScenarios', 'unbalanced', unbalanced)

    // APP-976, read-only: `recipeShares` rows no recipe backs, either because
    // the recipe is gone or because its `sharedGroupIds` no longer names the
    // row's Group. Reads every row and its recipe once. Remove once the
    // production count is recorded on APP-976.
    const recipes = new Map<string, Doc<'recipes'> | null>()
    let missingRecipe = 0
    let unshared = 0
    for (const share of await ctx.db.query('recipeShares').collect()) {
      let recipe = recipes.get(share.recipeId)
      if (recipe === undefined) {
        recipe = await ctx.db.get(share.recipeId)
        recipes.set(share.recipeId, recipe)
      }
      if (recipe === null) missingRecipe++
      else if (!recipe.sharedGroupIds.includes(share.groupId)) unshared++
    }
    rows.push(
      {
        migration: 'recipeShares',
        count: 'orphaned: recipe gone',
        value: missingRecipe,
      },
      {
        migration: 'recipeShares',
        count: 'orphaned: Group not shared',
        value: unshared,
      },
    )

    return rows
  },
})
