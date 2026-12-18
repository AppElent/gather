/**
 * What Gather TV's dashboard shows (APP-647): one Group's today and this week
 * in a single subscription, so a Member ticking something off on the phone
 * reaches the TV as one live update.
 *
 * Read-only, like everything the TV calls (ADR-0053). It reads the calendar,
 * the dinner plan, the Group's grocery list and its task lists, and nothing
 * else: finances, energy, notes and loyalty cards stay off the TV.
 */
import { addDays, compareIsoDates, isIsoDate } from '@gather/core/civil-date'
import { aisleSections, onShoppingList } from '@gather/core/grocery-list'
import { memberFirstNames } from '@gather/core/member-names'
import { holdsJobs } from '@gather/core/smart-lists'
import { byDue } from '@gather/core/task-dates'
import { asTaskListKind } from '@gather/core/task-lists'
import { ConvexError, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { QueryCtx } from './_generated/server'
import { query } from './_generated/server'
import { isGroceryList } from './lib/groceryCategories'
import { groceryUnitValidator } from './lib/groceryFields'
import { isVisibleToGroups, requireGroupBySlug } from './lib/groupAccess'
import { completionDay } from './lib/taskRepeat'

/** The days the meals panel covers: tonight and the six after it. */
export const TV_MEAL_DAYS = 7
/** Open grocery items the panel names; the rest is a count. */
export const TV_GROCERY_ITEMS = 5
/** Tasks the panel names (two columns of four); the rest is a count. */
export const TV_TASKS = 8
/** Events per day: more than fit on the panel, fewer than a runaway calendar. */
export const TV_EVENTS_PER_DAY = 12

const eventOutput = v.object({
  id: v.id('calendarEvents'),
  date: v.string(),
  title: v.string(),
  allDay: v.boolean(),
  startMinutes: v.optional(v.number()),
  endMinutes: v.optional(v.number()),
  who: v.array(v.string()),
})

const mealOutput = v.object({
  date: v.string(),
  title: v.string(),
  prepMinutes: v.optional(v.number()),
})

const groceryOutput = v.object({
  id: v.id('tasks'),
  title: v.string(),
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
})

const taskOutput = v.object({
  id: v.id('tasks'),
  title: v.string(),
  dueDate: v.string(),
  dueTime: v.optional(v.string()), // HH:MM on the Group's clock (APP-1259)
  assignee: v.optional(v.string()),
})

export const dashboardOutput = v.object({
  today: v.string(),
  events: v.array(eventOutput),
  meals: v.array(mealOutput),
  groceries: v.union(
    v.null(),
    v.object({
      listName: v.string(),
      items: v.array(groceryOutput),
      more: v.number(),
    }),
  ),
  tasks: v.array(taskOutput),
  moreTasks: v.number(),
})

/** Each Member's short name by user id. */
async function memberNames(ctx: QueryCtx, groupId: Id<'groups'>) {
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  const users = await Promise.all(
    memberships.map((membership) => ctx.db.get(membership.userId)),
  )
  return memberFirstNames(
    users.flatMap((user) =>
      user && user.deletedAt === undefined
        ? [{ id: user._id as string, name: user.name }]
        : [],
    ),
  )
}

/** Today's and tomorrow's events in every calendar of the Group, in order. */
async function agenda(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  today: string,
  names: Map<string, string>,
) {
  const tomorrow = addDays(today, 1)
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  const perDay = await Promise.all(
    calendars.flatMap((calendar) =>
      [today, tomorrow].map((date) =>
        ctx.db
          .query('calendarEvents')
          .withIndex('by_calendar_date', (q) =>
            q.eq('calendarId', calendar._id).eq('date', date),
          )
          .take(TV_EVENTS_PER_DAY),
      ),
    ),
  )
  const events = perDay.flat().map((event) => {
    const allDay =
      event.allDay ??
      (event.startMinutes === undefined || event.endMinutes === undefined)
    return {
      id: event._id,
      date: event.date,
      title: event.title,
      allDay,
      startMinutes: allDay ? undefined : event.startMinutes,
      endMinutes: allDay ? undefined : event.endMinutes,
      who: [...new Set(event.assigneeIds ?? [])].flatMap((id) => {
        const name = names.get(id)
        return name ? [name] : []
      }),
    }
  })
  events.sort(
    (a, b) =>
      compareIsoDates(a.date, b.date) ||
      Number(b.allDay) - Number(a.allDay) ||
      (a.startMinutes ?? 0) - (b.startMinutes ?? 0) ||
      a.title.localeCompare(b.title),
  )
  return [today, tomorrow].flatMap((date) =>
    events.filter((event) => event.date === date).slice(0, TV_EVENTS_PER_DAY),
  )
}

/** Dinner from tonight through the next six days. */
async function dinners(ctx: QueryCtx, groupId: Id<'groups'>, today: string) {
  const last = addDays(today, TV_MEAL_DAYS - 1)
  const rows = await ctx.db
    .query('plannedDinners')
    .withIndex('by_group_date', (q) =>
      q.eq('groupId', groupId).gte('date', today).lte('date', last),
    )
    .collect()
  const meals = await Promise.all(
    rows
      .filter((row) => row.slot === 'dinner')
      .map(async (row) => {
        // A live Recipe's title over the snapshot, as the planner shows it
        // (ADR-0027); a Recipe gone from the Group keeps the snapshot.
        const recipe = row.recipeId ? await ctx.db.get(row.recipeId) : null
        const live =
          recipe && isVisibleToGroups(recipe, [groupId]) ? recipe : null
        return {
          date: row.date,
          title: live ? live.title : row.title,
          prepMinutes: live ? live.prepMinutes : row.prepMinutes,
        }
      }),
  )
  return meals.sort((a, b) => compareIsoDates(a.date, b.date))
}

/**
 * The open items of the Group's first grocery list, in its aisle order: the
 * list a phone opens before it remembers one (`openGroceryList`).
 */
async function groceries(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  lists: Doc<'taskLists'>[],
  today: string,
) {
  const list = lists
    .filter((list) => list.provider === 'local' && isGroceryList(group, list))
    .sort((a, b) => a.order - b.order)[0]
  if (!list) return null
  const open = (
    await ctx.db
      .query('tasks')
      .withIndex('by_list_and_done', (q) =>
        q.eq('listId', list._id).eq('done', false),
      )
      .collect()
  )
    .filter((task) => !task.parentTaskId && onShoppingList(task, today))
    .sort((a, b) => a.order - b.order)
  const ordered = aisleSections(open, list.aisleOrder).flatMap(
    (section) => section.tasks,
  )
  return {
    listName: list.name,
    items: ordered.slice(0, TV_GROCERY_ITEMS).map((task) => ({
      id: task._id,
      title: task.title,
      quantity: task.quantity,
      unit: task.unit,
    })),
    more: Math.max(0, ordered.length - TV_GROCERY_ITEMS),
  }
}

/**
 * Open jobs due today or before, on the Group's local lists that hold jobs
 * (`holdsJobs`): a grocery list, a packing list and a wishlist hold items,
 * which the TV either shows elsewhere or not at all. Overdue first.
 */
async function dueTasks(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  lists: Doc<'taskLists'>[],
  today: string,
  names: Map<string, string>,
) {
  const perList = await Promise.all(
    lists
      .filter(
        (list) =>
          list.provider === 'local' &&
          holdsJobs({
            kind: asTaskListKind(list.kind),
            grocery: isGroceryList(group, list),
          }),
      )
      .map((list) =>
        ctx.db
          .query('tasks')
          .withIndex('by_list_and_done', (q) =>
            q.eq('listId', list._id).eq('done', false),
          )
          .collect(),
      ),
  )
  const due = perList
    .flat()
    .flatMap((task) =>
      task.dueDate !== undefined && compareIsoDates(task.dueDate, today) <= 0
        ? [{ task, dueDate: task.dueDate }]
        : [],
    )
    .sort(
      (a, b) =>
        byDue(a.task, b.task) || a.task.title.localeCompare(b.task.title),
    )
  return {
    tasks: due.slice(0, TV_TASKS).map(({ task, dueDate }) => ({
      id: task._id,
      title: task.title,
      dueDate,
      ...(task.dueTime ? { dueTime: task.dueTime } : {}),
      assignee: task.assigneeId ? names.get(task.assigneeId) : undefined,
    })),
    moreTasks: Math.max(0, due.length - TV_TASKS),
  }
}

/**
 * The dashboard of the named Group. `today` is the TV's day in the Group's
 * time zone, so the answer is asked again at the Group's midnight; a day more
 * than one off the server's is replaced by the Group's own.
 */
export const dashboard = query({
  args: { groupSlug: v.string(), today: v.string() },
  returns: dashboardOutput,
  handler: async (ctx, args) => {
    if (!isIsoDate(args.today)) throw new ConvexError('Invalid date')
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const today = completionDay(args.today, group.timeZone)
    const names = await memberNames(ctx, group._id)
    const lists = await ctx.db
      .query('taskLists')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    const [events, meals, list, due] = await Promise.all([
      agenda(ctx, group._id, today, names),
      dinners(ctx, group._id, today),
      groceries(ctx, group, lists, today),
      dueTasks(ctx, group, lists, today, names),
    ])
    return { today, events, meals, groceries: list, ...due }
  },
})
