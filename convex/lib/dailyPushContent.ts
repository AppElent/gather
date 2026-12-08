/**
 * What Avondoverzicht and Eten vanavond say (APP-1261), read when they send.
 *
 * Kept apart from the scheduling in `dailyPushes.ts` so `notifications.ts`
 * can read it without the two importing each other.
 *
 * - The briefing counts tomorrow's events the Member can see (their hidden
 *   calendars left out), names tomorrow's planned dinner, counts the tasks
 *   due tomorrow and the open items on the Group's grocery list. A day
 *   without events, dinner or tasks says nothing.
 * - The nudge names tonight's dinner, or says nothing is planned, and goes
 *   only to whoever eats along: the dinner's own eaters, else the Members who
 *   eat along by default that evening (Eetvoorkeuren, minus evening events).
 */
import { filterCalendarEvents } from '@gather/core/calendar'
import { addDays } from '@gather/core/civil-date'
import {
  type BriefingCounts,
  briefingBody,
  type DailyPushKind,
  type DailyPushWords,
  dailyPushTitle,
  nudgeBody,
} from '@gather/core/daily-pushes'
import { onShoppingList } from '@gather/core/grocery-list'
import {
  awayFromEvents,
  defaultEaters,
  mealEaters,
} from '@gather/core/meal-planner'
import type { NotificationTarget } from '@gather/core/notifications'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { occurrencesIn } from './calendar'
import { isGroceryList, OPEN_ITEMS_SCAN_LIMIT } from './groceryCategories'
import { isVisibleToGroups } from './groupAccess'
import {
  eveningEventsIn,
  mealAt,
  mealPreferencesOf,
  membersOf,
} from './mealPlan'
import { withEverChecked } from './taskRepeat'

/** Tasks due on one list a briefing reads at most. */
const DUE_SCAN_LIMIT = 500

/** A day's dinner as the pushes name it: its live recipe's, when it has one. */
export interface DinnerOfDay {
  title: string
  prepMinutes?: number
  recipeId?: Id<'recipes'>
  eaterIds?: Id<'users'>[]
}

/** The Planned dinner on a day, or null. A recipe gone from the Group drops. */
export async function dinnerOn(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  day: string,
): Promise<DinnerOfDay | null> {
  const meal = await mealAt(ctx, groupId, day, 'dinner')
  if (!meal) return null
  const recipe = meal.recipeId ? await ctx.db.get(meal.recipeId) : null
  const live = recipe && isVisibleToGroups(recipe, [groupId]) ? recipe : null
  return {
    title: live ? live.title : meal.title,
    prepMinutes: live ? live.prepMinutes : meal.prepMinutes,
    recipeId: live?._id,
    eaterIds: meal.eaterIds,
  }
}

/** Events on `day` this Member sees: their hidden calendars left out. */
async function visibleEventCount(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  membership: Doc<'memberships'>,
  day: string,
): Promise<number> {
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  const perCalendar = await Promise.all(
    calendars.map((calendar) =>
      occurrencesIn(ctx, calendar, day, addDays(day, 1)),
    ),
  )
  return filterCalendarEvents(
    perCalendar.flat(),
    membership.hiddenCalendarIds ?? [],
    null,
  ).length
}

/** Open tasks due on `day`, on the Group's lists that are not groceries. */
async function tasksDueCount(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  day: string,
): Promise<number> {
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  const perList = await Promise.all(
    lists
      .filter((list) => !isGroceryList(group, list))
      .map(async (list) => {
        const due = await ctx.db
          .query('tasks')
          .withIndex('by_list_and_due', (q) =>
            q.eq('listId', list._id).eq('dueDate', day),
          )
          .take(DUE_SCAN_LIMIT)
        return due.filter((task) => !task.done).length
      }),
  )
  return perList.reduce((sum, count) => sum + count, 0)
}

/** The items the Group's grocery list shows as open on `today`. */
async function openGroceryCount(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  today: string,
): Promise<number> {
  if (!group.groceryListId) return 0
  const list = await ctx.db.get(group.groceryListId)
  if (!list) return 0
  const open = await ctx.db
    .query('tasks')
    .withIndex('by_list_and_done', (q) =>
      q.eq('listId', list._id).eq('done', false),
    )
    .take(OPEN_ITEMS_SCAN_LIMIT)
  return (await withEverChecked(ctx, open)).filter((task) =>
    onShoppingList(task, today),
  ).length
}

/** What tomorrow holds for this Member, as the briefing counts it. */
export async function briefingCounts(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  membership: Doc<'memberships'>,
  aboutDay: string,
): Promise<BriefingCounts> {
  const [events, dinner, tasks, groceries] = await Promise.all([
    visibleEventCount(ctx, group, membership, aboutDay),
    dinnerOn(ctx, group._id, aboutDay),
    tasksDueCount(ctx, group, aboutDay),
    openGroceryCount(ctx, group, addDays(aboutDay, -1)),
  ])
  return { events, dinner: dinner?.title ?? null, tasks, groceries }
}

/**
 * Who eats along on `day`'s dinner: its own eaters when someone chose, else
 * the Members who eat along by default that evening, minus whoever an evening
 * event takes away (design decision 3).
 */
export async function dinnerEaters(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  day: string,
  dinner: DinnerOfDay | null,
): Promise<Id<'users'>[]> {
  const members = await membersOf(ctx, groupId)
  const [preferences, events] = await Promise.all([
    mealPreferencesOf(ctx, groupId, members),
    eveningEventsIn(ctx, groupId, day, day),
  ])
  const defaults = defaultEaters(
    preferences.memberDefaults,
    awayFromEvents(events, day),
  )
  return mealEaters(
    dinner?.eaterIds,
    members.map((member) => member.userId),
    defaults,
  ) as Id<'users'>[]
}

/** One daily push, ready to be said in each phone's language. */
export interface DailyPushContent {
  /** Where a tap opens, past the Group's slug. */
  target: NotificationTarget
  message: (words: DailyPushWords, locale: string) => {
    title: string
    body: string
  }
}

/**
 * What this Member's push of `kind` about `aboutDay` says, or null when it
 * says nothing: an empty day for the briefing, or a dinner they do not eat
 * along with for the nudge.
 */
export async function dailyPushContent(
  ctx: QueryCtx,
  kind: DailyPushKind,
  group: Doc<'groups'>,
  membership: Doc<'memberships'>,
  aboutDay: string,
): Promise<DailyPushContent | null> {
  if (kind === 'eveningBriefing') {
    const counts = await briefingCounts(ctx, group, membership, aboutDay)
    // Checked once here so an empty day sends to no phone at all.
    if (counts.events === 0 && !counts.dinner && counts.tasks === 0)
      return null
    return {
      target: { type: 'calendarDay', day: aboutDay },
      message: (words, locale) => ({
        title: dailyPushTitle(kind, group.name, words),
        body: briefingBody(counts, words.briefing, locale) ?? '',
      }),
    }
  }
  const dinner = await dinnerOn(ctx, group._id, aboutDay)
  const eaters = await dinnerEaters(ctx, group._id, aboutDay, dinner)
  if (!eaters.includes(membership.userId)) return null
  return {
    target: dinner?.recipeId
      ? { type: 'recipe', id: dinner.recipeId }
      : { type: 'mealPlannerDay', day: aboutDay },
    message: (words) => ({
      title: dailyPushTitle(kind, group.name, words),
      body: nudgeBody(dinner, words.nudge),
    }),
  }
}
