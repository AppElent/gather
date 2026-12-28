/**
 * Emptying a Group of everything it contains.
 *
 * Rows a deleted Group leaves behind read exactly like rows that are not there:
 * nothing surfaces them, and they keep their photos alive in storage. So one
 * function destroys a Group, and account deletion, `groups.deleteGroup` and the
 * sample reset all go through it.
 *
 * ## The registry cannot be forgotten
 *
 * `GROUP_CONTENT` is keyed by *every table in the schema that has a
 * `groupId`*, derived from the data model rather than written out. A new
 * Module's table fails to compile here until somebody says how its rows are
 * reached — which is the only thing standing between a new Module and another
 * silent leak. It is the same trick, for the same reason, as `FILE_HOLDERS` in
 * `storedFiles.ts`.
 *
 * Three tables are deliberately *not* in it, because they hang off a parent
 * rather than off a Group: `tasks` (a list), `calendarEvents` (a calendar) and
 * `babyEvents` (a baby). Each is deleted by the entry that owns its parent, so
 * the parent's rows are still there to be enumerated from. Deleting just one
 * such parent pages its children out after it (`purgeChildrenPage`).
 *
 * ## A page per transaction
 *
 * A Group can hold more than one transaction may read or write, so its rows go
 * a page at a time (`purgePage.ts`, APP-842): the first page in the
 * transaction that deletes the Group, the rest in `cascade.purgeGroup` steps.
 * Nothing reaches the rest meanwhile, because every way to Group content
 * resolves its Group or a membership first.
 *
 * ## Blobs come back rather than going here
 *
 * `deleteStoredFile` keeps a blob some row still points at. So the storage ids
 * travel along with the steps and are released by scheduled work after the last
 * one, when none of this Group's rows can be what keeps it.
 */

import { eventReminderKey } from '@gather/core/event-reminders'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { dropMemberEventReminders } from './eventReminders'
import { type GroupScopedTable, getMembership } from './groupAccess'
import { clearKitMember } from './kitReminders'
import { cancelJob, cancelScheduled } from './notifications'
import {
  charge,
  drain,
  isSpent,
  newPurgePage,
  type PurgePage,
  pauseMs,
} from './purgePage'
import { revokeAfterCommit } from './taskProviders/revoke'
import { cancelSend } from './taskReminders'
import { deleteWatchDevices } from './watchDevices'

/**
 * A parent whose children are found only through it, and go with it: a list's
 * tasks, a calendar's events, a child's log, an Energy address's sources,
 * channels, values, contracts, price feed, panels and battery (APP-579).
 */
export type ChildParent =
  | { table: 'taskLists'; id: Id<'taskLists'> }
  | { table: 'calendars'; id: Id<'calendars'> }
  | { table: 'babies'; id: Id<'babies'> }
  | { table: 'energySites'; id: Id<'energySites'> }

/**
 * Everybody's reminders for an event about to go, a page at a time, with
 * each one's queued send (APP-333). True means none are left.
 */
async function dropEventRemindersPage(
  ctx: MutationCtx,
  page: PurgePage,
  event: Doc<'calendarEvents'>,
): Promise<boolean> {
  const key = eventReminderKey(event._id)
  for (const userId of new Set(event.assigneeIds ?? []))
    await cancelScheduled(ctx, userId, key)
  return await drain(
    ctx,
    page,
    'calendarEventReminders',
    ctx.db
      .query('calendarEventReminders')
      .withIndex('by_event_user', (q) => q.eq('eventId', event._id)),
    async (row) => {
      await cancelScheduled(ctx, row.userId, key)
      return true
    },
  )
}

/**
 * Delete a page of a parent's children. True means none are left.
 *
 * A task's queued reminder is withdrawn with it (APP-305), and its completion
 * history goes ahead of it (APP-303): by the task, since a list's completions
 * have no index of their own.
 */
async function purgeChildren(
  ctx: MutationCtx,
  parent: ChildParent,
  page: PurgePage,
): Promise<boolean> {
  switch (parent.table) {
    case 'taskLists':
      return drain(
        ctx,
        page,
        'tasks',
        ctx.db
          .query('tasks')
          .withIndex('by_list', (q) => q.eq('listId', parent.id)),
        async (task) => {
          await cancelSend(ctx, task)
          return await drain(
            ctx,
            page,
            'taskCompletions',
            ctx.db
              .query('taskCompletions')
              .withIndex('by_task', (q) => q.eq('taskId', task._id)),
          )
        },
      )
    case 'calendars':
      // A subscription's link goes first (APP-332): `removeCalendar` already
      // deleted it, and this is the cascade's own guarantee.
      if (
        !(await drain(
          ctx,
          page,
          'calendarFeeds',
          ctx.db
            .query('calendarFeeds')
            .withIndex('by_calendar', (q) => q.eq('calendarId', parent.id)),
        ))
      )
        return false
      return drain(
        ctx,
        page,
        'calendarEvents',
        ctx.db
          .query('calendarEvents')
          .withIndex('by_calendar', (q) => q.eq('calendarId', parent.id)),
        // A repeating event's exceptions go ahead of it (APP-330), and
        // everybody's reminders for it with their sends (APP-333).
        async (event) =>
          (await dropEventRemindersPage(ctx, page, event)) &&
          (await drain(
            ctx,
            page,
            'calendarEventExceptions',
            ctx.db
              .query('calendarEventExceptions')
              .withIndex('by_event_date', (q) => q.eq('eventId', event._id)),
          )),
      )
    case 'babies':
      return drain(
        ctx,
        page,
        'babyEvents',
        ctx.db
          .query('babyEvents')
          .withIndex('by_baby', (q) => q.eq('babyId', parent.id)),
      )
    case 'energySites':
      return purgeEnergySite(ctx, parent.id, page)
  }
}

/**
 * A page of a removed address's rows (APP-579), in the Group cascade's order:
 * the sources and price feeds with their tokens and keys first, then each
 * channel after its readings and hours, then the panels, battery and
 * contracts. A feed's account prices go a page at a time after it
 * (`cascade.purgeAccountPrices`), as with a Group.
 */
async function purgeEnergySite(
  ctx: MutationCtx,
  siteId: Id<'energySites'>,
  page: PurgePage,
): Promise<boolean> {
  return (
    (await drain(
      ctx,
      page,
      'energySources',
      ctx.db
        .query('energySources')
        .withIndex('by_site', (q) => q.eq('siteId', siteId)),
      // APP-498: a HomeWizard source's paired meters, and where they were.
      (source) =>
        drain(
          ctx,
          page,
          'energyHomeWizardDevices',
          ctx.db
            .query('energyHomeWizardDevices')
            .withIndex('by_source_serial', (q) =>
              q.eq('sourceId', source._id),
            ),
        ),
    )) &&
    (await drain(
      ctx,
      page,
      'energyPriceFeeds',
      ctx.db
        .query('energyPriceFeeds')
        .withIndex('by_site', (q) => q.eq('siteId', siteId)),
      async (feed) => {
        await ctx.scheduler.runAfter(0, internal.cascade.purgeAccountPrices, {
          feedId: feed._id,
        })
        return true
      },
    )) &&
    (await drain(
      ctx,
      page,
      'energyChannels',
      ctx.db
        .query('energyChannels')
        .withIndex('by_site', (q) => q.eq('siteId', siteId)),
      async (channel) =>
        (await drain(
          ctx,
          page,
          'energyReadings',
          ctx.db
            .query('energyReadings')
            .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id)),
        )) &&
        (await drain(
          ctx,
          page,
          'energyIntervals',
          ctx.db
            .query('energyIntervals')
            .withIndex('by_channel_hour', (q) =>
              q.eq('channelId', channel._id),
            ),
        )),
    )) &&
    (await drain(
      ctx,
      page,
      'energyAssets',
      ctx.db
        .query('energyAssets')
        .withIndex('by_site', (q) => q.eq('siteId', siteId)),
    )) &&
    (await drain(
      ctx,
      page,
      'energyContracts',
      ctx.db
        .query('energyContracts')
        .withIndex('by_site_validFrom', (q) => q.eq('siteId', siteId)),
    ))
  )
}

/**
 * Delete a page of a deleted parent's children and schedule the next while any
 * are left, or the release of the stored files they held when none are
 * (APP-878). Years of a child's log or a calendar's events are more than one
 * transaction holds.
 *
 * The parent row is already gone, and every way to its children reads it
 * first, so nothing reaches the rest meanwhile. `heldFiles` are released with
 * the children's photos, after the last page: a blob some row still points at
 * is kept.
 */
export async function purgeChildrenPage(
  ctx: MutationCtx,
  parent: ChildParent,
  heldFiles: Id<'_storage'>[],
): Promise<void> {
  const page = newPurgePage()
  const empty = await purgeChildren(ctx, parent, page)
  let storageIds = [...heldFiles, ...page.files]
  if (storageIds.length > 0 && (empty || storageIds.length > MAX_HELD_FILES)) {
    await ctx.scheduler.runAfter(0, internal.cascade.releaseFiles, {
      storageIds,
    })
    storageIds = []
  }
  if (!empty) {
    await ctx.scheduler.runAfter(
      pauseMs(page),
      internal.cascade.purgeChildren,
      { parent, storageIds },
    )
  }
}

/**
 * Delete one list, its tasks, and every pointer at it: the Group's grocery
 * list (moved to its next grocery list, if any) and a child's to-do and
 * questions cards. Both are set through `requireInGroup`, so they live in the
 * list's own Group. A card that lost its list also loses `…Chosen`, so the
 * list `babies.ensureAuxLists` gives it next dies with the child.
 *
 * The tasks go a page at a time after the list (`purgeChildrenPage`).
 */
export async function deleteTaskList(
  ctx: MutationCtx,
  listId: Id<'taskLists'>,
) {
  const list = await ctx.db.get(listId)
  if (!list) return
  await ctx.db.delete(listId)

  const group = await ctx.db.get(list.groupId)
  if (group?.groceryListId === listId) {
    // A Group with several grocery lists (APP-313) points installed phones at
    // the next one, so they open a list rather than the picker.
    const next = (
      await ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', group._id))
        .collect()
    )
      .filter((other) => other.kind === 'groceries' && other.provider === 'local')
      .sort((a, b) => a.order - b.order)[0]
    await ctx.db.patch(group._id, { groceryListId: next?._id })
  }
  // A watch on this list goes back to the Group's own grocery list.
  const watches = await ctx.db
    .query('watchDevices')
    .withIndex('by_group', (q) => q.eq('groupId', list.groupId))
    .collect()
  for (const watch of watches)
    if (watch.groceryListId === listId)
      await ctx.db.patch(watch._id, { groceryListId: undefined })
  const babies = await ctx.db
    .query('babies')
    .withIndex('by_group', (q) => q.eq('groupId', list.groupId))
    .collect()
  for (const baby of babies) {
    const patch: Partial<Doc<'babies'>> = {}
    if (baby.taskListId === listId) {
      patch.taskListId = undefined
      patch.taskListChosen = undefined
    }
    if (baby.questionsListId === listId) {
      patch.questionsListId = undefined
      patch.questionsListChosen = undefined
    }
    if (Object.keys(patch).length > 0) await ctx.db.patch(baby._id, patch)
  }
  await purgeChildrenPage(ctx, { table: 'taskLists', id: listId }, [])
}

/**
 * How each group-scoped table's rows are reached and removed. An entry answers
 * whether its table is empty now; false stops the step, because the page is
 * spent.
 *
 * Declaration order is deletion order. What gives access goes first. The rest
 * is containment: a parent's entry clears its children before removing the
 * parent, because the parent rows are the only way to find them.
 *
 * `scheduledNotifications` has its Group inside its payload, so it is listed
 * by hand.
 */
const GROUP_CONTENT: {
  [T in GroupScopedTable | 'scheduledNotifications']: (
    ctx: MutationCtx,
    groupId: Id<'groups'>,
    page: PurgePage,
  ) => Promise<boolean>
} = {
  // Credentials first: each is a key or a token, and nobody can revoke it in the
  // app any more.
  watchDevices: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'watchDevices',
      ctx.db
        .query('watchDevices')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  integrationConnections: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'integrationConnections',
      ctx.db
        .query('integrationConnections')
        .withIndex('by_group_provider', (q) => q.eq('groupId', groupId)),
      // A deleted Group's grant ends at the provider too (APP-909).
      async (conn) => {
        await revokeAfterCommit(ctx, conn.provider, conn.accessToken)
        return true
      },
    ),

  energySources: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energySources',
      ctx.db
        .query('energySources')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  // APP-498: where a paired HomeWizard was last found; its token is the source's.
  energyHomeWizardDevices: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energyHomeWizardDevices',
      ctx.db
        .query('energyHomeWizardDevices')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  // A feed's account prices carry no Group id and are some 35,000 rows a year:
  // they are found through the feed's id and deleted a page at a time by
  // `cascade.purgeAccountPrices`. Nothing writes new ones meanwhile, because a
  // fetch checks that its feed still exists. Market prices (no `feedId`) are
  // every Group's and stay.
  energyPriceFeeds: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energyPriceFeeds',
      ctx.db
        .query('energyPriceFeeds')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      async (feed) => {
        await ctx.scheduler.runAfter(0, internal.cascade.purgeAccountPrices, {
          feedId: feed._id,
        })
        return true
      },
    ),

  // Somebody whose default Group this was would otherwise open the app onto a
  // Group that is not there.
  memberships: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'memberships',
      ctx.db
        .query('memberships')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      async (membership) => {
        const user = await ctx.db.get(membership.userId)
        if (!user) return true
        charge(page, user)
        if (user.defaultGroupId === groupId)
          await ctx.db.patch(user._id, { defaultGroupId: undefined })
        return true
      },
    ),

  // Whatever is still queued for the Group would send nothing, but its row and
  // job would outlive the Group until their time.
  scheduledNotifications: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'scheduledNotifications',
      ctx.db
        .query('scheduledNotifications')
        .withIndex('by_group', (q) => q.eq('payload.groupId', groupId)),
      async (send) => {
        await cancelJob(ctx, send.jobId)
        return true
      },
    ),

  kitNotices: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'kitNotices',
      ctx.db
        .query('kitNotices')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  kitCommands: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'kitCommands',
      ctx.db
        .query('kitCommands')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  kitBatches: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'kitBatches',
      ctx.db
        .query('kitBatches')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  kitItems: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'kitItems',
      ctx.db
        .query('kitItems')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  groceryCategoryOverrides: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryCategoryOverrides',
      ctx.db
        .query('groceryCategoryOverrides')
        .withIndex('by_group_and_name', (q) => q.eq('groupId', groupId)),
    ),

  groceryRetailerProducts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryRetailerProducts',
      ctx.db
        .query('groceryRetailerProducts')
        .withIndex('by_group_retailer_name', (q) => q.eq('groupId', groupId)),
    ),

  groceryAiGroupUsage: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryAiGroupUsage',
      ctx.db
        .query('groceryAiGroupUsage')
        .withIndex('by_group_and_day', (q) => q.eq('groupId', groupId)),
    ),

  // Ahead of the tasks: by the Group they need no walk over them.
  taskCompletions: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'taskCompletions',
      ctx.db
        .query('taskCompletions')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  taskLists: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'taskLists',
      ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      (list) =>
        drain(
          ctx,
          page,
          'tasks',
          ctx.db
            .query('tasks')
            .withIndex('by_list', (q) => q.eq('listId', list._id)),
          async (task) => {
            await cancelSend(ctx, task)
            return true
          },
        ),
    ),

  babies: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'babies',
      ctx.db
        .query('babies')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      (baby) =>
        drain(
          ctx,
          page,
          'babyEvents',
          ctx.db
            .query('babyEvents')
            .withIndex('by_baby', (q) => q.eq('babyId', baby._id)),
        ),
    ),

  // Ahead of the calendars, as `taskCompletions` are of the tasks (APP-330).
  calendarEventExceptions: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'calendarEventExceptions',
      ctx.db
        .query('calendarEventExceptions')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  calendars: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'calendars',
      ctx.db
        .query('calendars')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      async (calendar) =>
        (await drain(
          ctx,
          page,
          'calendarFeeds',
          ctx.db
            .query('calendarFeeds')
            .withIndex('by_calendar', (q) => q.eq('calendarId', calendar._id)),
        )) &&
        (await drain(
          ctx,
          page,
          'calendarEvents',
          ctx.db
            .query('calendarEvents')
            .withIndex('by_calendar', (q) => q.eq('calendarId', calendar._id)),
          // Everybody's reminders for each event go ahead of it (APP-333);
          // their queued sends go with the Group's, by `payload.groupId`.
          (event) => dropEventRemindersPage(ctx, page, event),
        )),
    ),

  recipes: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'recipes',
      ctx.db
        .query('recipes')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      (recipe) =>
        drain(
          ctx,
          page,
          'recipeShares',
          ctx.db
            .query('recipeShares')
            .withIndex('by_recipe_group', (q) => q.eq('recipeId', recipe._id)),
        ),
    ),

  // Shares *into* this Group of recipes living elsewhere. A recipe is not ours
  // to delete, only the sharing is.
  recipeShares: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'recipeShares',
      ctx.db
        .query('recipeShares')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
      async (share) => {
        const recipe = await ctx.db.get(share.recipeId)
        if (!recipe) return true
        charge(page, recipe)
        if (recipe.sharedGroupIds.includes(groupId))
          await ctx.db.patch(recipe._id, {
            sharedGroupIds: recipe.sharedGroupIds.filter((id) => id !== groupId),
          })
        return true
      },
    ),

  // A note's photos (APP-349), deleted notes' included, with their files.
  noteImages: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'noteImages',
      ctx.db
        .query('noteImages')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  notes: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'notes',
      ctx.db
        .query('notes')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  mealEntries: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'mealEntries',
      ctx.db
        .query('mealEntries')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  plannedDinners: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'plannedDinners',
      ctx.db
        .query('plannedDinners')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  plannedDinnerRestores: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'plannedDinnerRestores',
      ctx.db
        .query('plannedDinnerRestores')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  groceryRestores: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryRestores',
      ctx.db
        .query('groceryRestores')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  groceryUndos: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryUndos',
      ctx.db
        .query('groceryUndos')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  mealPreferences: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'mealPreferences',
      ctx.db
        .query('mealPreferences')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  mealPlanDrafts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'mealPlanDrafts',
      ctx.db
        .query('mealPlanDrafts')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  pantryEntries: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'pantryEntries',
      ctx.db
        .query('pantryEntries')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  groceryStaples: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'groceryStaples',
      ctx.db
        .query('groceryStaples')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  tastings: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'tastings',
      ctx.db
        .query('tastings')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  loyaltyCards: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'loyaltyCards',
      ctx.db
        .query('loyaltyCards')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  tastingSubjects: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'tastingSubjects',
      ctx.db
        .query('tastingSubjects')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  loanParts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'loanParts',
      ctx.db
        .query('loanParts')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  mortgageCalculations: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'mortgageCalculations',
      ctx.db
        .query('mortgageCalculations')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  homeBuyingCosts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'homeBuyingCosts',
      ctx.db
        .query('homeBuyingCosts')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  // Energy (APP-491). These two can be tens of thousands of rows:
  // `cascade.purgeEnergyRows` deletes them, from `destroyGroup` on. Nothing
  // writes new ones meanwhile, because a sync checks that its source and
  // channel still exist.
  energyReadings: async () => true,

  energyIntervals: async () => true,

  energyChannels: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energyChannels',
      ctx.db
        .query('energyChannels')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  energyAssets: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energyAssets',
      ctx.db
        .query('energyAssets')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  energyContracts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energyContracts',
      ctx.db
        .query('energyContracts')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  energySites: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'energySites',
      ctx.db
        .query('energySites')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  houses: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'houses',
      ctx.db
        .query('houses')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  recurringCosts: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'recurringCosts',
      ctx.db
        .query('recurringCosts')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  savingsGoals: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'savingsGoals',
      ctx.db
        .query('savingsGoals')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  potHistory: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'potHistory',
      ctx.db
        .query('potHistory')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  potSettlements: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'potSettlements',
      ctx.db
        .query('potSettlements')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  potExpenses: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'potExpenses',
      ctx.db
        .query('potExpenses')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  potParticipants: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'potParticipants',
      ctx.db
        .query('potParticipants')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  expensePots: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'expensePots',
      ctx.db
        .query('expensePots')
        .withIndex('by_group_status', (q) => q.eq('groupId', groupId)),
    ),

  splitScenarios: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'splitScenarios',
      ctx.db
        .query('splitScenarios')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  holdingTransactions: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'holdingTransactions',
      ctx.db
        .query('holdingTransactions')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  holdings: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'holdings',
      ctx.db
        .query('holdings')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  netWorthEntries: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'netWorthEntries',
      ctx.db
        .query('netWorthEntries')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),

  netWorthSnapshots: (ctx, groupId, page) =>
    drain(
      ctx,
      page,
      'netWorthSnapshots',
      ctx.db
        .query('netWorthSnapshots')
        .withIndex('by_group', (q) => q.eq('groupId', groupId)),
    ),
}

/**
 * The most stored files a step carries to the next: half of what an argument
 * array may hold, and a page frees at most two per row.
 */
const MAX_HELD_FILES = 4000

/**
 * Delete a page of a destroyed Group's rows and schedule the next while any
 * are left, or the release of the stored files they held when none are.
 */
export async function purgeGroupPage(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  heldFiles: Id<'_storage'>[],
): Promise<void> {
  const page = newPurgePage()
  let empty = true
  for (const purgeTable of Object.values(GROUP_CONTENT)) {
    empty = await purgeTable(ctx, groupId, page)
    if (!empty) break
  }

  let storageIds = [...heldFiles, ...page.files]
  if (storageIds.length > 0 && (empty || storageIds.length > MAX_HELD_FILES)) {
    await ctx.scheduler.runAfter(0, internal.cascade.releaseFiles, {
      storageIds,
    })
    storageIds = []
  }
  if (!empty) {
    await ctx.scheduler.runAfter(
      pauseMs(page),
      internal.cascade.purgeGroup,
      { groupId, storageIds },
    )
  }
}

/**
 * Delete a Group and everything in it, its own image included, and schedule the
 * release of the stored files that lets go of. Already gone is not an error.
 *
 * The Group itself and a first page of its rows go here, the rest in steps
 * after it.
 *
 * The caller has already decided this Group may be destroyed. Nothing here
 * checks a membership or a role: it is reachable only from mutations that have.
 */
export async function destroyGroup(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
): Promise<void> {
  const group = await ctx.db.get(groupId)
  if (!group) return

  await ctx.db.delete(groupId)
  for (const table of ['energyReadings', 'energyIntervals'] as const) {
    await ctx.scheduler.runAfter(0, internal.cascade.purgeEnergyRows, {
      groupId,
      table,
    })
  }
  await purgeGroupPage(ctx, groupId, group.imageId ? [group.imageId] : [])
}


/** Where a paged walk over an index stopped: the last row it visited. */
export interface DetachMark {
  at: number
  id: string
}

/** The walks taking a Member out of a Group goes through, in order. */
export const DETACH_PHASES = [
  'reminders',
  'costs',
  'scenarios',
  'potParticipants',
  'potHistory',
  'meals',
  'staples',
  'assignments',
  'events',
  'eventExceptions',
  'groceryUndos',
] as const
export type DetachPhase = (typeof DETACH_PHASES)[number]

/**
 * Where taking a Member out of a Group stopped (APP-881). `after` is the last
 * row a flat walk visited, or the last parent a nested one finished;
 * `parentId` and `inner` say how far into the next parent it got.
 */
export interface DetachCursor {
  phase: DetachPhase
  after?: DetachMark
  parentId?: string
  inner?: DetachMark
}

type Row = { _id: string; _creationTime: number }

const markOf = (row: Row): DetachMark => ({ at: row._creationTime, id: row._id })

/**
 * Visit these rows, from just after `after`, until the page is spent. The
 * mark of the last row visited comes back while any may be left; `null`
 * means the walk is done. At least one row is visited, so every step moves.
 *
 * `rows` start at `after.at` (`gte('_creationTime', …)`) in index order, so
 * rows of that same moment up to and including `after.id` were visited
 * already and are skipped.
 */
async function walk<T extends Row>(
  page: PurgePage,
  rows: AsyncIterable<T>,
  after: DetachMark | undefined,
  visit: (row: T) => Promise<void>,
): Promise<DetachMark | null> {
  let skipping = after !== undefined
  for await (const row of rows) {
    if (skipping && after && row._creationTime === after.at) {
      if (row._id === after.id) skipping = false
      continue
    }
    skipping = false
    charge(page, row)
    await visit(row)
    if (isSpent(page)) return markOf(row)
  }
  return null
}

/**
 * The same over parents whose children are walked one parent at a time:
 * `children` walks one parent's from `inner`, the way `walk` does.
 */
async function walkNested<P extends Row>(
  page: PurgePage,
  parents: AsyncIterable<P>,
  cursor: DetachCursor,
  children: (parent: P, inner: DetachMark | undefined) => Promise<DetachMark | null>,
): Promise<DetachCursor | null> {
  const { phase, after } = cursor
  let skipping = after !== undefined
  let finished = after
  for await (const parent of parents) {
    if (skipping && after && parent._creationTime === after.at) {
      if (parent._id === after.id) skipping = false
      continue
    }
    skipping = false
    charge(page, parent)
    const inner = parent._id === cursor.parentId ? cursor.inner : undefined
    const stopped = await children(parent, inner)
    if (stopped)
      return { phase, after: finished, parentId: parent._id, inner: stopped }
    finished = markOf(parent)
    if (isSpent(page)) return { phase, after: finished }
  }
  return null
}

/**
 * One walk of `detachPage`. `null` means it is done; otherwise the page is
 * spent and the cursor says where the next step goes on.
 */
async function detachPhase(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
  cursor: DetachCursor,
  page: PurgePage,
): Promise<DetachCursor | null> {
  const { phase, after } = cursor
  const flat = (mark: DetachMark | null) => (mark ? { phase, after: mark } : null)

  switch (phase) {
    // A reminder for them goes, with its queued send (APP-305).
    case 'reminders':
      return walkNested(
        page,
        ctx.db
          .query('taskLists')
          .withIndex('by_group', (q) =>
            after
              ? q.eq('groupId', groupId).gte('_creationTime', after.at)
              : q.eq('groupId', groupId),
          ),
        cursor,
        (list, inner) =>
          walk(
            page,
            ctx.db
              .query('tasks')
              .withIndex('by_list', (q) =>
                inner
                  ? q.eq('listId', list._id).gte('_creationTime', inner.at)
                  : q.eq('listId', list._id),
              ),
            inner,
            async (task) => {
              if (task.reminder?.userId !== userId) return
              await cancelSend(ctx, task)
              await ctx.db.patch(task._id, { reminder: undefined })
            },
          ),
      )

    // A cost split naming them is cleared.
    case 'costs':
      return flat(
        await walk(
          page,
          ctx.db
            .query('recurringCosts')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (cost) => {
            if (!cost.split?.some((share) => share.userId === userId)) return
            // Without a split it cannot post, so it leaves its pot too (APP-327).
            await ctx.db.patch(cost._id, { split: undefined, potLink: undefined })
          },
        ),
      )

    // A saved split scenario keeps their name and loses their id.
    case 'scenarios':
      return flat(
        await walk(
          page,
          ctx.db
            .query('splitScenarios')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (scenario) => {
            const anonymise = <P extends { userId?: Id<'users'>; name: string }>(
              party: P,
            ): P =>
              party.userId === userId ? { ...party, userId: undefined } : party
            const names = [
              ...scenario.payments.map((p) => p.party),
              ...scenario.participants,
              ...scenario.owed.map((o) => o.party),
              ...scenario.transfers.flatMap((t) => [t.from, t.to]),
            ]
            if (!names.some((party) => party.userId === userId)) return
            await ctx.db.patch(scenario._id, {
              payments: scenario.payments.map((p) => ({
                ...p,
                party: anonymise(p.party),
              })),
              participants: scenario.participants.map(anonymise),
              owed: scenario.owed.map((o) => ({
                ...o,
                party: anonymise(o.party),
              })),
              transfers: scenario.transfers.map((t) => ({
                ...t,
                from: anonymise(t.from),
                to: anonymise(t.to),
              })),
            })
          },
        ),
      )

    // A pot keeps a former Member by the name they had, so its balances still
    // add up and its history still reads (ADR-0048); only the id goes, and
    // the payment link they set, which can name them or their bank (APP-325).
    case 'potParticipants':
      return flat(
        await walk(
          page,
          ctx.db
            .query('potParticipants')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (participant) => {
            if (participant.party.userId !== userId) return
            await ctx.db.patch(participant._id, {
              party: { name: participant.party.name },
              paymentLink: undefined,
            })
          },
        ),
      )

    case 'potHistory':
      return flat(
        await walk(
          page,
          ctx.db
            .query('potHistory')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (line) => {
            if (line.by.userId !== userId) return
            await ctx.db.patch(line._id, { by: { name: line.by.name } })
          },
        ),
      )

    // A Planned meal's eaters drop them; the meal stays.
    case 'meals':
      return flat(
        await walk(
          page,
          ctx.db
            .query('plannedDinners')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (meal) => {
            if (!meal.eaterIds?.includes(userId)) return
            await ctx.db.patch(meal._id, {
              eaterIds: meal.eaterIds.filter((id) => id !== userId),
            })
          },
        ),
      )

    // A staple they kept (APP-681) no longer names them; it stays.
    case 'staples':
      return flat(
        await walk(
          page,
          ctx.db
            .query('groceryStaples')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (staple) => {
            if (!staple.keptBy?.includes(userId)) return
            await ctx.db.patch(staple._id, {
              keptBy: staple.keptBy.filter((id) => id !== userId),
            })
          },
        ),
      )

    // A task they were responsible for goes back to nobody (APP-302), with
    // any notice they had not opened. Tasks they gave others stay given.
    case 'assignments': {
      const listGroups = new Map<Id<'taskLists'>, Id<'groups'> | null>()
      return flat(
        await walk(
          page,
          ctx.db
            .query('tasks')
            .withIndex('by_assignee', (q) =>
              after
                ? q.eq('assigneeId', userId).gte('_creationTime', after.at)
                : q.eq('assigneeId', userId),
            ),
          after,
          async (task) => {
            if (!listGroups.has(task.listId)) {
              const list = await ctx.db.get(task.listId)
              if (list) charge(page, list)
              listGroups.set(task.listId, list?.groupId ?? null)
            }
            if (listGroups.get(task.listId) !== groupId) return
            await ctx.db.patch(task._id, {
              assigneeId: undefined,
              assignmentNotice: undefined,
            })
          },
        ),
      )
    }

    // A calendar event drops them from its assignees; the event stays, and
    // its `revision` moves so an open editor still holding the old list gets
    // a conflict rather than writing it back (APP-407).
    case 'events':
      return walkNested(
        page,
        ctx.db
          .query('calendars')
          .withIndex('by_group', (q) =>
            after
              ? q.eq('groupId', groupId).gte('_creationTime', after.at)
              : q.eq('groupId', groupId),
          ),
        cursor,
        (calendar, inner) =>
          walk(
            page,
            ctx.db
              .query('calendarEvents')
              .withIndex('by_calendar', (q) =>
                inner
                  ? q
                      .eq('calendarId', calendar._id)
                      .gte('_creationTime', inner.at)
                  : q.eq('calendarId', calendar._id),
              ),
            inner,
            async (event) => {
              if (!event.assigneeIds?.includes(userId)) return
              await ctx.db.patch(event._id, {
                assigneeIds: event.assigneeIds.filter((id) => id !== userId),
                revision: (event.revision ?? 0) + 1,
              })
            },
          ),
      )

    // And off the occurrences edited on their own (APP-330).
    case 'eventExceptions':
      return flat(
        await walk(
          page,
          ctx.db
            .query('calendarEventExceptions')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (exception) => {
            const override = exception.override
            if (!override?.assigneeIds?.includes(userId)) return
            await ctx.db.patch(exception._id, {
              override: {
                ...override,
                assigneeIds: override.assigneeIds.filter((id) => id !== userId),
              },
            })
          },
        ),
      )

    // A reminder for them an Undo of taking groceries off kept (APP-2131).
    case 'groceryUndos':
      return flat(
        await walk(
          page,
          ctx.db
            .query('groceryUndos')
            .withIndex('by_group', (q) =>
              after
                ? q.eq('groupId', groupId).gte('_creationTime', after.at)
                : q.eq('groupId', groupId),
            ),
          after,
          async (undo) => {
            if (undo.reminder?.userId !== userId) return
            await ctx.db.patch(undo._id, { reminder: undefined })
          },
        ),
      )
  }
}

/**
 * Go through the walks from `cursor` until the page is spent. `null` means
 * the Member is out of every one.
 */
async function detachPage(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
  cursor: DetachCursor,
  page: PurgePage,
): Promise<DetachCursor | null> {
  const start = DETACH_PHASES.indexOf(cursor.phase)
  for (let i = start; i < DETACH_PHASES.length; i += 1) {
    const at = i === start ? cursor : { phase: DETACH_PHASES[i] }
    const stopped = await detachPhase(ctx, userId, groupId, at, page)
    if (stopped) return stopped
    const next = DETACH_PHASES[i + 1]
    if (next && isSpent(page)) return { phase: next }
  }
  return null
}

/**
 * Take a departing Member out of the places a Group stores them as more
 * than a byline, whether they leave or delete their account.
 *
 * Their watches paired to the Group and their meal-preference default go at
 * once. The rest is a walk over the Group's rows, a page per transaction
 * (APP-881): the first page here, beside the caller's deletion of the
 * membership, the rest in `cascade.detachMember` steps. Access goes with the
 * membership, so nothing waits on those steps but the household's view of
 * who is in it.
 *
 * A **cost split** is refused on save unless it adds to a hundred and names
 * only current members (`recurringCosts.validateSplit`), so a split with one
 * party missing is not a split the household could ever have agreed to, and it
 * is not this function's business to invent a new one. It is cleared, and the
 * cost goes back to being undivided until somebody says how it should be.
 *
 * A **saved split scenario** is the opposite: it is immutable on purpose and
 * already stores each party's name beside their id precisely so it keeps
 * reading after somebody leaves. So only the id goes.
 *
 * A **pot participant** and a pot history line keep the name and lose the id,
 * as a saved split does: the pot has to keep adding up (ADR-0048).
 *
 * Every reminder they chose for one of the Group's events goes at once, with
 * its queued send (APP-333): there are a person's few, by `by_user`.
 *
 * The other walks are in `detachPhase`.
 */
export async function detachFromGroup(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
): Promise<void> {
  const membership = await getMembership(ctx, groupId, userId)
  if (membership) await dropMemberKitData(ctx, membership._id)
  await dropMemberEventReminders(ctx, userId, groupId)
  await deleteWatchDevices(
    ctx,
    userId,
    (device) => device.groupId === groupId,
  )

  // A meal-preference default speaks of a Member; somebody who left has none.
  const preferences = await ctx.db
    .query('mealPreferences')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .unique()
  if (preferences?.memberDefaults?.some((entry) => entry.userId === userId)) {
    await ctx.db.patch(preferences._id, {
      memberDefaults: preferences.memberDefaults.filter(
        (entry) => entry.userId !== userId,
      ),
    })
  }

  await detachStep(ctx, userId, groupId, { phase: DETACH_PHASES[0] })
}

/** A rejoin creates a new membership. Only the old one's receipts go. */
export async function dropMemberKitData(
  ctx: MutationCtx,
  membershipId: Id<'memberships'>,
): Promise<void> {
  await clearKitMember(ctx, membershipId)
  const receipt = await ctx.db
    .query('kitNotices')
    .withIndex('by_member', (q) => q.eq('membershipId', membershipId))
    .first()
  if (receipt) {
    await ctx.scheduler.runAfter(0, internal.cascade.purgeKitNotices, {
      membershipId,
    })
  }
}

/**
 * One page of taking a Member out of a Group, and the next step scheduled
 * while any is left.
 */
export async function detachStep(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
  cursor: DetachCursor,
): Promise<void> {
  const page = newPurgePage()
  const next = await detachPage(ctx, userId, groupId, cursor, page)
  if (next) {
    await ctx.scheduler.runAfter(pauseMs(page), internal.cascade.detachMember, {
      userId,
      groupId,
      cursor: next,
    })
  }
}
