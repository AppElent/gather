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
import { ENERGY_ASSET_KIND_OF, energyExportTerms } from '@gather/core/energy'
import { components, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { internalQuery, type QueryCtx } from './_generated/server'
import { wouldPruneCheckedGroceries } from './groceryPrune'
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
 * Ties each solar or battery channel without `assetId` to the one asset of its
 * kind on its site (APP-1010), as `linkChannelsToAssets` chooses. With two or
 * more it stays unset (a Member picks under Sources, APP-1011); `report`
 * counts those and the channels with none. Retire once dev and production show
 * it `success`.
 */
export const backfillChannelAssetIds = migrations.define({
  table: 'energyChannels',
  migrateOne: async (ctx, channel) => {
    if (channel.assetId !== undefined) return
    const ofKind = await assetsOfKind(ctx, channel)
    if (ofKind?.length === 1) return { assetId: ofKind[0]._id }
  },
})

/** The channel's site's assets of its kind; undefined for grid and gas. */
async function assetsOfKind(
  ctx: QueryCtx,
  channel: Doc<'energyChannels'>,
) {
  const kind = ENERGY_ASSET_KIND_OF[channel.kind]
  if (!kind) return undefined
  const assets = await ctx.db
    .query('energyAssets')
    .withIndex('by_site', (q) => q.eq('siteId', channel.siteId))
    .collect()
  return assets.filter((asset) => asset.kind === kind)
}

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

/**
 * Stamps `doneAt` on every task checked before it existed (APP-445), with
 * when it was added. Every such item was added before any stamp was written,
 * so the readers' order is unchanged. The daily prune then keeps one window of
 * checked items per grocery list instead of two; `report` counts per list what
 * its next run removes. Retire with the contract PR that drops the no-stamp
 * reads.
 */
export const backfillDoneAt = migrations.define({
  table: 'tasks',
  migrateOne: (_ctx, task) =>
    task.done && task.doneAt === undefined
      ? { doneAt: task._creationTime }
      : undefined,
})

// The migrations each deploy runs, in order: what fills or converts first,
// then what deletes or clears, so a failure stops before data goes.
const series: MigrationFunctionReference[] = [
  internal.migrations.backfillExportCreditCharge,
  internal.migrations.backfillChannelAssetIds,
  internal.migrations.migrateSplitScenarios,
  internal.migrations.backfillDoneAt,
]
export const runAll = migrations.runner(series)
export const status = internalQuery({
  args: {},
  handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
})

/**
 * The counts the deploy step publishes under the series, which a batch cannot
 * write to the run summary itself. Counts and ids only. Read after the series
 * completes, so it describes the data as the migrations left it; the deploy
 * reads it before the next daily prune. Reads the whole of a few tables, which
 * is fine at Gather's size; the deploy step only warns when it fails.
 */
export const report = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows: { migration: string; count: string; value: number }[] = []
    const add = (migration: string, count: string, value: number) =>
      rows.push({ migration: `migrations:${migration}`, count, value })

    let ambiguous = 0
    let noAsset = 0
    for (const channel of await ctx.db.query('energyChannels').collect()) {
      if (channel.assetId !== undefined) continue
      const ofKind = await assetsOfKind(ctx, channel)
      if (ofKind?.length === 0) noAsset++
      else if (ofKind && ofKind.length > 1) ambiguous++
    }
    add('backfillChannelAssetIds', 'ambiguous', ambiguous)
    add('backfillChannelAssetIds', 'noAsset', noAsset)

    let unbalanced = 0
    for (const scenario of await ctx.db.query('splitScenarios').collect())
      if (!savedSplitSettles(scenario)) unbalanced++
    add('migrateSplitScenarios', 'unbalanced', unbalanced)

    const lists = await wouldPruneCheckedGroceries(ctx)
    add(
      'backfillDoneAt',
      'wouldRemove',
      lists.reduce((sum, list) => sum + list.wouldRemove, 0),
    )
    for (const { listId, wouldRemove } of lists)
      add('backfillDoneAt', `wouldRemove ${listId}`, wouldRemove)
    return rows
  },
})
