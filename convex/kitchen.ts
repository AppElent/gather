import { groceryAddFields, groceryLineText } from '@gather/core/groceries'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { mutation, query } from './_generated/server'
import * as calendar from './calendar'
import {
  askAiOnce,
  CONVERSION_CACHE_READS,
  GROCERY_AI_GROUP_DAILY_BUDGET,
  type GroceryRecognition,
  groceryLookups,
  isGroceryList,
  recentHistory,
  recentListItems,
  recogniseGroceryTitle,
} from './lib/groceryCategories'
import { requireGroupBySlug, requireInGroup } from './lib/groupAccess'
import {
  currentSharesOf,
  leftGroceriesOf,
  listLeftGroceries,
  namesManyDinners,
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
    // Its items come onto a grocery list as an item moved onto one does:
    // their meals' shares name them as they are now (APP-2025), and an item a
    // meal asked for reads its amount back out of its title ("4 blik
    // kikkererwten"), so a removed dinner can take its share off (APP-2035).
    // A grocery list has no subtasks: a subtask of such an item becomes an
    // item of its own, so a removed dinner taking its parent off leaves it.
    const now = joins && (await ctx.db.get(group._id))
    if (joins && now) {
      const items = await ctx.db
        .query('tasks')
        .withIndex('by_list_and_done', (q) => q.eq('listId', joins._id))
        .collect()
      const read = shareReads(ctx, now, namesManyDinners(items))
      const remapped: Pick<Doc<'tasks'>, 'mealShares'>[] = []
      const isShared = (task: Doc<'tasks'>) =>
        Boolean(task.mealShares?.length || task.retiredShares?.length)
      const mealItems = new Set<string>(items.filter(isShared).map((task) => task._id))
      // An open item without an aisle gets one, as an item moved onto a
      // grocery list does (APP-2132). The list's history and the Group's own
      // choices are read once, the shared cache once per name, for the
      // first thousand names: past those, a name gets the dictionary's
      // aisle, its history's or `other`.
      const history = recentHistory(await recentListItems(ctx, joins._id))
      const lookups = await groceryLookups(ctx, group._id, CONVERSION_CACHE_READS)
      const asked = new Set<string>()
      let questions = 0
      let tries = 0
      let spent = false
      for (const task of items) {
        const shared = mealItems.has(task._id)
        const fields =
          shared && task.quantity === undefined && task.unit === undefined
            ? groceryAddFields(task.title)
            : null
        const amount = fields && fields.title !== task.title ? fields : null
        // A record it keeps of leaving no longer holds once the list
        // leaves again (`leftGroceriesOf`): nothing to clear (APP-2045).
        const shares = shared
          ? await currentSharesOf(ctx, now, task, read, leftGroceriesOf(group, task, joins))
          : null
        const detach =
          task.parentTaskId && mealItems.has(task.parentTaskId) ? { parentTaskId: undefined } : null
        let grocery: GroceryRecognition | null = null
        if (!task.done && !task.category) {
          // The line as it stood, as a move reads it: "1/2 doenjang" is not
          // sent to the model, "0.5 doenjang" would be.
          const line = groceryLineText(task.title, task.quantity, task.unit)
          grocery = await recogniseGroceryTitle(ctx, group._id, line, history, undefined, lookups)
        }
        const aisle = grocery ? { category: grocery.aisle } : null
        // A grocery item has no due time (APP-1259); its due date stays.
        const untimed = task.dueTime !== undefined ? { dueTime: undefined } : null
        if (amount || shares || detach || aisle || untimed)
          await ctx.db.patch(task._id, { ...amount, ...shares, ...detach, ...aisle, ...untimed })
        if (shared) remapped.push(shares ?? task)
        // A name nothing knew is asked of the model once; another item of
        // the same name, or of a name already asked, waits for that answer.
        // A conversion asks no more new names than a Group may ask in a day,
        // none once today's questions are spent, and none about a name whose
        // cache it did not read; it tries at most as often as it reads it.
        if (grocery?.askAi && lookups.cache.has(grocery.key) && tries < CONVERSION_CACHE_READS) {
          const mayAsk = !spent && questions < GROCERY_AI_GROUP_DAILY_BUDGET
          if (mayAsk || asked.has(grocery.key) || lookups.cache.get(grocery.key)) {
            tries++
            const result = await askAiOnce(ctx, group._id, grocery, task._id, { mayAsk })
            if (result === 'asked') questions++
            if (result === 'spent') spent = true
            asked.add(grocery.key)
          }
        }
      }
      await retireSwappedShares(ctx, now, remapped, read)
    }
  },
})

// Installed phones call these by name until the next OTA has reached them
// (docs/migrations/README.md).
export const addCalendar = calendar.addCalendar
export const removeCalendar = calendar.removeCalendar
export const addCalendarEvent = calendar.addCalendarEvent
export const getCalendarEvent = calendar.getCalendarEvent
export const removeCalendarEvent = calendar.removeCalendarEvent
export const setCalendarVisibility = calendar.setCalendarVisibility
