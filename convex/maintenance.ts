import { ENERGY_ASSET_KIND_OF, energyExportTerms } from '@gather/core/energy'
import type {
  AnyDataModel,
  GenericDatabaseWriter,
  WithoutSystemFields,
} from 'convex/server'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id, TableNames } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { internalMutation, internalQuery } from './_generated/server'
import { dropFeedKey } from './energyPrices'
import { disconnectSource } from './energySources'
import {
  missingEventReminders,
  syncEventReminder,
} from './lib/eventReminders'
import { recentListItems, recogniseGroceryTitle } from './lib/groceryCategories'
import {
  findStaple,
  STAPLE_NAME_MAX,
  stapleKey,
  writableGroceryList,
} from './lib/groceryStaples'
import { alreadyQueued } from './lib/kitDelivery'
import { syncKitGroup } from './lib/kitReminders'
import { cancelJob } from './lib/notifications'
import { savedSplitPot, savedSplitSettles } from './lib/savedSplitPot'
import { pickCanonicalUser } from './lib/sharing'
import { stableDigest } from './lib/stableDigest'
import { deleteStoredFile } from './lib/storedFiles'
import { revokeAfterCommit } from './lib/taskProviders/revoke'
import { completionsOf } from './lib/taskRepeat'
import schema from './schema'

/**
 * Cleanup for `users` documents carrying fields the schema does not name, which
 * fail schema validation and block `convex dev`/deploy from pushing any new
 * functions. Everything the schema names survives, whatever it is added next.
 * Safe to re-run — replacing an already-clean document is a no-op.
 */
export const cleanUserDocuments = internalMutation({
  args: {},
  handler: async (ctx) => {
    const fields = Object.keys(schema.tables.users.validator.fields)
    const users = await ctx.db.query('users').collect()
    let cleaned = 0
    for (const user of users) {
      const known = Object.entries(user).filter(([field]) =>
        fields.includes(field),
      )
      await ctx.db.replace(
        user._id,
        Object.fromEntries(known) as WithoutSystemFields<Doc<'users'>>,
      )
      cleaned++
    }
    return { cleaned }
  },
})

/**
 * Removes the former Personal-group marker without creating, deleting, or
 * reparenting anything. Each Group remains the same row, with the same name,
 * members, content and invite code.
 *
 * Run with `{ apply: true }` once in every deployment, verify that
 * `converted` is zero on a second run, then make `groups.isPersonal`
 * disappear from the schema and delete this operation.
 */
export const removePersonalGroupSemantics = internalMutation({
  args: { apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const groups = await ctx.db.query('groups').collect()
    const legacy = groups.filter((group) => group.isPersonal !== undefined)
    if (apply) {
      for (const group of legacy) {
        await ctx.db.replace(group._id, {
          name: group.name,
          inviteCode: group.inviteCode,
          slug: group.slug,
          icon: group.icon,
          imageId: group.imageId,
          groceryListId: group.groceryListId,
        })
      }
    }
    return { apply, converted: legacy.length }
  },
})

/**
 * Makes every Group's grocery list a list of kind `groceries` (APP-313). A
 * Group used to name its one grocery list in `groups.groceryListId`, whatever
 * the list's kind; now every list of kind `groceries` is a grocery list, one
 * per store. Reads still count the named list as a grocery list
 * (`isGroceryList`), so the app is right before and after this runs; it exists
 * so `groups.groceryListId` can later be dropped. The field itself is left as
 * it is: installed phones still read it.
 *
 * Pages through `groups` by `cursor`. Dry unless `{ apply: true }`; run it
 * until `more` is false, then run the dry pass again from the start and
 * confirm every page reports `missing` zero.
 */
const GROCERY_LIST_KIND_BATCH = 200

export const backfillGroceryListKind = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Groups per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(
        GROCERY_LIST_KIND_BATCH,
        Math.floor(args.batch ?? GROCERY_LIST_KIND_BATCH),
      ),
    )
    const page = await ctx.db
      .query('groups')
      .paginate({ numItems, cursor: args.cursor ?? null })
    let missing = 0
    for (const group of page.page) {
      if (!group.groceryListId) continue
      const list = await ctx.db.get(group.groceryListId)
      // A pointer at another Group's list was never readable as one.
      if (!list || list.groupId !== group._id || list.kind === 'groceries')
        continue
      missing += 1
      if (apply) await ctx.db.patch(list._id, { kind: 'groceries' })
    }
    return {
      apply,
      scanned: page.page.length,
      missing,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * Stamps `doneAt` on every task checked before it existed (APP-445): the
 * moment it was added (`_creationTime`) stands in for when it was checked,
 * which is what Recent and the habits already read for those items
 * (`tasks.recentGroceries`, `tasks.groceryHabits`). Every such item was added
 * before any stamp was written (APP-310), so each one still sorts after every
 * stamped item and the readers' order is unchanged. It covers every list,
 * not only grocery lists: any list can become one (`kitchen.setGroceryList`),
 * and toggling stamps `doneAt` on every list. Open tasks keep no stamp.
 *
 * It exists so the readers can stop reading the no-stamp range of
 * `by_list_and_done_at` for checked items. Afterwards a stamped item and a
 * backfilled one share one window per list: a list with fewer checked items
 * than a reader's window reads the same as before, a bigger one reads its
 * newest checks only (accepted in APP-445). The daily prune
 * (`groceryPrune.ts`) then keeps one window of checked items per grocery
 * list instead of two, so its next run deletes the oldest backfilled items
 * beyond it, none of which a reader reads.
 *
 * Pages through `tasks` by `cursor`. Dry unless `{ apply: true }`; run it
 * until `more` is false, then run the dry pass again from the start and
 * confirm every page reports `missing` zero.
 */
const DONE_AT_BATCH = 200

export const backfillDoneAt = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.object({
    apply: v.boolean(),
    scanned: v.number(),
    missing: v.number(),
    more: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(DONE_AT_BATCH, Math.floor(args.batch ?? DONE_AT_BATCH)),
    )
    const page = await ctx.db
      .query('tasks')
      .paginate({ numItems, cursor: args.cursor ?? null })
    const missing = page.page.filter(
      (task) => task.done && task.doneAt === undefined,
    )
    if (apply)
      for (const task of missing)
        await ctx.db.patch(task._id, { doneAt: task._creationTime })
    return {
      apply,
      scanned: page.page.length,
      missing: missing.length,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * Splits each energy contract's signed export fee into its export credit and
 * export charge (APP-634, expand phase): above 0 it becomes the credit, below
 * 0 the charge as a positive number, 0 sets both to 0. Credit minus charge is
 * the old fee, so no computed cost changes. A contract that already has either
 * field is left alone, so re-running is safe. `exportFeeEurPerKwh` stays:
 * installed phones still read it, and every save keeps writing it.
 *
 * Pages through `energyContracts` by `cursor`. Dry unless `{ apply: true }`;
 * run it until `more` is false, then run the dry pass again from the start and
 * confirm every page reports `missing` zero.
 */
const EXPORT_SPLIT_BATCH = 200

export const backfillExportCreditCharge = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.object({
    apply: v.boolean(),
    scanned: v.number(),
    missing: v.number(),
    more: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(EXPORT_SPLIT_BATCH, Math.floor(args.batch ?? EXPORT_SPLIT_BATCH)),
    )
    const page = await ctx.db
      .query('energyContracts')
      .paginate({ numItems, cursor: args.cursor ?? null })
    const missing = page.page.filter(
      (contract) =>
        contract.exportCreditEurPerKwh === undefined &&
        contract.exportChargeEurPerKwh === undefined,
    )
    if (apply)
      for (const contract of missing) {
        const split = energyExportTerms(contract)
        await ctx.db.patch(contract._id, {
          exportCreditEurPerKwh: split.creditEurPerKwh,
          exportChargeEurPerKwh: split.chargeEurPerKwh,
        })
      }
    return {
      apply,
      scanned: page.page.length,
      missing: missing.length,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * Copies the Pantry into Groceries' staples (APP-314, In stock). Each
 * `pantryEntries` row becomes a staple in stock with the same name, its free
 * quantity kept as the staple's note, in the aisle the Group's grocery list
 * would give it. A Group's staple with the same key wins: re-running skips
 * what it already copied, and an entry written by an installed phone after the
 * first run is picked up by the next. The pantry rows stay (expand/contract):
 * installed apps still read them until the next OTA.
 *
 * One page per call. Run dry, then `{ apply: true }` passing `cursor` until
 * `more` is false, in every deployment; a verification dry run reports
 * `missing` zero. Run once more after the OTA without the Pantry screen has
 * reached every installed build, then retire this, the `kitchen` pantry
 * functions and the `pantryEntries` table.
 */
const PANTRY_BATCH = 200

export const migratePantryToStaples = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(PANTRY_BATCH, Math.floor(args.batch ?? PANTRY_BATCH)),
    )
    const page = await ctx.db
      .query('pantryEntries')
      .paginate({ numItems, cursor: args.cursor ?? null })
    let missing = 0
    let created = 0
    let unnamed = 0
    // Two entries with one key in a page become one staple.
    const seen = new Set<string>()
    for (const entry of page.page) {
      const name = entry.title.trim().slice(0, STAPLE_NAME_MAX)
      const key = stapleKey(name)
      if (!key) {
        unnamed++
        continue
      }
      const seenKey = `${entry.groupId}:${key}`
      if (seen.has(seenKey) || (await findStaple(ctx, entry.groupId, key)))
        continue
      seen.add(seenKey)
      // An orphan of a deleted Group has nowhere to go, so it is not missing.
      const group = await ctx.db.get(entry.groupId)
      if (!group) continue
      missing++
      if (!apply) continue
      const list = await writableGroceryList(ctx, group)
      const { aisle } = await recogniseGroceryTitle(
        ctx,
        group._id,
        name,
        list ? await recentListItems(ctx, list._id) : [],
      )
      await ctx.db.insert('groceryStaples', {
        groupId: entry.groupId,
        name,
        key,
        aisle,
        low: false,
        ...(entry.quantity?.trim() ? { note: entry.quantity.trim() } : {}),
        createdBy: entry.createdBy,
      })
      created++
    }
    return {
      apply,
      scanned: page.page.length,
      missing,
      created,
      unnamed,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * Deletes every `financeSettings` row. The table is retired: a Group counts in
 * euros only, with no conversions, and `holdings.settings` answers that
 * without reading it. Nothing writes the table any more.
 *
 * One bounded batch per call. Run with `{ apply: true }` in every deployment
 * until `more` is false and a further run reports `deleted` zero; then delete
 * the table from the schema, its `GROUP_CONTENT` entry, and this operation.
 * Each applied call deletes what it read, so the next call resumes after it.
 */
const FINANCE_SETTINGS_BATCH = 200

export const deleteFinanceSettings = internalMutation({
  args: { apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const rows = await ctx.db
      .query('financeSettings')
      .take(FINANCE_SETTINGS_BATCH + 1)
    const batch = rows.slice(0, FINANCE_SETTINGS_BATCH)
    if (apply) {
      for (const row of batch) await ctx.db.delete(row._id)
    }
    return {
      apply,
      deleted: batch.length,
      more: rows.length > FINANCE_SETTINGS_BATCH,
    }
  },
})

/**
 * Gives an admin back to every Group that has live Members and no live admin
 * (APP-944). Before APP-938, deleting the account of a shared Group's only
 * admin left the rest of the Group with nobody who could rename, delete or
 * hand it on, and `keepAnAdmin` in `cascade.ts` only acts while a purge runs.
 * The longest-standing live Member (oldest membership) becomes admin, the
 * same choice `keepAnAdmin` makes. Live means the user record exists and is
 * not being deleted, as in `groups.liveOthersIn`. A Group with no live Member
 * is left alone: nobody is there to administer it.
 *
 * One page of Groups per call. Dry by default, so a dry run is the read-only
 * check for whether any such Group exists. Run with `{ apply: true }`, passing
 * back `cursor` while `more` is true, then a dry run from the start must report
 * `adminless` empty on every page. Ids only in the answer, no names.
 * **End condition:** the dev and production results are recorded in
 * docs/migrations/README.md; then delete this and its test.
 */
const ADMINLESS_GROUPS_BATCH = 100

export const repairAdminlessGroups = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const page = await ctx.db
      .query('groups')
      .paginate({ numItems: ADMINLESS_GROUPS_BATCH, cursor: args.cursor ?? null })
    const adminless: {
      groupId: Id<'groups'>
      membershipId: Id<'memberships'>
    }[] = []
    for (const group of page.page) {
      const memberships = await ctx.db
        .query('memberships')
        .withIndex('by_group', (q) => q.eq('groupId', group._id))
        .collect()
      const live: Doc<'memberships'>[] = []
      for (const membership of memberships) {
        const user = await ctx.db.get(membership.userId)
        if (user && !user.deletedAt) live.push(membership)
      }
      if (live.length === 0) continue
      if (live.some((membership) => membership.role === 'admin')) continue
      const [longest] = live.sort((a, b) => a._creationTime - b._creationTime)
      adminless.push({ groupId: group._id, membershipId: longest._id })
      if (apply) await ctx.db.patch(longest._id, { role: 'admin' })
    }
    return {
      apply,
      scanned: page.page.length,
      adminless,
      promoted: apply ? adminless.length : 0,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * Ties existing solar and battery channels to their asset (APP-1010). Since
 * APP-922 a channel gets `assetId` when its site's assets or its Home
 * Assistant connection are saved (`linkChannelsToAssets`); a channel nobody
 * touched since still has none. This gives each such channel the one asset of
 * its kind on its site, the same choice `linkChannelsToAssets` makes. A
 * channel whose site has two or more assets of its kind stays unset and is
 * counted in `ambiguous`: the Asset row under Sources lets a Member pick
 * (APP-1011). One with no asset of its kind is counted in `noAsset`. Channels
 * that already have an `assetId`, and grid and gas channels, are left alone,
 * so re-running changes nothing it already set.
 *
 * One page of channels per call. Dry unless `{ apply: true }`; run it passing
 * back `cursor` until `more` is false, then a dry run from the start where
 * every page reports `missing` zero. Ids only in the answer, no names.
 * **End condition:** the dev and production results are recorded in
 * docs/migrations/README.md; then delete this and its test.
 */
const CHANNEL_ASSET_BATCH = 200

export const backfillChannelAssetIds = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.object({
    apply: v.boolean(),
    scanned: v.number(),
    missing: v.number(),
    linked: v.number(),
    ambiguous: v.number(),
    noAsset: v.number(),
    more: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(CHANNEL_ASSET_BATCH, Math.floor(args.batch ?? CHANNEL_ASSET_BATCH)),
    )
    const page = await ctx.db
      .query('energyChannels')
      .paginate({ numItems, cursor: args.cursor ?? null })
    const assetsBySite = new Map<Id<'energySites'>, Doc<'energyAssets'>[]>()
    let missing = 0
    let ambiguous = 0
    let noAsset = 0
    for (const channel of page.page) {
      const kind = ENERGY_ASSET_KIND_OF[channel.kind]
      if (!kind || channel.assetId !== undefined) continue
      let assets = assetsBySite.get(channel.siteId)
      if (!assets) {
        assets = await ctx.db
          .query('energyAssets')
          .withIndex('by_site', (q) => q.eq('siteId', channel.siteId))
          .collect()
        assetsBySite.set(channel.siteId, assets)
      }
      const ofKind = assets.filter((asset) => asset.kind === kind)
      if (ofKind.length === 0) {
        noAsset++
        continue
      }
      if (ofKind.length > 1) {
        ambiguous++
        continue
      }
      missing++
      if (apply) await ctx.db.patch(channel._id, { assetId: ofKind[0]._id })
    }
    return {
      apply,
      scanned: page.page.length,
      missing,
      linked: apply ? missing : 0,
      ambiguous,
      noAsset,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

const SAVED_SPLIT_BATCH = 50

/**
 * Turns every Saved scenario without a pot into a closed pot (APP-328,
 * ADR-0048): payments as expenses, the frozen owed as their parts, the frozen
 * transfers as settlements (`savedSplitPot`). Dry by default: `missing` counts
 * the scenarios a run with `apply` converts. Idempotent, since a converted
 * scenario keeps its `potId`; pass `cursor` until `more` is false.
 * `unbalanced` counts converted pots whose saved figures never added up to
 * zero, which then show a balance.
 */
export const migrateSplitScenarios = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.object({
    apply: v.boolean(),
    scanned: v.number(),
    missing: v.number(),
    created: v.number(),
    unbalanced: v.number(),
    more: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(SAVED_SPLIT_BATCH, Math.floor(args.batch ?? SAVED_SPLIT_BATCH)),
    )
    const page = await ctx.db
      .query('splitScenarios')
      .paginate({ numItems, cursor: args.cursor ?? null })
    let missing = 0
    let unbalanced = 0
    for (const scenario of page.page) {
      if (scenario.potId !== undefined) continue
      missing++
      if (!savedSplitSettles(scenario)) unbalanced++
      if (apply) await savedSplitPot(ctx, scenario)
    }
    return {
      apply,
      scanned: page.page.length,
      missing,
      created: apply ? missing : 0,
      unbalanced,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})

/**
 * The tables the Nutrition Module kept, which left the schema with it
 * (ADR-0041). Child rows first, so an interrupted run never leaves a Combo's
 * items without the Combo they would be found through.
 */
const RETIRED_NUTRITION_TABLES = [
  'comboItems',
  'combos',
  'consumptionEntries',
  'foods',
] as const

const RETIRED_NUTRITION_BATCH = 200

/**
 * Empties what the retired Nutrition Module left behind: every row of
 * `comboItems`, `combos`, `consumptionEntries` and `foods`, the product
 * pictures `foods.imageId` held, and `users.nutritionTargets`.
 *
 * The four tables are no longer in the schema, so they are read through an
 * untyped handle: Convex keeps a dropped table's rows until something deletes
 * them, and a deployment that never had the table reads it as empty.
 *
 * One batch of at most 200 rows per call, across the tables in order, so a
 * dry run reports that batch, not the total: `more` says there is more. The
 * user pass reads every user, which is fine at Gather's size. Dry by default;
 * run with `{ apply: true }` until `more` is false, then once more to see zero
 * everywhere. **End condition:** docs/migrations/0008-retire-nutrition.md —
 * once it records a zero run on every deployment, delete this, its test and
 * `users.nutritionTargets`.
 */
export const retireNutrition = internalMutation({
  args: { apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const db = ctx.db as unknown as GenericDatabaseWriter<AnyDataModel>
    const deleted: Record<(typeof RETIRED_NUTRITION_TABLES)[number], number> = {
      comboItems: 0,
      combos: 0,
      consumptionEntries: 0,
      foods: 0,
    }
    let images = 0
    let budget = RETIRED_NUTRITION_BATCH
    let more = false

    for (const table of RETIRED_NUTRITION_TABLES) {
      if (budget === 0) {
        if (await db.query(table).first()) more = true
        continue
      }
      const rows = await db.query(table).take(budget + 1)
      const batch = rows.slice(0, budget)
      if (rows.length > budget) more = true
      for (const row of batch) {
        const imageId = (row as { imageId?: Id<'_storage'> }).imageId
        if (imageId) images++
        if (!apply) continue
        await db.delete(row._id)
        // After the row lets go, and only if no surviving row (a recipe that
        // was handed the same id) still shows it.
        await deleteStoredFile(ctx, imageId)
      }
      deleted[table] = batch.length
      budget -= batch.length
    }

    const targets = (await ctx.db.query('users').collect()).filter(
      (user) => user.nutritionTargets !== undefined,
    )
    if (apply) {
      for (const user of targets) {
        await ctx.db.patch(user._id, { nutritionTargets: undefined })
      }
    }

    return { apply, deleted, images, nutritionTargets: targets.length, more }
  },
})

/**
 * Collapse duplicate `users` rows — several rows sharing one `clerkId` — onto
 * the oldest row for that subject.
 *
 * A duplicate row took prod down outright: `getCurrentUser` resolved the viewer
 * with `.unique()`, which throws on a second match, so every viewer-scoped
 * query 500'd rather than just that one account misbehaving.
 * `pickCanonicalUser` now tolerates duplicates, but the account's records stay
 * split across the rows until they are actually merged — that is this.
 *
 * Keeps the *oldest* row, matching `pickCanonicalUser`, so the row this leaves
 * behind is the same one the running app resolves to.
 *
 * Dry run by default — pass `{ apply: true }` to write. Re-running once every
 * clerkId holds a single row is a no-op.
 */
export const mergeDuplicateUsers = internalMutation({
  args: { apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const users = await ctx.db.query('users').collect()

    const byClerkId = new Map<string, Doc<'users'>[]>()
    for (const user of users) {
      const rows = byClerkId.get(user.clerkId)
      if (rows) rows.push(user)
      else byClerkId.set(user.clerkId, [user])
    }

    const plans = []
    for (const [clerkId, rows] of byClerkId) {
      if (rows.length < 2) continue
      const keep = pickCanonicalUser(rows)
      if (!keep) continue
      const drop = rows.filter((r) => r._id !== keep._id)
      plans.push(await mergeUserInto(ctx, clerkId, keep, drop, apply))
    }

    return { apply, duplicateSubjects: plans.length, plans }
  },
})

/**
 * How many events a bounded sample takes, unless the caller says otherwise.
 * Small enough to read side by side in a terminal.
 */
const DEFAULT_SAMPLE_SIZE = 20

/**
 * What the baby log looks like right now, per Group. Reads only — this is the
 * instrument the migration is run *around*, not a step of it.
 *
 * Run it, move a child, run it again, and put the two outputs side by side:
 * the per-Group counts are the only thing allowed to have changed, and every
 * line of the sample must be identical. See
 * docs/records/2026-08-01-migration-0003-baby-log-onto-group-scope.md, which says plainly to stop
 * if it is not.
 *
 * The sample is the *oldest* entries by design. It is the part of the log that
 * cannot be re-entered, it is what a botched move would damage, and it is
 * stable while the app is still in use — a feed logged between the two runs
 * lands at the far end and cannot shift the sampled rows.
 *
 * `data` is compared by digest rather than printed: the payloads are per-type
 * objects whose key order is not guaranteed by anything, and a fingerprint
 * diffs by eye where a wall of JSON does not.
 */
export const verifyBabyLogScope = internalQuery({
  args: { sampleSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const sampleSize = args.sampleSize ?? DEFAULT_SAMPLE_SIZE
    const groups = await ctx.db.query('groups').collect()
    const memberships = await ctx.db.query('memberships').collect()
    const babies = await ctx.db.query('babies').collect()
    const events = await ctx.db.query('babyEvents').collect()

    const membersOf = new Map<Id<'groups'>, number>()
    for (const m of memberships) {
      membersOf.set(m.groupId, (membersOf.get(m.groupId) ?? 0) + 1)
    }
    const eventsOf = new Map<Id<'babies'>, number>()
    for (const e of events) {
      eventsOf.set(e.babyId, (eventsOf.get(e.babyId) ?? 0) + 1)
    }
    const babyById = new Map(babies.map((b) => [b._id, b]))

    const perGroup = groups
      .map((group) => {
        const held = babies.filter((b) => b.groupId === group._id)
        return {
          slug: group.slug,
          isPersonal: group.isPersonal,
          members: membersOf.get(group._id) ?? 0,
          babies: held.length,
          babyNames: held.map((b) => b.name).sort(),
          events: held.reduce((n, b) => n + (eventsOf.get(b._id) ?? 0), 0),
        }
      })
      // Sorted by slug so two runs list the Groups in the same order, whatever
      // order the table happened to hand them over in.
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))

    const sample = [...events]
      .sort((a, b) => a.timestamp - b.timestamp || (a._id < b._id ? -1 : 1))
      .slice(0, sampleSize)
      .map((e) => ({
        baby: babyById.get(e.babyId)?.name ?? '(no such baby)',
        type: e.type,
        timestamp: e.timestamp,
        loggedBy: e.loggedBy,
        dataDigest: stableDigest(e.data),
      }))

    return {
      totals: {
        groups: groups.length,
        babies: babies.length,
        events: events.length,
        // Every baby is accounted for by its Group, so the per-Group counts
        // sum to the totals — unless an event hangs off a child that no longer
        // exists, which is the one way a row could go missing unnoticed.
        eventsWithoutBaby: events.filter((e) => !babyById.has(e.babyId)).length,
      },
      groups: perGroup,
      sampleSize,
      sample,
    }
  },
})

/** A Group as the move reports it — enough to see whether it is the right one. */
async function groupSummary(ctx: MutationCtx, groupId: Id<'groups'>) {
  const group = await ctx.db.get(groupId)
  if (!group) return null
  const members = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  return {
    slug: group.slug,
    name: group.name,
    isPersonal: group.isPersonal,
    members: members.length,
  }
}

/**
 * Move one child to a named Group, carrying their to-do and questions lists.
 *
 * Nothing here is destructive. A baby's events reference the *baby*, not a
 * Group, so the whole log follows the child on one `groupId` patch and not a
 * single event row is read, rewritten or reordered — which is the strongest
 * guarantee available that payloads and timestamps come through unchanged. The
 * two aux `taskLists` move with the child so they do not end up in a Group the
 * child no longer lives in.
 *
 * **Which child belongs in which Group is the operator's call.** `defaultGroupId`
 * meant "the last Group I picked" before #17 and "my Personal group" after it,
 * so a child's current Group may or may not be the household one, and nothing
 * in the data says which was meant. Both the child and the target Group are
 * arguments; this does not guess, and a Personal target is reported rather than
 * assumed to be wrong.
 *
 * Refuses a Group that does not exist, and a Group with no Members — nobody
 * could read the log from there.
 *
 * Dry run by default — pass `{ apply: true }` to write. Idempotent: once the
 * child is in the target Group a second run reports zero work and writes
 * nothing.
 */
export const moveBabyToGroup = internalMutation({
  args: {
    babyId: v.id('babies'),
    toGroupSlug: v.string(),
    apply: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false

    const baby = await ctx.db.get(args.babyId)
    if (!baby) throw new Error('No baby has that id')

    const target = await ctx.db
      .query('groups')
      .withIndex('by_slug', (q) => q.eq('slug', args.toGroupSlug))
      .unique()
    if (!target) throw new Error('No group has that slug')

    const to = await groupSummary(ctx, target._id)
    if (!to || to.members === 0) {
      throw new Error('That group has no members — nobody could read the log')
    }
    const from = await groupSummary(ctx, baby.groupId)

    const alreadyInTargetGroup = baby.groupId === target._id
    if (!alreadyInTargetGroup && apply) {
      await ctx.db.patch(baby._id, { groupId: target._id })
    }

    let taskListsMoved = 0
    let taskListsMissing = 0
    let completionsMoved = 0
    for (const field of ['taskListId', 'questionsListId'] as const) {
      const listId = baby[field]
      if (!listId) continue
      const list = await ctx.db.get(listId)
      if (!list) {
        taskListsMissing++
        continue
      }
      if (list.groupId === target._id) continue
      taskListsMoved++
      if (apply) await ctx.db.patch(listId, { groupId: target._id })
      // A repeating task's history is Group content too (APP-303): it moves
      // with its list, so the new Group exports and deletes it.
      const tasks = await ctx.db
        .query('tasks')
        .withIndex('by_list', (q) => q.eq('listId', listId))
        .collect()
      for (const task of tasks) {
        for (const row of await completionsOf(ctx, task._id)) {
          completionsMoved++
          if (apply) await ctx.db.patch(row._id, { groupId: target._id })
        }
      }
    }

    const events = await ctx.db
      .query('babyEvents')
      .withIndex('by_baby', (q) => q.eq('babyId', baby._id))
      .collect()

    return {
      apply,
      baby: { id: baby._id, name: baby.name },
      from,
      to,
      alreadyInTargetGroup,
      babiesMoved: alreadyInTargetGroup ? 0 : 1,
      taskListsMoved,
      taskListsMissing,
      completionsMoved,
      // The log follows the child. Reported so the operator can see how much
      // is riding on the patch, and check it against the verification output.
      eventsCarried: events.length,
      eventsRewritten: 0,
    }
  },
})

/**
 * Drops the credentials still held for accounts that no longer exist
 * (APP-1775): Todoist and Notion connections (deleted, token revoked), energy
 * sources with a secret (disconnected, as `cascade.dropConnection` does) and
 * price keys whose saver is recorded (forgotten). Before APP-1754 an account's
 * deletion left them all, and before APP-1775 those in Groups the person had
 * already left. An account being deleted (`deletedAt`) still exists: its own
 * purge drops them.
 *
 * One page of one table per call, in the order of `ORPHAN_TABLES`. Dry unless
 * `{ apply: true }`; pass back `next` as `table` and `cursor` until it is
 * null. A second run from the start reports every count zero. The answer is
 * counts per kind: no ids, tokens or names.
 *
 * It cannot see a deleted person's Home Assistant token on a source somebody
 * else edited before APP-1754, which made the editor its `connectedByUserId`,
 * nor a price key saved before APP-1775, which records nobody.
 * **End condition:** the dev and production results are recorded in
 * docs/migrations/README.md; then delete this and its test.
 */
const ORPHAN_TABLES = [
  'integrationConnections',
  'energySources',
  'energyPriceFeeds',
] as const
type OrphanTable = (typeof ORPHAN_TABLES)[number]
const ORPHAN_BATCH = {
  integrationConnections: 100,
  energySources: 100,
  energyPriceFeeds: 100,
}

export const dropOrphanedConnections = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    table: v.optional(v.union(...ORPHAN_TABLES.map((t) => v.literal(t)))),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const table: OrphanTable = args.table ?? ORPHAN_TABLES[0]
    const numItems = Math.max(
      1,
      Math.min(args.batch ?? ORPHAN_BATCH[table], ORPHAN_BATCH[table]),
    )
    const gone = async (userId: Id<'users'> | undefined) =>
      userId !== undefined && (await ctx.db.get(userId)) === null
    const orphaned: Record<string, number> = {}
    const count = (kind: string) => {
      orphaned[kind] = (orphaned[kind] ?? 0) + 1
    }
    const paged = { numItems, cursor: args.cursor ?? null }
    let page: { isDone: boolean; continueCursor: string; scanned: number }

    if (table === 'integrationConnections') {
      const result = await ctx.db.query(table).paginate(paged)
      for (const row of result.page) {
        if (!(await gone(row.connectedBy))) continue
        count(row.provider)
        if (apply) {
          await ctx.db.delete(row._id)
          await revokeAfterCommit(ctx, row.provider, row.accessToken)
        }
      }
      page = { ...result, scanned: result.page.length }
    } else if (table === 'energySources') {
      const result = await ctx.db.query(table).paginate(paged)
      for (const row of result.page) {
        if (!row.secret || !(await gone(row.connectedByUserId))) continue
        count(row.kind)
        // Disconnecting reads the scheduled jobs of the last hours, so each
        // source is a step of its own.
        if (apply) {
          await ctx.scheduler.runAfter(
            0,
            internal.maintenance.disconnectOrphanedSource,
            { sourceId: row._id },
          )
        }
      }
      page = { ...result, scanned: result.page.length }
    } else {
      const result = await ctx.db.query(table).paginate(paged)
      for (const row of result.page) {
        if (!row.secret || !(await gone(row.keyEnteredByUserId))) continue
        count('priceKey')
        if (apply) await dropFeedKey(ctx, row)
      }
      page = { ...result, scanned: result.page.length }
    }

    const following = ORPHAN_TABLES[ORPHAN_TABLES.indexOf(table) + 1]
    return {
      apply,
      table,
      scanned: page.scanned,
      orphaned,
      next: !page.isDone
        ? { table, cursor: page.continueCursor }
        : following
          ? { table: following, cursor: null }
          : null,
    }
  },
})

/** One source `dropOrphanedConnections` found, checked again when its turn comes. */
export const disconnectOrphanedSource = internalMutation({
  args: { sourceId: v.id('energySources') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId)
    if (!source?.secret) return null
    if (await ctx.db.get(source.connectedByUserId)) return null
    await disconnectSource(ctx, source)
    return null
  },
})

/** Whether a stored value holds a user's id anywhere inside it. */
type HoldsUserId<V> = 0 extends 1 & V
  ? never
  : V extends Id<'users'>
    ? true
    : V extends string | number | boolean | null | undefined
      ? never
      : V extends readonly (infer E)[]
        ? HoldsUserId<E>
        : V extends object
          ? HoldsUserId<V[keyof V]>
          : never

type UserColumn<T extends TableNames> = {
  [K in Exclude<keyof Doc<T>, '_id'>]-?: [HoldsUserId<Doc<T>[K]>] extends [
    never,
  ]
    ? never
    : K
}[Exclude<keyof Doc<T>, '_id'>]

type TableHoldingUsers = {
  [T in TableNames]: [UserColumn<T>] extends [never] ? never : T
}[TableNames]

/**
 * Every column that names a user, derived from the data model, so a new one fails
 * `pnpm typecheck` until somebody says how a merge treats it.
 *
 * `repoint` swaps the id wherever it sits in the value. `own rule` is a column
 * with a uniqueness rule a swap would break: one membership per (group, user), one
 * `aiUsage` row per (user, day). `mergeUserInto` handles those itself.
 */
const USER_REFERENCES: {
  [T in TableHoldingUsers]: Record<UserColumn<T>, 'repoint' | 'own rule'>
} = {
  memberships: { userId: 'own rule', calendarPeopleFilter: 'repoint' },
  aiUsage: { userId: 'own rule' },
  // Keys are random per write, so two accounts' keys do not collide.
  idempotencyKeys: { userId: 'repoint' },
  // A token is one install, so two accounts never hold the same one.
  pushDevices: { userId: 'repoint' },
  // Two rows for one watch fold into one when it is paired again.
  watchDevices: { userId: 'repoint' },
  // A TV key is random per sign-in, so two accounts never hold the same one.
  tvGrants: { userId: 'repoint' },
  // Two rows for one key fold back into one at the next schedule or send
  // (`lib/notifications.ts`), so the merge only repoints them.
  scheduledNotifications: { userId: 'repoint' },
  // An event's reminder (APP-333): two merged accounts may both have one for
  // the same event, and `reminderRowOf` reads the first.
  calendarEventReminders: { userId: 'repoint' },
  recipes: { createdByUserId: 'repoint' },
  // The reminder's send is repointed with `scheduledNotifications` above.
  tasks: {
    createdBy: 'repoint',
    assigneeId: 'repoint',
    assignmentNotice: 'repoint',
    reminder: 'repoint',
  },
  taskCompletions: { completedBy: 'repoint' },
  groceryCategoryOverrides: { updatedBy: 'repoint' },
  groceryRetailerProducts: { updatedBy: 'repoint' },
  notes: { createdBy: 'repoint', updatedBy: 'repoint', deletedBy: 'repoint' },
  noteImages: { createdBy: 'repoint' },
  mealEntries: { createdBy: 'repoint' },
  plannedDinners: { eaterIds: 'repoint' },
  pantryEntries: { createdBy: 'repoint' },
  mealPreferences: { memberDefaults: 'repoint', updatedBy: 'repoint' },
  mealPlanDrafts: { createdBy: 'repoint' },
  groceryStaples: { createdBy: 'repoint', keptBy: 'repoint' },
  calendars: { createdBy: 'repoint' },
  calendarEvents: { createdBy: 'repoint', assigneeIds: 'repoint' },
  calendarEventExceptions: { override: 'repoint' },
  integrationConnections: { connectedBy: 'repoint' },
  babyEvents: { loggedBy: 'repoint' },
  houses: { createdByUserId: 'repoint' },
  mortgageCalculations: {
    createdByUserId: 'repoint',
    updatedByUserId: 'repoint',
  },
  homeBuyingCosts: { updatedByUserId: 'repoint' },
  recurringCosts: { createdByUserId: 'repoint', split: 'repoint' },
  savingsGoals: { createdByUserId: 'repoint', updatedByUserId: 'repoint' },
  splitScenarios: {
    createdByUserId: 'repoint',
    payments: 'repoint',
    participants: 'repoint',
    owed: 'repoint',
    transfers: 'repoint',
  },
  expensePots: { createdBy: 'repoint' },
  potParticipants: { party: 'repoint' },
  potExpenses: { createdBy: 'repoint', updatedBy: 'repoint' },
  potHistory: { by: 'repoint' },
  potSettlements: { createdBy: 'repoint' },
  holdings: { createdByUserId: 'repoint' },
  holdingTransactions: { createdByUserId: 'repoint' },
  netWorthEntries: { createdByUserId: 'repoint' },
  netWorthSnapshots: { takenByUserId: 'repoint' },
  tastingSubjects: { createdByUserId: 'repoint' },
  tastings: { createdByUserId: 'repoint' },
  loyaltyCards: { createdByUserId: 'repoint' },
  energySites: { createdByUserId: 'repoint' },
  energySources: { connectedByUserId: 'repoint' },
  energyPriceFeeds: { keyEnteredByUserId: 'repoint' },
  energyReadings: { enteredByUserId: 'repoint' },
  energyHomeWizardDevices: { lastReadByUserId: 'repoint' },
  seedRuns: { restoreDefaultGroup: 'repoint' },
}

function repointUserIds(
  value: unknown,
  drop: ReadonlySet<string>,
  keep: Id<'users'>,
): unknown {
  if (typeof value === 'string') return drop.has(value) ? keep : value
  if (Array.isArray(value)) {
    const next = value.map((item) => repointUserIds(item, drop, keep))
    // `keep` and a dupe both named in one list are now one person.
    return next.every((item) => typeof item === 'string')
      ? [...new Set(next)]
      : next
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        repointUserIds(inner, drop, keep),
      ]),
    )
  }
  return value
}

/** Fold entries that name the same person into the first; keyless ones stay. */
function foldBy<T>(
  items: T[],
  key: (item: T) => string | undefined,
  merge: (into: T, item: T) => T,
): T[] {
  const folded: T[] = []
  const at = new Map<string, number>()
  for (const item of items) {
    const k = key(item)
    const index = k === undefined ? undefined : at.get(k)
    if (index !== undefined) {
      folded[index] = merge(folded[index], item)
      continue
    }
    if (k !== undefined) at.set(k, folded.length)
    folded.push(item)
  }
  return folded
}

const addCents = <T extends { amountCents: number }>(into: T, item: T): T => ({
  ...into,
  amountCents: into.amountCents + item.amountCents,
})

/**
 * After a repoint, the entries of one list that now name one person, made one.
 * Plain id lists are deduplicated by `repointUserIds` itself; these are the
 * object lists where the duplicate carries a share. Payments stay separate:
 * one person paying twice is two payments.
 */
const FOLD_DUPLICATES: {
  [T in TableHoldingUsers]?: {
    [K in UserColumn<T>]?: (value: Doc<T>[K]) => Doc<T>[K]
  }
} = {
  // Two defaults for one person: the first stands.
  mealPreferences: {
    memberDefaults: (defaults) =>
      defaults &&
      foldBy(
        defaults,
        (entry) => entry.userId,
        (into) => into,
      ),
  },
  recurringCosts: {
    split: (shares) =>
      shares &&
      foldBy(
        shares,
        (share) => share.userId,
        (into, share) => ({ ...into, percent: into.percent + share.percent }),
      ),
  },
  splitScenarios: {
    participants: (parties) =>
      foldBy(
        parties,
        (party) => party.userId,
        (into) => into,
      ),
    owed: (rows) => foldBy(rows, (row) => row.party.userId, addCents),
    // A transfer from a person to themselves settles nothing.
    transfers: (rows) =>
      foldBy(
        rows.filter(
          (row) => !row.from.userId || row.from.userId !== row.to.userId,
        ),
        (row) =>
          row.from.userId && row.to.userId
            ? `${row.from.userId}>${row.to.userId}`
            : undefined,
        addCents,
      ),
  },
}

/**
 * A duplicate membership loses its scheduled sends. Its deliveries still
 * count for the surviving member, so a date change back cannot send twice.
 */
async function mergeKitMembership(
  ctx: MutationCtx,
  kept: Doc<'memberships'>,
  dropped: Doc<'memberships'>,
) {
  for await (const notice of ctx.db
    .query('kitNotices')
    .withIndex('by_member', (q) => q.eq('membershipId', dropped._id))) {
    const existing = await alreadyQueued(ctx, {
      groupId: kept.groupId,
      membershipId: kept._id,
      batchId: notice.batchId,
      labelDay: notice.labelDay,
    })
    if (existing) await ctx.db.delete(notice._id)
    else await ctx.db.patch(notice._id, { membershipId: kept._id })
  }

  // Preserve the canonical account's explicit opt-out. Only inherit a
  // preference when the surviving membership has never made that choice.
  if (kept.kitReminders === undefined && dropped.kitReminders !== undefined) {
    kept.kitReminders = dropped.kitReminders
    await ctx.db.patch(kept._id, { kitReminders: kept.kitReminders })
  }
}

/**
 * Repoint every `v.id('users')` reference from `drop` onto `keep`. A reference
 * left on a deleted row is attribution that reads as nobody, a split that no
 * longer adds up, a calendar event assigned to no one.
 *
 * Most of these tables have no index on the user, so this scans them. It is a
 * repair over a household-sized dataset, and scanning beats carrying indexes that
 * nothing in the app itself would ever query.
 */
async function mergeUserInto(
  ctx: MutationCtx,
  clerkId: string,
  keep: Doc<'users'>,
  drop: Doc<'users'>[],
  apply: boolean,
) {
  const repointed: Record<string, number> = {}
  const bump = (table: string) => {
    repointed[table] = (repointed[table] ?? 0) + 1
  }
  let membershipsDropped = 0
  let adoptedDefaultGroup = false
  let defaultGroupId = keep.defaultGroupId

  const droppedMembers = new Set<Id<'memberships'>>()
  const refreshKit = new Set<Id<'groups'>>()
  const keptMemberships = new Map(
    (
      await ctx.db
        .query('memberships')
        .withIndex('by_user', (q) => q.eq('userId', keep._id))
        .collect()
    ).map((m) => [m.groupId, m]),
  )
  const keepUsage = new Map(
    (
      await ctx.db
        .query('aiUsage')
        .withIndex('by_user_and_day', (q) => q.eq('userId', keep._id))
        .collect()
    ).map((row) => [row.day, row]),
  )

  for (const dupe of drop) {
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', dupe._id))
      .collect()
    for (const m of memberships) {
      // Repointing into a group `keep` already belongs to would leave two rows
      // for one (group, user) pair, and the group would show up twice.
      const kept = keptMemberships.get(m.groupId)
      if (kept) {
        membershipsDropped++
        droppedMembers.add(m._id)
        if (apply) {
          await mergeKitMembership(ctx, kept, m)
          if (kept.kitReminders) refreshKit.add(m.groupId)
          await ctx.db.delete(m._id)
        }
        continue
      }
      keptMemberships.set(m.groupId, m)
      bump('memberships')
      if (apply) await ctx.db.patch(m._id, { userId: keep._id })
    }

    const usage = await ctx.db
      .query('aiUsage')
      .withIndex('by_user_and_day', (q) => q.eq('userId', dupe._id))
      .collect()
    for (const row of usage) {
      bump('aiUsage')
      const kept = keepUsage.get(row.day)
      if (!kept) {
        keepUsage.set(row.day, { ...row, userId: keep._id })
        if (apply) await ctx.db.patch(row._id, { userId: keep._id })
        continue
      }
      // One person, one budget: the calls add up rather than being forgotten.
      kept.count += row.count
      if (apply) {
        await ctx.db.patch(kept._id, { count: kept.count })
        await ctx.db.delete(row._id)
      }
    }

    // Only fills a gap — a surviving row that already picked a default group
    // keeps it, so the merge never silently moves the user somewhere else.
    if (!defaultGroupId && dupe.defaultGroupId) {
      defaultGroupId = dupe.defaultGroupId
      adoptedDefaultGroup = true
      if (apply) await ctx.db.patch(keep._id, { defaultGroupId })
    }

    if (apply) await ctx.db.delete(dupe._id)
  }

  const dropIds = new Set<string>(drop.map((dupe) => dupe._id))
  for (const table of Object.keys(USER_REFERENCES) as TableHoldingUsers[]) {
    const columns = Object.entries(USER_REFERENCES[table])
      .filter(([, rule]) => rule === 'repoint')
      .map(([column]) => column)
    if (columns.length === 0) continue
    const folds = (FOLD_DUPLICATES[table] ?? {}) as Record<
      string,
      ((value: unknown) => unknown) | undefined
    >
    for (const row of await ctx.db.query(table).collect()) {
      // A kit send names a membership as well as a user. The surviving
      // membership gets its own schedule once all receipts have moved.
      if (
        'dedupeKey' in row &&
        row.payload.kind === 'kitReview' &&
        droppedMembers.has(row.payload.membershipId)
      ) {
        if (apply) {
          await cancelJob(ctx, row.jobId)
          await ctx.db.delete(row._id)
        }
        continue
      }
      const patch: Record<string, unknown> = {}
      for (const column of columns) {
        const before = (row as Record<string, unknown>)[column]
        const after = repointUserIds(before, dropIds, keep._id)
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          patch[column] = folds[column]?.(after) ?? after
        }
      }
      if (Object.keys(patch).length === 0) continue
      bump(table)
      if (apply) await ctx.db.patch(row._id as Id<TableHoldingUsers>, patch)
    }
  }

  for (const groupId of refreshKit) await syncKitGroup(ctx, groupId)

  return {
    clerkId,
    keep: keep._id,
    drop: drop.map((d) => d._id),
    repointed,
    membershipsDropped,
    adoptedDefaultGroup,
    groupIdsAfterMerge: [...keptMemberships.keys()],
  }
}

/**
 * Queue the reminders events stored before APP-333 never got: everybody on an
 * event (or with a choice for it) whose next reminder has no queued send.
 * Events written since queue their own, so re-running finds nothing new.
 *
 * One page of events per call. Dry unless `{ apply: true }`; run it passing
 * back `cursor` until `more` is false, then a dry run from the start where
 * every page reports `missing` zero. Counts only in the answer.
 * **End condition:** the dev and production results are recorded in
 * docs/migrations/README.md; then delete this, its test and
 * `missingEventReminders`.
 */
const EVENT_REMINDER_BATCH = 50

export const backfillEventReminders = internalMutation({
  args: {
    apply: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Rows per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.object({
    apply: v.boolean(),
    scanned: v.number(),
    missing: v.number(),
    queued: v.number(),
    more: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const apply = args.apply ?? false
    const numItems = Math.max(
      1,
      Math.min(
        EVENT_REMINDER_BATCH,
        Math.floor(args.batch ?? EVENT_REMINDER_BATCH),
      ),
    )
    const page = await ctx.db
      .query('calendarEvents')
      .paginate({ numItems, cursor: args.cursor ?? null })
    let missing = 0
    let queued = 0
    for (const event of page.page) {
      const people = await missingEventReminders(ctx, event)
      missing += people.length
      if (!apply) continue
      for (const userId of people) {
        await syncEventReminder(ctx, event._id, userId)
        queued++
      }
    }
    return {
      apply,
      scanned: page.page.length,
      missing: apply ? 0 : missing,
      queued,
      more: !page.isDone,
      cursor: page.continueCursor,
    }
  },
})
