/**
 * What the phone's Home Screen and Lock Screen widgets draw (APP-1256):
 * Tonight, Groceries and Today, for today and tomorrow, in one read. The phone
 * writes the answer to its App Group as the widgets' snapshot; the widgets
 * never reach the server themselves.
 *
 * An answer holds what a widget shows and no more: ids, titles and times, no
 * notes, places or photos. Tomorrow rides along so a widget still has the
 * right day after midnight, before the phone has been opened again.
 */
import { addDays, compareIsoDates } from '@gather/core/civil-date'
import { aisleSections } from '@gather/core/grocery-list'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { type QueryCtx, query } from './_generated/server'
import {
  type DayReader,
  eventsOn,
  onGroceryList,
  tasksDue,
} from './lib/dayReads'
import { isGroceryList } from './lib/groceryCategories'
import { resolveGroupBySlug } from './lib/groupAccess'
import { completionDay } from './lib/taskRepeat'
import { isWatchGroceryList } from './lib/watchAccess'
import { withLiveRecipe } from './mealPlan'

/** Rows of one kind a day's answer carries: more than any widget draws. */
export const WIDGET_ROWS = 8

/** The version of the answer's shape; the widgets read only the ones they know. */
export const WIDGET_SNAPSHOT_VERSION = 1

/**
 * The list Groceries opens on: the one this phone last used, else the Group's
 * first grocery list, as `openGroceryList` on the phone picks it.
 */
async function widgetGroceryList(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  listId: string | undefined,
) {
  const remembered = listId ? ctx.db.normalizeId('taskLists', listId) : null
  const own = remembered ? await ctx.db.get(remembered) : null
  if (own && isWatchGroceryList(group, own)) return own
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  return (
    lists
      .filter((list) => list.provider === 'local' && isGroceryList(group, list))
      .sort((a, b) => a.order - b.order)[0] ?? null
  )
}

async function dinnerOn(ctx: QueryCtx, group: Doc<'groups'>, date: string) {
  const row = await ctx.db
    .query('plannedDinners')
    .withIndex('by_group_date', (q) =>
      q.eq('groupId', group._id).eq('date', date),
    )
    .filter((q) => q.eq(q.field('slot'), 'dinner'))
    .first()
  if (!row) return null
  // The live Recipe's title (ADR-0027); the widget draws no photo.
  const meal = await withLiveRecipe(ctx, group._id, row, async () => null)
  return { title: meal.title, recipeId: meal.recipeId ?? null }
}

async function dayOf(ctx: QueryCtx, reader: DayReader, date: string) {
  const [events, { due }, dinner] = await Promise.all([
    eventsOn(ctx, reader, date),
    tasksDue(ctx, reader, date),
    dinnerOn(ctx, reader.group, date),
  ])
  const overdue = (task: Doc<'tasks'>) =>
    task.dueDate !== undefined && compareIsoDates(task.dueDate, date) < 0
  return {
    date,
    events: events.slice(0, WIDGET_ROWS).map((event) => ({
      id: event.id,
      title: event.title,
      allDay: event.allDay,
      startMinutes: event.startMinutes ?? null,
      endMinutes: event.endMinutes ?? null,
      color: event.color ?? null,
    })),
    // Overdue first, then as the Today list orders them.
    tasks: [...due]
      .sort((a, b) => Number(overdue(b.task)) - Number(overdue(a.task)))
      .slice(0, WIDGET_ROWS)
      .map(({ task }) => ({
        id: task._id,
        title: task.title,
        overdue: overdue(task),
      })),
    taskCount: due.length,
    overdueCount: due.filter(({ task }) => overdue(task)).length,
    dinner,
  }
}

/**
 * Today and tomorrow in the Group, and the grocery list. `now` is the moment
 * asked, from the phone: `Date.now()` in a cached query would keep yesterday's
 * answer past midnight (APP-991). Null when the caller may not read the Group,
 * and the widgets then show their neutral state.
 */
export const snapshot = query({
  args: {
    groupSlug: v.string(),
    now: v.number(),
    groceryListId: v.optional(v.string()),
  },
  handler: async (ctx, { groupSlug, now, groceryListId }) => {
    const resolved = await resolveGroupBySlug(ctx, groupSlug)
    if (!resolved.ok) return null
    const { group } = resolved
    const today = completionDay(undefined, group.timeZone, now)
    const [days, list] = await Promise.all([
      Promise.all(
        [today, addDays(today, 1)].map((date) => dayOf(ctx, resolved, date)),
      ),
      widgetGroceryList(ctx, group, groceryListId),
    ])
    const open = list ? await onGroceryList(ctx, list, today) : []
    return {
      version: WIDGET_SNAPSHOT_VERSION,
      timeZone: group.timeZone ?? 'Europe/Amsterdam',
      days,
      groceries: list
        ? {
            name: list.name,
            open: open.length,
            // In the order the list's aisles walk, as Groceries shows them.
            items: aisleSections(
              [...open].sort((a, b) => a.order - b.order),
              list.aisleOrder,
            )
              .flatMap((section) => section.tasks)
              .slice(0, WIDGET_ROWS)
              .map((task) => task.title),
          }
        : null,
    }
  },
})
