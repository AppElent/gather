import { eventDays } from '@gather/core/calendar'
import { addDays } from '@gather/core/civil-date'
import { isEveningEvent, type MealSlot } from '@gather/core/meal-planner'
import {
  type ResolvedMealPreferences,
  resolveMealPreferences,
} from '@gather/core/meal-preferences'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { clockOnDate, occurrencesIn } from './calendar'

/** A day's Planned meals, every slot. At most three rows. */
export async function mealsOn(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  date: string,
): Promise<Doc<'plannedDinners'>[]> {
  return await ctx.db
    .query('plannedDinners')
    .withIndex('by_group_date', (q) =>
      q.eq('groupId', groupId).eq('date', date),
    )
    .collect()
}

/** The Planned meal in one slot of one day, if any. */
export async function mealAt(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  date: string,
  slot: MealSlot,
): Promise<Doc<'plannedDinners'> | null> {
  const meals = await mealsOn(ctx, groupId, date)
  return meals.find((meal) => meal.slot === slot) ?? null
}

/** The Group's Members by name, as the planner shows them. */
export async function membersOf(ctx: QueryCtx, groupId: Id<'groups'>) {
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  const users = await Promise.all(
    memberships.map((membership) => ctx.db.get(membership.userId)),
  )
  return users
    .filter((user): user is Doc<'users'> => user !== null)
    // The photo is for the who-eats coins (APP-1260), as `groups.members` has it.
    .map((user) => ({
      userId: user._id,
      name: user.name,
      imageUrl: user.imageUrl ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The Group's meal preferences with every default filled in: its
 * `mealPreferences` row (APP-318), the same one `mealPreferences.get` resolves.
 */
export async function mealPreferencesOf(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  members: readonly { userId: Id<'users'> }[],
): Promise<ResolvedMealPreferences<Id<'users'>>> {
  const row = await ctx.db
    .query('mealPreferences')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .unique()
  return resolveMealPreferences(row, members)
}

/** The Group's calendar events in a range that take an evening. */
export async function eveningEventsIn(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  from: string,
  to: string,
) {
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  // Every occurrence of a repeating event and every day of a multi-day one
  // (APP-330, 331), with its times on that day.
  const occurrences = (
    await Promise.all(
      calendars.map((calendar) =>
        occurrencesIn(ctx, calendar, from, addDays(to, 1)),
      ),
    )
  ).flat()
  return occurrences.flatMap((event) =>
    eventDays(event, from, addDays(to, 1)).flatMap((date) => {
      const times = clockOnDate(event, date)
      const day = {
        _id: event._id,
        date,
        title: event.title,
        startMinutes: times?.startMinutes,
        endMinutes: times?.endMinutes,
        assigneeIds: event.assigneeIds,
      }
      return isEveningEvent(day) ? [day] : []
    }),
  )
}
