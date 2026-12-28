import { groceryAddFields } from '@gather/core/groceries'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, type MutationCtx, mutation, query } from './_generated/server'
import * as calendar from './calendar'
import { isGroceryList } from './lib/groceryCategories'
import { requireGroupBySlug, requireInGroup } from './lib/groupAccess'
import {
  currentSharesOf,
  leftGroceriesAt,
  listLeftGroceries,
  retireSwappedShares,
  shareReads,
} from './lib/mealGroceries'

/** The Pantry, alphabetical. */
export const pantry = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const pantry = await ctx.db
      .query('pantryEntries')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    return pantry.sort((a, b) => a.title.localeCompare(b.title))
  },
})

/** Which Task list the Group uses for groceries, if any. */
export const groceries = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    return { groceryListId: group.groceryListId ?? null }
  },
})

export const addMealEntry = mutation({
  args: {
    groupSlug: v.string(),
    title: v.string(),
    prepMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    return await ctx.db.insert('mealEntries', {
      groupId: group._id,
      title: args.title.trim(),
      prepMinutes: args.prepMinutes,
      createdBy: user._id,
    })
  },
})

export const removeMealEntry = mutation({
  args: { groupSlug: v.string(), id: v.id('mealEntries') },
  handler: async (ctx, args) => {
    await requireInGroup(ctx, args.groupSlug, args.id, 'Meal not found')
    await ctx.db.delete(args.id)
  },
})

export const updateMealEntry = mutation({
  args: {
    groupSlug: v.string(),
    id: v.id('mealEntries'),
    title: v.string(),
    prepMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireInGroup(ctx, args.groupSlug, args.id, 'Meal not found')
    await ctx.db.patch(args.id, {
      title: args.title.trim(),
      prepMinutes: args.prepMinutes,
    })
  },
})

export const addPantryEntry = mutation({
  args: {
    groupSlug: v.string(),
    title: v.string(),
    quantity: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    return await ctx.db.insert('pantryEntries', {
      groupId: group._id,
      title: args.title.trim(),
      quantity: args.quantity?.trim() || undefined,
      createdBy: user._id,
    })
  },
})

export const removePantryEntry = mutation({
  args: { groupSlug: v.string(), id: v.id('pantryEntries') },
  handler: async (ctx, args) => {
    await requireInGroup(ctx, args.groupSlug, args.id, 'Pantry entry not found')
    await ctx.db.delete(args.id)
  },
})

export const updatePantryEntry = mutation({
  args: {
    groupSlug: v.string(),
    id: v.id('pantryEntries'),
    title: v.string(),
    quantity: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireInGroup(ctx, args.groupSlug, args.id, 'Pantry entry not found')
    await ctx.db.patch(args.id, {
      title: args.title.trim(),
      quantity: args.quantity?.trim() || undefined,
    })
  },
})

/**
 * Which list the Groceries Module opens on an installed phone from before a
 * Group could have several grocery lists (APP-313), and the "use this list"
 * of a Group with none. A list picked here becomes a grocery list in its own
 * right (kind `groceries`), so it stays one once `groups.groceryListId` is
 * gone; unlinking leaves the list as it is.
 */
export const setGroceryList = mutation({
  args: { groupSlug: v.string(), listId: v.union(v.id('taskLists'), v.null()) },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    let joins: Doc<'taskLists'> | null = null
    if (args.listId) {
      const { doc: list } = await requireInGroup(
        ctx,
        args.groupSlug,
        args.listId,
        'Task list not found',
      )
      if (list.provider === 'local' && !isGroceryList(group, list)) joins = list
      // A grocery list again: when it stopped being one is spent (APP-2045).
      if (list.kind !== 'groceries' || list.leftGroceriesAt !== undefined)
        await ctx.db.patch(list._id, { kind: 'groceries', leftGroceriesAt: undefined })
    }
    // The list it named, unless it is one of kind `groceries`, is no
    // grocery list now: its items leave the lists (APP-2045).
    if (group.groceryListId && group.groceryListId !== args.listId)
      await listLeftGroceries(ctx, group, group.groceryListId)
    await ctx.db.patch(group._id, { groceryListId: args.listId ?? undefined })
    // Its items come onto a grocery list as an item moved onto one does
    // (`remapJoinedItems`): the first page here, the rest after.
    if (joins) {
      const next = await remapJoinedItems(ctx, group._id, joins._id, joins.leftGroceriesAt)
      if (next)
        await ctx.scheduler.runAfter(0, internal.kitchen.remapGroceryList, {
          groupId: group._id,
          listId: joins._id,
          listLeftAt: joins.leftGroceriesAt,
          after: next,
        })
    }
  },
})

const remapCursor = v.object({ at: v.number(), id: v.id('tasks') })

/** The next page of a list's items `setGroceryList` brought onto the grocery lists (APP-2036). */
export const remapGroceryList = internalMutation({
  args: {
    groupId: v.id('groups'),
    listId: v.id('taskLists'),
    listLeftAt: v.optional(v.number()),
    after: remapCursor,
  },
  handler: async (ctx, args) => {
    const next = await remapJoinedItems(ctx, args.groupId, args.listId, args.listLeftAt, args.after)
    if (next) await ctx.scheduler.runAfter(0, internal.kitchen.remapGroceryList, { ...args, after: next })
  },
})

/**
 * The most distinct dinners one page of `remapJoinedItems` names (APP-2036).
 * Each costs a few reads, a dinner row and its links, old and new: well
 * under Convex's 4096 per transaction, even when the Group has too many
 * links to read at once.
 */
const REMAP_DINNERS = 400

/**
 * Items of list `listId`, which just became a grocery list, come onto it as
 * an item moved onto one does: their meals' shares name them as they are now
 * (APP-2025), and an item a meal asked for reads its amount back out of its
 * title ("4 blik kikkererwten"), so a removed dinner can take its share off
 * (APP-2035). A grocery list has no subtasks: a subtask of such an item
 * becomes an item of its own, so a removed dinner taking its parent off
 * leaves it. Oldest first, from just after `after`, until the page names
 * REMAP_DINNERS dinners; answers where the next page starts, or null when
 * done. Running a page again changes nothing.
 */
async function remapJoinedItems(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  listId: Id<'taskLists'>,
  /** When the list left the grocery lists, before it became one again (APP-2045). */
  listLeftAt: number | undefined,
  after?: { at: number; id: Id<'tasks'> },
) {
  const group = await ctx.db.get(groupId)
  if (!group) return null
  const items = (
    await ctx.db
      .query('tasks')
      .withIndex('by_list_and_done', (q) => q.eq('listId', listId))
      .collect()
  ).sort((a, b) => a._creationTime - b._creationTime || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0))
  const isShared = (task: Doc<'tasks'>) =>
    Boolean(task.mealShares?.length || task.retiredShares?.length)
  const mealItems = new Set<string>(items.filter(isShared).map((task) => task._id))
  const read = shareReads(ctx, group, true)
  const remapped: Pick<Doc<'tasks'>, 'mealShares'>[] = []
  const dinners = new Set<string>()
  let next: { at: number; id: Id<'tasks'> } | null = null
  for (const task of items) {
    if (
      after &&
      (task._creationTime < after.at || (task._creationTime === after.at && task._id <= after.id))
    )
      continue
    const shared = mealItems.has(task._id)
    if (shared) {
      const named = new Set(
        [...(task.mealShares ?? []), ...(task.retiredShares ?? [])]
          .map((share) => share.mealId as string)
          .filter((id) => !dinners.has(id)),
      )
      if (dinners.size > 0 && dinners.size + named.size > REMAP_DINNERS) break
      for (const id of named) dinners.add(id)
    }
    const fields =
      shared && task.quantity === undefined && task.unit === undefined
        ? groceryAddFields(task.title)
        : null
    const amount = fields && fields.title !== task.title ? fields : null
    // A record it keeps of leaving no longer holds once the list
    // leaves again (`leftGroceriesOf`): nothing to clear (APP-2045).
    const shares = shared
      ? await currentSharesOf(ctx, group, task, read, leftGroceriesAt(task, listId, listLeftAt))
      : null
    const detach =
      task.parentTaskId && mealItems.has(task.parentTaskId) ? { parentTaskId: undefined } : null
    if (amount || shares || detach) await ctx.db.patch(task._id, { ...amount, ...shares, ...detach })
    if (shared) remapped.push(shares ?? task)
    next = { at: task._creationTime, id: task._id }
  }
  await retireSwappedShares(ctx, group, remapped, read)
  const last = items.at(-1)
  return next && last && next.id !== last._id ? next : null
}

// Installed phones call these by name until the next OTA has reached them
// (docs/migrations/README.md).
export const addCalendar = calendar.addCalendar
export const removeCalendar = calendar.removeCalendar
export const addCalendarEvent = calendar.addCalendarEvent
export const getCalendarEvent = calendar.getCalendarEvent
export const removeCalendarEvent = calendar.removeCalendarEvent
export const setCalendarVisibility = calendar.setCalendarVisibility
