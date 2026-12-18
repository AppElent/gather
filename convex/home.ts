/**
 * The household's day on Home (APP-1253, designs/home/home-day_final.md): one
 * read for both clients, beside the queries Home already combines (tasks, the
 * baby log, Members, Pins).
 *
 * - **Events:** today's, from this Group's calendars the caller has not
 *   hidden and through their people filter, as their own agenda shows them.
 * - **Tonight:** the planned dinner, or null when the day's dinner is off.
 * - **Groceries:** every grocery list with open items.
 * - **Setup:** a new Group's steps, or null once the card is not shown.
 *
 * The day comes from the client, in the Group's zone: `Date.now()` in a
 * cached query would keep yesterday's answer past midnight (APP-991).
 */
import { filterCalendarEvents, orderForDay } from '@gather/core/calendar'
import { addDays, dayIn, isIsoDate } from '@gather/core/civil-date'
import { onShoppingList } from '@gather/core/grocery-list'
import {
  type SetupSteps,
  setupWindowOpen,
  showsSetup,
} from '@gather/core/home-day'
import { daySlots, eatersOf, mealIn, shortNames } from '@gather/core/week-menu'
import { ConvexError, v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { mutation, type QueryCtx, query } from './_generated/server'
import { clockOnDate, occurrencesIn } from './lib/calendar'
import { rejectConnectedApps } from './lib/connectedApps'
import { isGroceryList, OPEN_ITEMS_SCAN_LIMIT } from './lib/groceryCategories'
import { requireGroupBySlug } from './lib/groupAccess'
import { withEverChecked } from './lib/taskRepeat'
import { weekOf } from './mealPlan'

/** Events Home draws at most; a day with more is a calendar's job. */
export const HOME_EVENTS = 50

/** Today's events, as the caller's own agenda shows them. */
async function eventsOn(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  membership: Doc<'memberships'>,
  date: string,
) {
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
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
    .slice(0, HOME_EVENTS)
    .map((event) => {
      const times = event.allDay ? undefined : clockOnDate(event, date)
      return {
        id: event.id,
        // The stored event and, for a repeating one, which day of it: what
        // the phone's event page asks for (the web reads `id`).
        eventId: event.eventId ?? event.id,
        occurrenceDate: event.occurrenceDate ?? null,
        title: event.title,
        allDay: event.allDay || times === undefined,
        startMinutes: times?.startMinutes,
        location: event.location ?? null,
        color: event.color ?? null,
      }
    })
}

/** Every grocery list with items on it today, in the lists' order. */
async function groceriesOn(ctx: QueryCtx, group: Doc<'groups'>, date: string) {
  const lists = (
    await ctx.db
      .query('taskLists')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
  )
    .filter((list) => list.provider === 'local' && isGroceryList(group, list))
    .sort((a, b) => a.order - b.order)
  const counted = await Promise.all(
    lists.map(async (list) => {
      const open = await ctx.db
        .query('tasks')
        .withIndex('by_list_and_done', (q) =>
          q.eq('listId', list._id).eq('done', false),
        )
        .take(OPEN_ITEMS_SCAN_LIMIT)
      // A repeating item checked off waits off the list until its next
      // due date (APP-520), as Groceries shows it.
      const shown = (await withEverChecked(ctx, open)).filter((task) =>
        onShoppingList(task, date),
      )
      return { id: list._id, name: list.name, open: shown.length }
    }),
  )
  return counted.filter((list) => list.open > 0)
}

export const day = query({
  args: { groupSlug: v.string(), date: v.string() },
  handler: async (ctx, { groupSlug, date }) => {
    if (!isIsoDate(date)) throw new ConvexError('Use a YYYY-MM-DD day')
    const { group, membership } = await requireGroupBySlug(ctx, groupSlug)
    const setupWindow = {
      createdDay: dayIn(group.timeZone)(group._creationTime),
      today: date,
      dismissed: membership.homeSetupDismissedAt !== undefined,
    }
    // The steps are read only while the card could show, so an older Group
    // neither scans its meal history nor re-runs on every meal-plan write.
    const mayShowSetup = setupWindowOpen(setupWindow)

    const [events, week, groceries, dinner, calendar] = await Promise.all([
      eventsOn(ctx, group, membership, date),
      weekOf(ctx, group._id, date, date),
      groceriesOn(ctx, group, date),
      mayShowSetup
        ? ctx.db
            .query('plannedDinners')
            .withIndex('by_group', (q) => q.eq('groupId', group._id))
            .filter((q) => q.eq(q.field('slot'), 'dinner'))
            .first()
        : null,
      mayShowSetup
        ? ctx.db
            .query('calendars')
            .withIndex('by_group', (q) => q.eq('groupId', group._id))
            .first()
        : null,
    ])

    const meal = mealIn(week.meals, date, 'dinner')
    const names = shortNames(week.members)
    const tonight = daySlots(week.preferences, date, week.meals).includes(
      'dinner',
    )
      ? {
          meal: meal
            ? {
                id: meal._id,
                title: meal.title,
                recipeId: meal.recipeId ?? null,
                prepMinutes: meal.prepMinutes ?? null,
                imageUrl: meal.imageUrl,
                eaters: eatersOf(week, date, 'dinner', meal.eaterIds).map(
                  (id) => names.get(id) ?? '',
                ),
              }
            : null,
        }
      : null

    const steps: SetupSteps = {
      invite: week.members.length > 1,
      dinner: dinner !== null,
      calendar: calendar !== null,
    }
    const setup =
      mayShowSetup && showsSetup({ ...setupWindow, steps }) ? steps : null

    return {
      date,
      members: week.members.length,
      events,
      tonight,
      groceries,
      setup,
    }
  },
})

/** Hide the setup card for the caller in this Group, on every device. */
export const hideSetup = mutation({
  args: { groupSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { groupSlug }) => {
    await rejectConnectedApps(ctx)
    const { membership } = await requireGroupBySlug(ctx, groupSlug)
    if (membership.homeSetupDismissedAt === undefined)
      await ctx.db.patch(membership._id, { homeSetupDismissedAt: Date.now() })
    return null
  },
})
