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
import type { BabyEventType } from '@gather/core/domain'
import { ENERGY_ASSET_KIND_OF, energyExportTerms } from '@gather/core/energy'
import type { AnyDataModel } from 'convex/server'
import { components, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import { wouldPruneCheckedGroceries } from './groceryPrune'
import { missingEventReminders, syncEventReminder } from './lib/eventReminders'
import { savedSplitPot, savedSplitSettles } from './lib/savedSplitPot'
import { deleteStoredFile } from './lib/storedFiles'
import schema from './schema'

const migrations = new Migrations(components.migrations, { schema })

/**
 * For the Nutrition Module's tables, which left the schema (ADR-0041): Convex
 * keeps a dropped table's rows until something deletes them. Without a schema
 * the component pages them by creation time; a deployment that never had the
 * table reads it as empty.
 */
const retired = new Migrations<AnyDataModel>(components.migrations)

/**
 * Removes the former Personal-group marker (`groups.isPersonal`) and nothing
 * else: each Group keeps its row, name, members, content and invite code.
 * Retire with `groups.isPersonal` in a later narrow PR.
 */
export const removePersonalGroupSemantics = migrations.define({
  table: 'groups',
  migrateOne: (_ctx, group) =>
    group.isPersonal === undefined ? undefined : { isPersonal: undefined },
})

/**
 * Makes the list a Group names in `groups.groceryListId` a list of kind
 * `groceries` (APP-313), so the field can later be dropped. A pointer at a
 * missing list, or at another Group's list, was never readable as one and is
 * left alone. Retire with the `groups.groceryListId` narrow step.
 */
export const backfillGroceryListKind = migrations.define({
  table: 'groups',
  migrateOne: async (ctx, group) => {
    if (!group.groceryListId) return
    const list = await ctx.db.get(group.groceryListId)
    if (!list || list.groupId !== group._id || list.kind === 'groceries') return
    await ctx.db.patch(list._id, { kind: 'groceries' })
  },
})

/**
 * Gives an admin back to a Group with live Members and no live admin
 * (APP-944): the longest-standing live Member, as `keepAnAdmin` in
 * `cascade.ts` chooses. Live means the user exists and is not being deleted,
 * as in `groups.liveOthersIn`. A Group with no live Member is left alone.
 * Retire once dev and production show it `success`.
 */
export const repairAdminlessGroups = migrations.define({
  table: 'groups',
  migrateOne: async (ctx, group) => {
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    const live: Doc<'memberships'>[] = []
    for (const membership of memberships) {
      const user = await ctx.db.get(membership.userId)
      if (user && !user.deletedAt) live.push(membership)
    }
    if (live.length === 0 || live.some((m) => m.role === 'admin')) return
    const [longest] = live.sort((a, b) => a._creationTime - b._creationTime)
    await ctx.db.patch(longest._id, { role: 'admin' })
  },
})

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
 * Queues the reminders of events stored before APP-333: everybody on an event
 * whose next reminder has no queued send. Events written since queue their
 * own. Retire, with `missingEventReminders`, once dev and production show it
 * `success`.
 */
export const backfillEventReminders = migrations.define({
  table: 'calendarEvents',
  // An event can queue a reminder for every Member of its Group.
  batchSize: 25,
  migrateOne: async (ctx, event) => {
    for (const userId of await missingEventReminders(ctx, event))
      await syncEventReminder(ctx, event._id, userId)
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

/**
 * The event catalogue as it stood when `trackedTypes` was the field.
 *
 * This is the load-bearing part of the migration and the reason it cannot be
 * a one-liner. A child's `trackedTypes` is a list of acceptances, so the
 * refusals are "everything that was on offer, minus what they accepted" — and
 * *what was on offer* is this list, not today's catalogue. Deriving the
 * refusals from `BABY_EVENT_TYPES` instead would record Memory as refused by
 * every household on the deployment, which is precisely the bug the new field
 * exists to fix.
 *
 * So it is written down, frozen, and dies with this migration.
 */
const OFFERED_BEFORE_MEMORY = [
  'temperature',
  'feeding',
  'diaper',
  'sleep',
  'growth',
  'medication',
  'vaccination',
  'note',
] as const satisfies readonly BabyEventType[]

/**
 * Turns every child's accepted types into the types they refused, and clears
 * `trackedTypes` (0007). A child that already has `untrackedTypes` is left
 * alone, and one that never had `trackedTypes` never made a choice.
 *
 * **Retire this**, `OFFERED_BEFORE_MEMORY` and `babies.trackedTypes` once
 * dev and production show it `success`.
 */
export const declineByOmission = migrations.define({
  table: 'babies',
  migrateOne: (_ctx, baby) => {
    if (baby.untrackedTypes !== undefined || baby.trackedTypes === undefined)
      return
    const accepted = baby.trackedTypes
    return {
      untrackedTypes: OFFERED_BEFORE_MEMORY.filter(
        (type) => !accepted.includes(type),
      ),
      trackedTypes: undefined,
    }
  },
})

/**
 * Migration 0008, which retires what the Nutrition Module left behind: the
 * targets on each user, then the rows of its four tables, children first so an
 * interrupted run never leaves a Combo's items without their Combo. A food's
 * product picture goes with it unless a surviving record (a recipe handed the
 * same id) still shows it. Retire these, and `users.nutritionTargets`, once
 * production shows them `success`.
 */
export const retireNutritionTargets = migrations.define({
  table: 'users',
  migrateOne: (_ctx, user) =>
    user.nutritionTargets === undefined
      ? undefined
      : { nutritionTargets: undefined },
})

export const retireComboItems = retired.define({
  table: 'comboItems',
  migrateOne: (ctx, row) => ctx.db.delete(row._id),
})
export const retireCombos = retired.define({
  table: 'combos',
  migrateOne: (ctx, row) => ctx.db.delete(row._id),
})
export const retireConsumptionEntries = retired.define({
  table: 'consumptionEntries',
  migrateOne: (ctx, row) => ctx.db.delete(row._id),
})
export const retireFoods = retired.define({
  table: 'foods',
  migrateOne: async (ctx, row) => {
    await ctx.db.delete(row._id)
    // After the row lets go, so the check sees only the records that remain.
    await deleteStoredFile(
      ctx as unknown as MutationCtx,
      (row as { imageId?: Id<'_storage'> }).imageId,
    )
  },
})

/**
 * Deletes every `financeSettings` row: a Group counts in euros only
 * (ADR-0040), `holdings.settings` answers without the table, and nothing
 * writes it. Retire with the table and its `GROUP_CONTENT` entry.
 */
export const deleteFinanceSettings = migrations.define({
  table: 'financeSettings',
  migrateOne: (ctx, row) => ctx.db.delete(row._id),
})

// The migrations each deploy runs, in order: what fills or converts first,
// then what deletes or clears, so a failure stops before data goes.
const series: MigrationFunctionReference[] = [
  internal.migrations.removePersonalGroupSemantics,
  internal.migrations.backfillGroceryListKind,
  internal.migrations.repairAdminlessGroups,
  internal.migrations.backfillExportCreditCharge,
  internal.migrations.backfillChannelAssetIds,
  internal.migrations.migrateSplitScenarios,
  internal.migrations.backfillEventReminders,
  internal.migrations.backfillDoneAt,
  internal.migrations.declineByOmission,
  internal.migrations.retireNutritionTargets,
  internal.migrations.retireComboItems,
  internal.migrations.retireCombos,
  internal.migrations.retireConsumptionEntries,
  internal.migrations.retireFoods,
  internal.migrations.deleteFinanceSettings,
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
