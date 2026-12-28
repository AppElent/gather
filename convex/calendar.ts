import { CALENDAR_COLORS } from '@gather/core/calendar'
import { resolveCalendarOverlays } from '@gather/core/calendar-overlay'
import { addDays, daysBetween, isoWeekday } from '@gather/core/civil-date'
import {
  DEFAULT_EVENT_REMINDER,
  isEventReminderSetting,
} from '@gather/core/event-reminders'
import {
  type EventRepeat,
  isOccurrence,
  normalizeEventRepeat,
  occurrencesBefore,
  splitRepeat,
} from '@gather/core/event-repeat'
import { calendarRefusal } from '@gather/core/refusals'
import { occurrenceOf as occurrenceOfTask } from '@gather/core/task-repeat'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import {
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server'
import {
  calendarColorValidator,
  calendarError,
  calendarPeopleFilterValidator,
  calendarSubscriptionValidator,
  calendarViewValidator,
  currentGroupMembers,
  eventInGroup,
  eventRepeatValidator,
  exceptionAt,
  exceptionsOf,
  normalizedEvent,
  occurrenceOf,
  occurrencesIn,
  requireWritable,
  storedEventFields,
  validateAssignees,
  validateEventFields,
} from './lib/calendar'
import { feedHint } from './lib/calendarFeeds'
import {
  copyEventReminders,
  dropEventReminders,
  reminderAudience,
  reminderRowOf,
  syncEventReminder,
  syncEventReminders,
} from './lib/eventReminders'
import { requireGroupBySlug, requireInGroup } from './lib/groupAccess'
import { purgeChildrenPage } from './lib/groupCascade'
import { createOnce, idempotencyKeyValidator } from './lib/idempotency'
import { eventReminderSettingValidator } from './lib/notificationFields'
import { notify } from './lib/notifications'

const nullableNumber = v.union(v.null(), v.number())

const calendarOutput = v.object({
  _id: v.id('calendars'),
  _creationTime: v.number(),
  groupId: v.id('groups'),
  name: v.string(),
  source: v.union(v.literal('local'), v.literal('subscription')),
  createdBy: v.id('users'),
  color: calendarColorValidator,
  // APP-332: a subscription's last refresh, and the end of its link: never
  // the link itself, which can be a secret address.
  subscription: v.optional(
    v.object({
      ...calendarSubscriptionValidator.fields,
      feedHint: v.string(),
    }),
  ),
})

const eventOutput = v.object({
  _id: v.id('calendarEvents'),
  id: v.string(),
  calendarId: v.id('calendars'),
  calendarName: v.string(),
  color: calendarColorValidator,
  title: v.string(),
  date: v.string(),
  endDate: v.optional(v.string()),
  allDay: v.boolean(),
  startMinutes: v.optional(v.number()),
  endMinutes: v.optional(v.number()),
  assigneeIds: v.array(v.id('users')),
  location: v.string(),
  notes: v.string(),
  revision: v.number(),
  repeat: v.optional(eventRepeatValidator),
  eventId: v.optional(v.id('calendarEvents')),
  occurrenceDate: v.optional(v.string()),
  readOnly: v.optional(v.boolean()),
})

/** Which occurrences a change to one occurrence of a series is for. */
const scopeValidator = v.union(
  v.literal('this'),
  v.literal('following'),
  v.literal('series'),
)

/** The longest window `listOccurrences` expands: two months and a bit. */
const MAX_WINDOW_DAYS = 62

const overlaysValidator = v.object({ meals: v.boolean(), tasks: v.boolean() })

const calendarPagination = v.object({
  page: v.array(calendarOutput),
  isDone: v.boolean(),
  continueCursor: v.string(),
  splitCursor: v.optional(v.union(v.string(), v.null())),
  pageStatus: v.optional(
    v.union(
      v.literal('SplitRecommended'),
      v.literal('SplitRequired'),
      v.null(),
    ),
  ),
})

const eventPagination = v.object({
  page: v.array(eventOutput),
  isDone: v.boolean(),
  continueCursor: v.string(),
  splitCursor: v.optional(v.union(v.string(), v.null())),
  pageStatus: v.optional(
    v.union(
      v.literal('SplitRecommended'),
      v.literal('SplitRequired'),
      v.null(),
    ),
  ),
})

export const listCalendars = query({
  args: { groupSlug: v.string(), paginationOpts: paginationOptsValidator },
  returns: calendarPagination,
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const page = await ctx.db
      .query('calendars')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .order('asc')
      .paginate(args.paginationOpts)
    return {
      page: await Promise.all(
        page.page.map(async (calendar) => ({
          ...calendar,
          color: calendar.color ?? ('home' as const),
          subscription: await subscriptionStatus(ctx, calendar),
        })),
      ),
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    }
  },
})

export const preferences = query({
  args: { groupSlug: v.string() },
  returns: v.object({
    view: calendarViewValidator,
    hiddenCalendarIds: v.array(v.id('calendars')),
    peopleFilter: v.union(v.null(), calendarPeopleFilterValidator),
    // APP-343. Installed phones from before it ignore the field.
    overlays: overlaysValidator,
  }),
  handler: async (ctx, args) => {
    const { membership } = await requireGroupBySlug(ctx, args.groupSlug)
    return {
      view: membership.calendarView ?? 'week',
      hiddenCalendarIds: membership.hiddenCalendarIds ?? [],
      peopleFilter: membership.calendarPeopleFilter ?? null,
      overlays: resolveCalendarOverlays(membership.calendarOverlays),
    }
  },
})

/**
 * The Group's planned dinners and its tasks due on the days of
 * `[from, toExclusive)`, for the calendar's overlay (APP-343). Only what the
 * caller switched on is read: with both off this reads nothing past the
 * membership. Both reads are bounded by date indexes; tasks exist as rows
 * only on local lists, so linked lists (Todoist) are not shown.
 */
export const overlay = query({
  args: {
    groupSlug: v.string(),
    from: v.string(),
    toExclusive: v.string(),
  },
  returns: v.object({
    meals: v.array(
      v.object({
        id: v.id('plannedDinners'),
        date: v.string(),
        title: v.string(),
        recipeId: v.optional(v.id('recipes')),
      }),
    ),
    tasks: v.array(
      v.object({
        id: v.id('tasks'),
        listId: v.id('taskLists'),
        title: v.string(),
        dueDate: v.string(),
        dueTime: v.optional(v.string()), // HH:MM (APP-1259)
        done: v.boolean(),
        repeats: v.boolean(),
        // A repeating task's open occurrence, sent back with a tick (APP-2204).
        occurrence: v.optional(v.union(v.string(), v.null())),
        subtasks: v.optional(v.object({ done: v.number(), total: v.number() })),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    const { group, membership } = await requireGroupBySlug(ctx, args.groupSlug)
    const days = daysBetween(args.from, args.toExclusive)
    if (!(days > 0 && days <= MAX_WINDOW_DAYS))
      throw new ConvexError('A calendar window is 1 to 62 days')
    const overlays = resolveCalendarOverlays(membership.calendarOverlays)
    const meals = overlays.meals
      ? (
          await ctx.db
            .query('plannedDinners')
            .withIndex('by_group_date', (q) =>
              q
                .eq('groupId', group._id)
                .gte('date', args.from)
                .lt('date', args.toExclusive),
            )
            .collect()
        )
          .filter((meal) => meal.slot === 'dinner')
          .map((meal) => ({
            id: meal._id,
            date: meal.date,
            title: meal.title,
            ...(meal.recipeId ? { recipeId: meal.recipeId } : {}),
          }))
      : []
    const tasks: {
      id: Id<'tasks'>
      listId: Id<'taskLists'>
      title: string
      dueDate: string
      dueTime?: string
      done: boolean
      repeats: boolean
      occurrence?: string | null
      subtasks?: { done: number; total: number }
    }[] = []
    if (overlays.tasks) {
      const lists = await ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', group._id))
        .collect()
      const perList = await Promise.all(
        lists
          .filter((list) => list.provider === 'local')
          .map((list) =>
            ctx.db
              .query('tasks')
              .withIndex('by_list_and_due', (q) =>
                q
                  .eq('listId', list._id)
                  .gte('dueDate', args.from)
                  .lt('dueDate', args.toExclusive),
              )
              .collect(),
          ),
      )
      for (const task of perList.flat()) {
        if (!task.dueDate) continue
        const repeats = task.repeat !== undefined
        // Only an open one-off parent asks about its subtasks when ticked
        // (docs/contracts/tasks.md), so only it reads them.
        const children =
          !task.done && !repeats && !task.parentTaskId
            ? await ctx.db
                .query('tasks')
                .withIndex('by_parent', (q) => q.eq('parentTaskId', task._id))
                .collect()
            : []
        tasks.push({
          id: task._id,
          listId: task.listId,
          title: task.title,
          dueDate: task.dueDate,
          ...(task.dueTime ? { dueTime: task.dueTime } : {}),
          done: task.done,
          repeats,
          ...(repeats ? { occurrence: occurrenceOfTask(task) } : {}),
          ...(children.length > 0
            ? {
                subtasks: {
                  total: children.length,
                  done: children.filter((child) => child.done).length,
                },
              }
            : {}),
        })
      }
    }
    return { meals, tasks }
  },
})

export const listEvents = query({
  args: {
    groupSlug: v.string(),
    calendarId: v.id('calendars'),
    from: v.string(),
    toExclusive: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  returns: eventPagination,
  handler: async (ctx, args) => {
    const { doc: calendar } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    const page = await ctx.db
      .query('calendarEvents')
      .withIndex('by_calendar_date', (q) =>
        q
          .eq('calendarId', calendar._id)
          .gte('date', args.from)
          .lt('date', args.toExclusive),
      )
      .order('asc')
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(args.paginationOpts.numItems, 100),
      })
    return {
      page: page.page.map((event) =>
        normalizedEvent(event, calendar),
      ),
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    }
  },
})

/**
 * One calendar's events on the days of `[from, toExclusive)`, repeating ones
 * expanded and multi-day ones on every day they run into (APP-330, 331).
 * Clients from these issues on read this; `listEvents` stays for installed
 * phones, which see each event on its first day only.
 */
export const listOccurrences = query({
  args: {
    groupSlug: v.string(),
    calendarId: v.id('calendars'),
    from: v.string(),
    toExclusive: v.string(),
  },
  returns: v.array(eventOutput),
  handler: async (ctx, args) => {
    const { doc: calendar } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    const days = daysBetween(args.from, args.toExclusive)
    if (!(days > 0 && days <= MAX_WINDOW_DAYS))
      throw new ConvexError('A calendar window is 1 to 62 days')
    return await occurrencesIn(ctx, calendar, args.from, args.toExclusive)
  },
})

export const updateCalendar = mutation({
  args: {
    groupSlug: v.string(),
    id: v.id('calendars'),
    color: calendarColorValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { doc: calendar } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.id,
      calendarRefusal('not-found'),
    )
    await ctx.db.patch(calendar._id, { color: args.color })
    return null
  },
})

export const updateEvent = mutation({
  args: {
    groupSlug: v.string(),
    id: v.id('calendarEvents'),
    expectedRevision: v.number(),
    title: v.string(),
    calendarId: v.id('calendars'),
    date: v.string(),
    allDay: v.boolean(),
    startMinutes: nullableNumber,
    endMinutes: nullableNumber,
    assigneeIds: v.array(v.id('users')),
    location: v.union(v.null(), v.string()),
    notes: v.union(v.null(), v.string()),
    // APP-331. Absent (installed phones): the event keeps its length, moved
    // with `date`. Null: one day.
    endDate: v.optional(v.union(v.null(), v.string())),
    // APP-330. Absent: the rule stays. Null: it stops repeating.
    repeat: v.optional(v.union(v.null(), eventRepeatValidator)),
    // Which occurrence of a series was edited, by the date it fell on, and
    // what the edit is for. Absent: the series itself, as before.
    occurrenceDate: v.optional(v.string()),
    scope: v.optional(scopeValidator),
  },
  returns: v.object({ id: v.id('calendarEvents'), revision: v.number() }),
  handler: async (ctx, args) => {
    const current = await eventInGroup(ctx, args.groupSlug, args.id)
    const destination = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    requireWritable(current.calendar)
    requireWritable(destination.doc)
    const series = current.event
    // Who the reminders concerned before this edit, so somebody taken off
    // the event stops getting one (APP-333).
    const before = await reminderAudience(ctx, series)
    const previousAssignees = new Set(series.assigneeIds ?? [])
    const currentRevision = series.revision ?? 0
    if (currentRevision !== args.expectedRevision) calendarError('conflict')
    const occurrenceDate = series.repeat ? args.occurrenceDate : undefined
    if (
      occurrenceDate !== undefined &&
      !isOccurrence(series.repeat!, series.date, occurrenceDate)
    )
      calendarError('not-an-occurrence')
    // How far the edit moved the occurrence from the day it showed on: a
    // moved one's override date, not the day it fell on.
    const shown =
      occurrenceDate === undefined
        ? undefined
        : ((await exceptionAt(ctx, series._id, occurrenceDate))?.override
            ?.date ?? occurrenceDate)
    const shift = shown === undefined ? 0 : daysBetween(shown, args.date)
    const endDate =
      args.endDate === undefined
        ? series.endDate
          ? addDays(args.date, daysBetween(series.date, series.endDate))
          : null
        : args.endDate
    const repeatChanged =
      args.repeat !== undefined &&
      !sameRepeat(args.repeat, series.repeat ?? null, series.date)
    const fields = {
      ...args,
      calendarId: destination.doc._id,
      endDate,
      repeat: args.repeat === undefined ? series.repeat : args.repeat,
    }
    const scope = occurrenceDate === undefined ? 'series' : (args.scope ?? 'series')
    // One occurrence is checked on its own; a series as it is stored, below.
    if (scope === 'this') validateEventFields({ ...fields, repeat: null })
    await validateAssignees(
      ctx,
      destination.group._id,
      args.assigneeIds,
      series.assigneeIds ?? [],
    )
    const first =
      occurrenceDate !== undefined &&
      occurrencesBefore(series.repeat!, series.date, occurrenceDate) === 0

    if (scope === 'this') {
      if (destination.doc._id !== series.calendarId || repeatChanged)
        calendarError('scope-not-allowed')
      const stored = storedEventFields({ ...fields, repeat: null })
      const shownBefore = await exceptionAt(ctx, series._id, occurrenceDate!)
      await writeException(ctx, current.group._id, series, occurrenceDate!, {
        override: {
          title: stored.title,
          date: stored.date,
          // Its own last day, even the first: one day of a multi-day series
          // stays one day.
          endDate: stored.endDate ?? stored.date,
          allDay: stored.allDay,
          startMinutes: stored.startMinutes,
          endMinutes: stored.endMinutes,
          location: stored.location ?? '',
          notes: stored.notes ?? '',
          assigneeIds: stored.assigneeIds,
        },
      })
      const revision = currentRevision + 1
      await ctx.db.patch(series._id, { revision })
      await afterEventWrite(ctx, current.group._id, current.user._id, series._id, {
        before,
        // The occurrence's own people, if it had them, else the series'.
        previousAssignees: new Set(
          shownBefore?.override?.assigneeIds ?? previousAssignees,
        ),
        assignees: stored.assigneeIds,
        occurrenceDate,
      })
      return { id: series._id, revision }
    }

    // A moved series keeps falling on the days it had, that much later, and
    // its exceptions move with it.
    const rekey = shift !== 0 && !repeatChanged

    if (scope === 'following' && !first) {
      const start = addDays(occurrenceDate!, shift)
      const next = storedEventFields({
        ...fields,
        date: start,
        endDate: endDate ? addDays(start, daysBetween(args.date, endDate)) : null,
      })
      if (fields.repeat && !next.repeat) calendarError('invalidRepeat')
      const split = splitRepeat(
        series.repeat!,
        series.date,
        occurrenceDate!,
        repeatChanged && next.repeat ? next.repeat : series.repeat!,
      )
      const after = rekey
        ? shiftedRepeat(split.after, occurrenceDate!, start)
        : split.after
      validateEventFields({
        ...fields,
        date: start,
        endDate: next.endDate ?? null,
        repeat: next.repeat ? after : null,
      })
      await ctx.db.patch(series._id, {
        repeat: split.before,
        revision: currentRevision + 1,
      })
      const id = await ctx.db.insert('calendarEvents', {
        ...next,
        repeat: next.repeat ? after : undefined,
        revision: 0,
        createdBy: current.user._id,
      })
      // The later exceptions belong to the new series now; the edited one is
      // what the new series starts as, so its own exception goes.
      for (const exception of await exceptionsOf(ctx, series._id)) {
        if (exception.occurrenceDate < occurrenceDate!) continue
        if (exception.occurrenceDate === occurrenceDate)
          await ctx.db.delete(exception._id)
        else
          await ctx.db.patch(exception._id, {
            eventId: id,
            ...(rekey ? shiftedException(exception, shift) : {}),
          })
      }
      await copyEventReminders(ctx, series._id, id)
      await afterEventWrite(ctx, current.group._id, current.user._id, series._id, {
        before,
        previousAssignees,
        assignees: [],
      })
      await afterEventWrite(ctx, current.group._id, current.user._id, id, {
        before,
        previousAssignees,
        assignees: next.assigneeIds,
      })
      return { id, revision: 0 }
    }

    // The whole series (or a single event). An occurrence's edit moves the
    // series by as many days as it moved that occurrence, and keeps the
    // exceptions (gather#227 is open on whether a series edit should drop
    // them; this keeps them).
    const date =
      occurrenceDate === undefined ? args.date : addDays(series.date, shift)
    const seriesFields = {
      ...fields,
      date,
      endDate: endDate ? addDays(date, daysBetween(args.date, endDate)) : null,
      repeat:
        shift !== 0 && !repeatChanged && series.repeat
          ? shiftedRepeat(series.repeat, series.date, date)
          : fields.repeat,
    }
    validateEventFields(seriesFields)
    const patch = storedEventFields(seriesFields)
    if (seriesFields.repeat && !patch.repeat) calendarError('invalidRepeat')
    const unchanged =
      current.event.calendarId === patch.calendarId &&
      current.event.title === patch.title &&
      current.event.date === patch.date &&
      current.event.endDate === patch.endDate &&
      (current.event.allDay ??
        (current.event.startMinutes === undefined &&
          current.event.endMinutes === undefined)) === patch.allDay &&
      current.event.startMinutes === patch.startMinutes &&
      current.event.endMinutes === patch.endMinutes &&
      JSON.stringify(current.event.assigneeIds ?? []) ===
        JSON.stringify(patch.assigneeIds) &&
      (current.event.location ?? '') === (patch.location ?? '') &&
      (current.event.notes ?? '') === (patch.notes ?? '') &&
      JSON.stringify(current.event.repeat ?? null) ===
        JSON.stringify(patch.repeat ?? null)
    const revision = unchanged ? currentRevision : currentRevision + 1
    if (!unchanged)
      await ctx.db.patch(current.event._id, { ...patch, revision })
    if (rekey && series.repeat)
      for (const exception of await exceptionsOf(ctx, series._id))
        await ctx.db.patch(exception._id, shiftedException(exception, shift))
    await afterEventWrite(ctx, current.group._id, current.user._id, series._id, {
      before,
      previousAssignees,
      assignees: patch.assigneeIds,
    })
    return { id: current.event._id, revision }
  },
})

/**
 * What follows every write to an event (APP-333): the reminders of everybody
 * it concerned before or concerns now are queued again, and each person put
 * on it by somebody else is told, once.
 */
async function afterEventWrite(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  by: Id<'users'>,
  eventId: Id<'calendarEvents'>,
  {
    before,
    previousAssignees,
    assignees,
    occurrenceDate,
  }: {
    before: readonly Id<'users'>[]
    previousAssignees: ReadonlySet<Id<'users'>>
    assignees: readonly Id<'users'>[]
    /** Set when one occurrence was written, so the notice names that day. */
    occurrenceDate?: string
  },
) {
  await syncEventReminders(ctx, eventId, before)
  const added = assignees.filter(
    (id) => id !== by && !previousAssignees.has(id),
  )
  if (added.length > 0)
    await notify(
      ctx,
      added,
      {
        kind: 'eventAssignment',
        groupId,
        target: { type: 'event', id: eventId, occurrenceDate },
      },
      { by },
    )
}

/** Whether `next` is the stored rule, whatever order its keys came in. */
function sameRepeat(
  next: EventRepeat | null,
  stored: EventRepeat | null,
  start: string,
) {
  const normalized = next ? normalizeEventRepeat(next, start) : null
  return canonical(normalized) === canonical(stored)
}

const canonical = (value: unknown) =>
  JSON.stringify(value, (_, each) =>
    each && typeof each === 'object' && !Array.isArray(each)
      ? Object.fromEntries(
          Object.entries(each).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : each,
  )

/** An exception moved with its series, by `days`. */
function shiftedException(exception: Doc<'calendarEventExceptions'>, days: number) {
  const override = exception.override
  return {
    occurrenceDate: addDays(exception.occurrenceDate, days),
    override: override && {
      ...override,
      date: override.date && addDays(override.date, days),
      endDate: override.endDate && addDays(override.endDate, days),
    },
  }
}

/**
 * A rule moved with its series: weekly days and a monthly day follow the
 * start by as many days as it moved, so the series keeps falling on the
 * occurrences it had, a few days later.
 */
function shiftedRepeat(
  repeat: EventRepeat,
  from: string,
  to: string,
): EventRepeat {
  const days = daysBetween(from, to)
  // Its last day moves too, so the last occurrence is kept.
  const ends =
    'until' in repeat.ends
      ? { until: addDays(repeat.ends.until, days) }
      : repeat.ends
  return { ...shiftedDays(repeat, from, to, days), ends }
}

function shiftedDays(
  repeat: EventRepeat,
  from: string,
  to: string,
  days: number,
): EventRepeat {
  if (repeat.unit === 'week' && repeat.weekdays)
    return {
      ...repeat,
      weekdays: repeat.weekdays.map(
        (day) => ((((day - 1 + days) % 7) + 7) % 7) + 1,
      ),
    }
  if (
    repeat.unit === 'month' &&
    repeat.monthRule &&
    'day' in repeat.monthRule &&
    repeat.monthRule.day === Number(from.slice(8))
  )
    return { ...repeat, monthRule: { day: Number(to.slice(8)) } }
  if (repeat.unit === 'month' && repeat.monthRule && 'nth' in repeat.monthRule)
    return {
      ...repeat,
      monthRule: { ...repeat.monthRule, weekday: isoWeekday(to) },
    }
  return repeat
}

/** One occurrence's exception, written over whatever it had. */
async function writeException(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  series: Doc<'calendarEvents'>,
  occurrenceDate: string,
  value: Pick<Doc<'calendarEventExceptions'>, 'cancelled' | 'override'>,
) {
  const existing = await exceptionAt(ctx, series._id, occurrenceDate)
  if (existing) await ctx.db.replace(existing._id, {
    groupId,
    eventId: series._id,
    occurrenceDate,
    ...value,
  })
  else
    await ctx.db.insert('calendarEventExceptions', {
      groupId,
      eventId: series._id,
      occurrenceDate,
      ...value,
    })
}

/** Delete an event and every exception of it. */
async function deleteEvent(ctx: MutationCtx, id: Id<'calendarEvents'>) {
  const event = await ctx.db.get(id)
  if (event) await dropEventReminders(ctx, event)
  for (const exception of await exceptionsOf(ctx, id))
    await ctx.db.delete(exception._id)
  await ctx.db.delete(id)
}

export const setPreferences = mutation({
  args: {
    groupSlug: v.string(),
    view: v.optional(calendarViewValidator),
    peopleFilter: v.optional(v.union(v.null(), calendarPeopleFilterValidator)),
    // APP-343: either switch alone; the other keeps what it was.
    overlays: v.optional(
      v.object({ meals: v.optional(v.boolean()), tasks: v.optional(v.boolean()) }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { group, membership } = await requireGroupBySlug(ctx, args.groupSlug)
    if (args.peopleFilter) {
      const members = await currentGroupMembers(ctx, group._id)
      const allowed = new Set(members.map(({ user: member }) => member._id))
      if (args.peopleFilter.userIds.some((id) => !allowed.has(id)))
        calendarError('person-not-member')
    }
    const patch: {
      calendarView?: 'month' | 'week' | 'agenda'
      calendarPeopleFilter?: {
        userIds: Id<'users'>[]
        includeUnassigned: boolean
      }
      calendarOverlays?: { meals: boolean; tasks: boolean }
    } = {}
    if (args.view !== undefined) patch.calendarView = args.view
    if (args.overlays !== undefined) {
      const current = resolveCalendarOverlays(membership.calendarOverlays)
      patch.calendarOverlays = {
        meals: args.overlays.meals ?? current.meals,
        tasks: args.overlays.tasks ?? current.tasks,
      }
    }
    if (args.peopleFilter !== undefined)
      patch.calendarPeopleFilter = args.peopleFilter ?? undefined
    if (Object.keys(patch).length > 0) await ctx.db.patch(membership._id, patch)
    return null
  },
})

export const addCalendar = mutation({
  args: {
    groupSlug: v.string(),
    name: v.string(),
    color: v.optional(calendarColorValidator),
  },
  returns: v.id('calendars'),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const name = args.name.trim()
    if (!name) throw new ConvexError('Calendar name required')
    const existing = await ctx.db
      .query('calendars')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    const counts = new Map(CALENDAR_COLORS.map((color) => [color, 0]))
    for (const calendar of existing) {
      const color = calendar.color ?? 'home'
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
    const defaultColor = CALENDAR_COLORS.reduce(
      (chosen, color) =>
        counts.get(color)! < counts.get(chosen)! ? color : chosen,
      CALENDAR_COLORS[0],
    )
    return await ctx.db.insert('calendars', {
      groupId: group._id,
      name,
      source: 'local',
      createdBy: user._id,
      color: args.color ?? defaultColor,
    })
  },
})

export const removeCalendar = mutation({
  args: { groupSlug: v.string(), id: v.id('calendars') },
  handler: async (ctx, args) => {
    const { doc: calendar } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.id,
      calendarRefusal('not-found'),
    )
    // A subscription's link goes with it (APP-332); a refresh under way finds
    // no calendar and writes nothing.
    const feed = await ctx.db
      .query('calendarFeeds')
      .withIndex('by_calendar', (q) => q.eq('calendarId', calendar._id))
      .unique()
    if (feed) await ctx.db.delete(feed._id)
    // The events go after it, a page at a time (APP-878).
    await ctx.db.delete(calendar._id)
    await purgeChildrenPage(ctx, { table: 'calendars', id: calendar._id }, [])
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_group', (q) => q.eq('groupId', calendar.groupId))
      .collect()
    await Promise.all(
      memberships.map((membership) =>
        ctx.db.patch(membership._id, {
          hiddenCalendarIds: (membership.hiddenCalendarIds ?? []).filter(
            (id) => id !== calendar._id,
          ),
        }),
      ),
    )
  },
})

export const addCalendarEvent = mutation({
  args: {
    groupSlug: v.string(),
    calendarId: v.id('calendars'),
    title: v.string(),
    date: v.string(),
    startMinutes: v.optional(v.number()),
    endMinutes: v.optional(v.number()),
    allDay: v.optional(v.boolean()),
    assigneeIds: v.optional(v.array(v.id('users'))),
    location: v.optional(v.string()),
    notes: v.optional(v.string()),
    endDate: v.optional(v.string()),
    repeat: v.optional(eventRepeatValidator),
    idempotencyKey: idempotencyKeyValidator,
  },
  handler: async (ctx, args) => {
    const { doc: calendar, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    requireWritable(calendar)
    const fields = {
      calendarId: calendar._id,
      title: args.title,
      date: args.date,
      allDay:
        args.allDay ??
        (args.startMinutes === undefined && args.endMinutes === undefined),
      startMinutes: args.startMinutes ?? null,
      endMinutes: args.endMinutes ?? null,
      assigneeIds: args.assigneeIds ?? [],
      location: args.location ?? null,
      notes: args.notes ?? null,
      endDate: args.endDate ?? null,
      repeat: args.repeat ?? null,
    }
    validateEventFields(fields)
    await validateAssignees(ctx, calendar.groupId, fields.assigneeIds)
    return await createOnce(
      ctx,
      user._id,
      'calendarEvents',
      args.idempotencyKey,
      async () => {
        const stored = storedEventFields(fields)
        const id = await ctx.db.insert('calendarEvents', {
          ...stored,
          revision: 0,
          createdBy: user._id,
        })
        await afterEventWrite(ctx, calendar.groupId, user._id, id, {
          before: [],
          previousAssignees: new Set(),
          assignees: stored.assigneeIds,
        })
        return id
      },
    )
  },
})

/** One event's own destination, including when Search opened it cold. */
export const getCalendarEvent = query({
  args: {
    groupSlug: v.string(),
    id: v.id('calendarEvents'),
    // One occurrence of a repeating event, by the date it fell on (APP-330).
    occurrenceDate: v.optional(v.string()),
  },
  returns: v.union(v.null(), eventOutput),
  handler: async (ctx, args) => {
    await requireGroupBySlug(ctx, args.groupSlug)
    const event = await ctx.db.get(args.id)
    if (!event) return null
    const { doc: calendar } = await requireInGroup(
      ctx,
      args.groupSlug,
      event.calendarId,
      calendarRefusal('not-found'),
    )
    if (event.repeat && args.occurrenceDate)
      return await occurrenceOf(ctx, event, calendar, args.occurrenceDate)
    return normalizedEvent(event, calendar)
  },
})

export const removeCalendarEvent = mutation({
  args: {
    groupSlug: v.string(),
    id: v.id('calendarEvents'),
    // APP-330: one occurrence of a series, and what the delete is for.
    // Absent: the event, every occurrence with it.
    occurrenceDate: v.optional(v.string()),
    scope: v.optional(scopeValidator),
  },
  handler: async (ctx, args) => {
    const { event, group, calendar } = await eventInGroup(
      ctx,
      args.groupSlug,
      args.id,
    )
    requireWritable(calendar)
    const occurrenceDate = event.repeat ? args.occurrenceDate : undefined
    const scope = occurrenceDate === undefined ? 'series' : (args.scope ?? 'series')
    if (scope === 'series') return await deleteEvent(ctx, event._id)
    if (!isOccurrence(event.repeat!, event.date, occurrenceDate!))
      calendarError('not-an-occurrence')
    const revision = (event.revision ?? 0) + 1
    const before = await reminderAudience(ctx, event)
    if (scope === 'this') {
      await writeException(ctx, group._id, event, occurrenceDate!, {
        cancelled: true,
      })
      await ctx.db.patch(event._id, { revision })
      await syncEventReminders(ctx, event._id, before)
      return
    }
    if (occurrencesBefore(event.repeat!, event.date, occurrenceDate!) === 0)
      return await deleteEvent(ctx, event._id)
    await ctx.db.patch(event._id, {
      repeat: splitRepeat(event.repeat!, event.date, occurrenceDate!).before,
      revision,
    })
    for (const exception of await exceptionsOf(ctx, event._id))
      if (exception.occurrenceDate >= occurrenceDate!)
        await ctx.db.delete(exception._id)
    await syncEventReminders(ctx, event._id, before)
  },
})

export const setCalendarVisibility = mutation({
  args: {
    groupSlug: v.string(),
    calendarId: v.id('calendars'),
    visible: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { doc: calendar, membership } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    const hidden = new Set(membership.hiddenCalendarIds ?? [])
    if (args.visible) hidden.delete(calendar._id)
    else hidden.add(calendar._id)
    await ctx.db.patch(membership._id, { hiddenCalendarIds: [...hidden] })
  },
})

/** What a Member sees of a subscription: its status and the end of its link. */
async function subscriptionStatus(ctx: QueryCtx, calendar: Doc<'calendars'>) {
  if (calendar.source !== 'subscription') return undefined
  const feed = await ctx.db
    .query('calendarFeeds')
    .withIndex('by_calendar', (q) => q.eq('calendarId', calendar._id))
    .unique()
  return {
    eventCount: calendar.subscription?.eventCount ?? 0,
    lastSyncedAt: calendar.subscription?.lastSyncedAt,
    lastError: calendar.subscription?.lastError,
    feedHint: feed ? feedHint(feed.url) : '',
  }
}

/**
 * The caller's own reminder for an event (APP-333): what they chose for it,
 * or null for their default, and that default. Any Member may read and set
 * one, on any calendar, a read-only one included.
 */
export const reminder = query({
  args: { groupSlug: v.string(), eventId: v.id('calendarEvents') },
  returns: v.union(
    v.null(),
    v.object({
      setting: v.union(v.null(), eventReminderSettingValidator),
      personDefault: eventReminderSettingValidator,
      /** On the event, so the default reminds them; else only a choice does. */
      assigned: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    // Gone, like `getCalendarEvent`: the screen shows that, not an error.
    if (!(await ctx.db.get(args.eventId))) return null
    const { event, user } = await eventInGroup(ctx, args.groupSlug, args.eventId)
    const row = await reminderRowOf(ctx, event._id, user._id)
    // On the series, or on an occurrence of it: the default reminds them there.
    const assigned =
      (event.assigneeIds ?? []).includes(user._id) ||
      (!!event.repeat &&
        (await exceptionsOf(ctx, event._id)).some((exception) =>
          exception.override?.assigneeIds?.includes(user._id),
        ))
    return {
      setting: row?.minutes ?? null,
      personDefault: user.eventReminderDefault ?? DEFAULT_EVENT_REMINDER,
      assigned,
    }
  },
})

/**
 * Set the caller's own reminder for an event: minutes before it, `off`, or
 * null to follow their default again. Only theirs: nobody else's reminder
 * changes, and the event itself is not written.
 */
export const setReminder = mutation({
  args: {
    groupSlug: v.string(),
    eventId: v.id('calendarEvents'),
    minutes: v.union(v.null(), eventReminderSettingValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { event, user } = await eventInGroup(ctx, args.groupSlug, args.eventId)
    if (args.minutes !== null && !isEventReminderSetting(args.minutes))
      throw new ConvexError('That is not a reminder')
    const row = await reminderRowOf(ctx, event._id, user._id)
    if (args.minutes === null) {
      if (row) await ctx.db.delete(row._id)
    } else if (row) await ctx.db.patch(row._id, { minutes: args.minutes })
    else
      await ctx.db.insert('calendarEventReminders', {
        eventId: event._id,
        userId: user._id,
        minutes: args.minutes,
      })
    await syncEventReminder(ctx, event._id, user._id)
    return null
  },
})
