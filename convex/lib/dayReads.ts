/**
 * A Member's day as both the watch (`watchReads.ts`, APP-653) and the phone's
 * Home Screen widgets (`widgets.ts`, APP-1256) read it: the calendars' events
 * on a day as their own agenda filters them, the open tasks due by that day as
 * the Today smart list has them, and what is on a grocery list. One reading, so
 * the watch and the widgets never disagree about the same day.
 *
 * The caller has already resolved who is asking and in which Group.
 */
import {
  filterCalendarEvents,
  orderForDay,
} from '@gather/core/calendar'
import { addDays, clockIn } from '@gather/core/civil-date'
import { onShoppingList } from '@gather/core/grocery-list'
import { bySmartOrder, inSmartList } from '@gather/core/smart-lists'
import { taskOverdue } from '@gather/core/task-dates'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { clockOnDate, occurrencesIn } from './calendar'
import { isGroceryList, OPEN_ITEMS_SCAN_LIMIT } from './groceryCategories'
import { dueTimeZone } from './taskDueTime'
import { withEverChecked } from './taskRepeat'

/** Events and tasks a day is read with at most. */
export const DAY_ROWS = 200

/** Who reads the day: the Member, their Group and their Membership of it. */
export interface DayReader {
  user: Doc<'users'>
  group: Doc<'groups'>
  membership: Doc<'memberships'>
}

export async function openGroceries(ctx: QueryCtx, list: Doc<'taskLists'>) {
  return await ctx.db
    .query('tasks')
    .withIndex('by_list_and_done', (q) =>
      q.eq('listId', list._id).eq('done', false),
    )
    .take(OPEN_ITEMS_SCAN_LIMIT)
}

/**
 * The open items the grocery list shows: a repeating item checked off waits
 * for its next due date off the list (APP-520).
 */
export async function onGroceryList(
  ctx: QueryCtx,
  list: Doc<'taskLists'>,
  today: string,
) {
  return (await withEverChecked(ctx, await openGroceries(ctx, list))).filter(
    (task) => onShoppingList(task, today),
  )
}

/**
 * The caller's calendars' occurrences on a day, as their own agenda orders
 * them, each with its times on that day. A repeating event's occurrence
 * keeps its series in `eventId` and its day in `occurrenceDate`.
 */
export async function occurrencesOn(
  ctx: QueryCtx,
  { group, membership }: DayReader,
  date: string,
) {
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  // Repeating events on that day and multi-day ones that run through it
  // (APP-330, 331), each with its times on that day.
  const perCalendar = await Promise.all(
    calendars.map((calendar) =>
      occurrencesIn(ctx, calendar, date, addDays(date, 1)),
    ),
  )
  return orderForDay(
    filterCalendarEvents(
      perCalendar.flat(),
      membership.hiddenCalendarIds ?? [],
      membership.calendarPeopleFilter ?? null,
    ),
    date,
  )
    .slice(0, DAY_ROWS)
    .map((event) => {
      const times = clockOnDate(event, date)
      return {
        ...event,
        startMinutes: times?.startMinutes,
        endMinutes:
          times?.endMinutes === undefined
            ? undefined
            : Math.min(times.endMinutes, 1439),
      }
    })
}

/** The caller's calendars' events on a day, as their own agenda shows them. */
export async function eventsOn(
  ctx: QueryCtx,
  reader: DayReader,
  date: string,
) {
  return (await occurrencesOn(ctx, reader, date)).map((event) => ({
    id: event.id,
    title: event.title,
    allDay: event.allDay,
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
    location: event.location,
    color: event.color,
    /** A tapped event shows its time, place and calendar (APP-656). */
    calendarName: event.calendarName,
  }))
}

/** Open tasks due today or before, as the phone's Today list has them. */
export async function tasksDue(
  ctx: QueryCtx,
  caller: DayReader,
  today: string,
  now: number,
) {
  // A timed task is overdue once the Group's clock is past it (APP-1259).
  const clock = { today, time: clockIn(dueTimeZone(caller.group), now) }
  const { group, user } = caller
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  const scope = { today, me: user._id as string }
  const perList = await Promise.all(
    lists
      .filter((list) => list.provider === 'local')
      .map(async (list) => {
        const of = {
          kind: list.kind ?? ('plain' as const),
          grocery: isGroceryList(group, list),
        }
        const tasks = (await openGroceries(ctx, list))
          .filter((task) => inSmartList('today', task, of, scope))
          .sort(bySmartOrder)
        return { list, tasks }
      }),
  )
  const due = perList
    .flatMap(({ tasks, list }) => tasks.map((task) => ({ task, list })))
    .sort((a, b) => bySmartOrder(a.task, b.task))
    .slice(0, DAY_ROWS)
  return {
    due,
    clock,
    taskLists: perList
      .filter(({ list }) => !isGroceryList(group, list))
      .sort((a, b) => a.list.order - b.list.order)
      .map(({ list, tasks }) => ({
        id: list._id,
        name: list.name,
        open: tasks.length,
        overdue: tasks.filter((task) => taskOverdue(task, clock)).length,
        first: tasks[0]?.title ?? null,
      })),
  }
}

