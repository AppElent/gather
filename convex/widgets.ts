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
import { addDays, parseIsoDate } from '@gather/core/civil-date'
import { aisleSections } from '@gather/core/grocery-list'
import { taskOverdue } from '@gather/core/task-dates'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { type QueryCtx, query } from './_generated/server'
import {
  type DayReader,
  occurrencesOn,
  onGroceryList,
  tasksDue,
} from './lib/dayReads'
import { isGroceryList } from './lib/groceryCategories'
import { resolveGroupBySlug } from './lib/groupAccess'
import { isWatchGroceryList } from './lib/watchAccess'
import { withLiveRecipe } from './mealPlan'

/** Rows of one kind a day's answer carries: more than any widget draws. */
export const WIDGET_ROWS = 8

/** The version of the answer's shape; the widgets read only the ones they know. */
export const WIDGET_SNAPSHOT_VERSION = 1

/** Longer than any slug, day or Convex id the phone sends. */
const MAX_ARG = 128

const dayOutput = v.object({
  date: v.string(),
  events: v.array(
    v.object({
      id: v.string(),
      occurrenceDate: v.union(v.string(), v.null()),
      title: v.string(),
      allDay: v.boolean(),
      startMinutes: v.union(v.number(), v.null()),
      endMinutes: v.union(v.number(), v.null()),
      color: v.union(v.string(), v.null()),
    }),
  ),
  tasks: v.array(
    v.object({ id: v.id('tasks'), title: v.string(), overdue: v.boolean() }),
  ),
  taskCount: v.number(),
  overdueCount: v.number(),
  dinner: v.union(
    v.object({
      title: v.string(),
      recipeId: v.union(v.id('recipes'), v.null()),
    }),
    v.null(),
  ),
})

const snapshotOutput = v.union(
  v.object({
    version: v.number(),
    days: v.array(dayOutput),
    groceries: v.union(
      v.object({
        name: v.string(),
        open: v.number(),
        items: v.array(v.string()),
      }),
      v.null(),
    ),
  }),
  v.null(),
)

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
  // The answer is drawn for hours and asked with a day, not a minute: a timed
  // task (APP-1259) turns late with its day here, not at its time.
  const clock = { today: date, time: '00:00' }
  const [events, { due }, dinner] = await Promise.all([
    occurrencesOn(ctx, reader, date),
    tasksDue(ctx, reader, clock),
    dinnerOn(ctx, reader.group, date),
  ])
  const overdue = (task: Doc<'tasks'>) => taskOverdue(task, clock)
  return {
    date,
    events: events.slice(0, WIDGET_ROWS).map((event) => ({
      // The series, and the day of a repeating one, so a tap opens it.
      id: event.eventId ?? event.id,
      occurrenceDate: event.occurrenceDate ?? null,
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
 * Today and tomorrow in the Group, and the grocery list. `today` is the
 * Group's calendar day as the phone counts it (`useGroupToday`): `Date.now()`
 * in a cached query would keep yesterday's answer past midnight (APP-991).
 * Null when the caller may not read the Group, and the widgets then show their
 * neutral state.
 */
export const snapshot = query({
  args: {
    groupSlug: v.string(),
    today: v.string(),
    groceryListId: v.optional(v.string()),
  },
  returns: snapshotOutput,
  handler: async (ctx, { groupSlug, today, groceryListId }) => {
    if (
      [groupSlug, today, groceryListId ?? ''].some((arg) => arg.length > MAX_ARG)
    )
      return null
    if (!parseIsoDate(today)) return null
    const resolved = await resolveGroupBySlug(ctx, groupSlug)
    if (!resolved.ok) return null
    const { group } = resolved
    const [days, list] = await Promise.all([
      Promise.all(
        [today, addDays(today, 1)].map((date) => dayOf(ctx, resolved, date)),
      ),
      widgetGroceryList(ctx, group, groceryListId),
    ])
    const open = list ? await onGroceryList(ctx, list, today) : []
    return {
      version: WIDGET_SNAPSHOT_VERSION,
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
