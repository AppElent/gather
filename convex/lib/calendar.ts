import {
  CALENDAR_COLORS,
  CALENDAR_FEED_ERRORS,
  CALENDAR_VIEWS,
  type CalendarColor,
  type CalendarEvent,
  type CalendarOccurrenceException,
  expandCalendarEvent,
  hasCalendarErrors,
  MAX_EVENT_SPAN_DAYS,
  normalizeCalendarEvent,
  timesOnDate,
  validateCalendarFields,
} from '@gather/core/calendar'
import { addDays, compareIsoDates } from '@gather/core/civil-date'
import {
  EVENT_REPEAT_UNITS,
  type EventRepeat,
  isOccurrence,
  normalizeEventRepeat,
} from '@gather/core/event-repeat'
import { type CalendarRefusalCode, calendarRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { requireInGroup } from './groupAccess'
import { literals } from './validators'

export const calendarColorValidator = literals(CALENDAR_COLORS)

export const calendarViewValidator = literals(CALENDAR_VIEWS)

/**
 * How an event repeats, as `@gather/core/event-repeat` defines it. The shape
 * only: ranges are `validateEventRepeat`'s, and a stored rule is the
 * normalized one.
 */
export const eventRepeatValidator = v.object({
  unit: literals(EVENT_REPEAT_UNITS),
  every: v.number(),
  weekdays: v.optional(v.array(v.number())),
  monthRule: v.optional(
    v.union(
      v.object({ day: v.number() }),
      v.object({
        nth: v.union(
          v.literal(1),
          v.literal(2),
          v.literal(3),
          v.literal(4),
          v.literal(-1),
        ),
        weekday: v.number(),
      }),
      v.object({ last: v.literal(true) }),
    ),
  ),
  ends: v.union(
    v.object({ never: v.literal(true) }),
    v.object({ until: v.string() }),
    v.object({ count: v.number() }),
  ),
})

/**
 * What one occurrence looks like where it differs from its series. A "this
 * event only" edit stores every field, so a later series edit changes none of
 * them (the exception survives, gather#227); `allDay` with the times, so one
 * occurrence can become all-day.
 */
export const calendarOverrideValidator = v.object({
  title: v.optional(v.string()),
  date: v.optional(v.string()),
  endDate: v.optional(v.string()),
  allDay: v.optional(v.boolean()),
  startMinutes: v.optional(v.number()),
  endMinutes: v.optional(v.number()),
  location: v.optional(v.string()),
  notes: v.optional(v.string()),
  assigneeIds: v.optional(v.array(v.id('users'))),
})

/** A subscription's last refresh (APP-332), on its `calendars` row. */
export const calendarSubscriptionValidator = v.object({
  lastSyncedAt: v.optional(v.number()),
  lastError: v.optional(literals(CALENDAR_FEED_ERRORS)),
  eventCount: v.number(),
})

/**
 * A subscribed calendar's events come from its feed alone (APP-332): no door
 * adds, edits, moves or deletes one, the agents' included.
 */
export function requireWritable(calendar: Doc<'calendars'>) {
  if (calendar.source === 'subscription') calendarError('read-only')
}

export const calendarPeopleFilterValidator = v.object({
  userIds: v.array(v.id('users')),
  includeUnassigned: v.boolean(),
})

export function calendarError(code: CalendarRefusalCode): never {
  throw new ConvexError(calendarRefusal(code))
}

export async function eventInGroup(
  ctx: QueryCtx,
  groupSlug: string,
  eventId: Id<'calendarEvents'>,
) {
  const event = await ctx.db.get(eventId)
  if (!event) calendarError('deleted')
  const { group, user, membership, doc: calendar } = await requireInGroup(
    ctx,
    groupSlug,
    event.calendarId,
    calendarRefusal('not-found'),
  )
  return { group, user, membership, calendar, event }
}

export async function currentGroupMembers(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
) {
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  const rows = await Promise.all(
    memberships.map(async (membership) => ({
      membership,
      user: await ctx.db.get(membership.userId),
    })),
  )
  return rows.filter(
    (row): row is { membership: Doc<'memberships'>; user: Doc<'users'> } =>
      row.user !== null,
  )
}

export async function validateAssignees(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  ids: readonly Id<'users'>[],
  allowedLegacyIds: readonly Id<'users'>[] = [],
) {
  const members = await currentGroupMembers(ctx, groupId)
  const memberIds = new Set(members.map(({ user }) => user._id))
  const legacy = new Set(allowedLegacyIds)
  for (const id of ids)
    if (!memberIds.has(id) && !legacy.has(id))
      calendarError('assignee-not-member')
}

interface EventFields {
  title: string
  date: string
  endDate?: string | null
  allDay: boolean
  startMinutes: number | null
  endMinutes: number | null
  assigneeIds: readonly Id<'users'>[]
  location: string | null
  notes: string | null
  repeat?: EventRepeat | null
}

export function validateEventFields(
  args: EventFields & { calendarId: Id<'calendars'> | null },
) {
  const errors = validateCalendarFields(args)
  if (hasCalendarErrors(errors)) calendarError(Object.values(errors)[0])
}

/** What a validated event is stored as, whichever door it came through. */
export function storedEventFields(
  args: EventFields & { calendarId: Id<'calendars'> },
) {
  const endDate =
    args.endDate && args.endDate !== args.date ? args.endDate : undefined
  return {
    calendarId: args.calendarId,
    title: args.title.trim(),
    date: args.date,
    endDate,
    allDay: args.allDay,
    startMinutes: args.allDay ? undefined : (args.startMinutes ?? undefined),
    endMinutes: args.allDay ? undefined : (args.endMinutes ?? undefined),
    assigneeIds: [...new Set(args.assigneeIds)],
    location: args.location?.trim() || undefined,
    notes: args.notes?.trim() || undefined,
    repeat: args.repeat
      ? (normalizeEventRepeat(args.repeat, args.date) ?? undefined)
      : undefined,
  }
}

export type NormalizedEvent = Omit<
  CalendarEvent,
  'calendarId' | 'assigneeIds' | 'calendarName' | 'eventId'
> & {
  _id: Id<'calendarEvents'>
  eventId: Id<'calendarEvents'>
  calendarId: Id<'calendars'>
  assigneeIds: Id<'users'>[]
  calendarName: string
}

export function normalizedEvent(
  event: Doc<'calendarEvents'>,
  calendar: Doc<'calendars'>,
): NormalizedEvent {
  return {
    ...normalizeCalendarEvent({
      id: event._id,
      calendarId: calendar._id,
      calendarName: calendar.name,
      color: calendar.color as CalendarColor | undefined,
      title: event.title,
      date: event.date,
      endDate: event.endDate,
      startMinutes: event.startMinutes,
      endMinutes: event.endMinutes,
      allDay: event.allDay,
      assigneeIds: event.assigneeIds,
      location: event.location,
      notes: event.notes,
      revision: event.revision,
      repeat: event.repeat,
      readOnly: calendar.source === 'subscription' ? true : undefined,
    }),
    _id: event._id,
    eventId: event._id,
    calendarId: calendar._id,
    assigneeIds: [...new Set(event.assigneeIds ?? [])],
    calendarName: calendar.name,
  }
}

export async function exceptionsOf(
  ctx: QueryCtx,
  eventId: Id<'calendarEvents'>,
): Promise<Doc<'calendarEventExceptions'>[]> {
  return await ctx.db
    .query('calendarEventExceptions')
    .withIndex('by_event_date', (q) => q.eq('eventId', eventId))
    .take(MAX_EXCEPTIONS)
}

/** More than a series of ten years of weekly changes needs. */
const MAX_EXCEPTIONS = 1000

export function asException(
  doc: Doc<'calendarEventExceptions'>,
): CalendarOccurrenceException {
  return {
    occurrenceDate: doc.occurrenceDate,
    cancelled: doc.cancelled,
    override: doc.override,
  }
}

/** One stored event's occurrences on the days of `[from, toExclusive)`. */
export async function expandStoredEvent(
  ctx: QueryCtx,
  event: Doc<'calendarEvents'>,
  calendar: Doc<'calendars'>,
  from: string,
  toExclusive: string,
): Promise<NormalizedEvent[]> {
  const base = normalizedEvent(event, calendar)
  const exceptions = event.repeat
    ? (await exceptionsOf(ctx, event._id)).map(asException)
    : []
  return expandCalendarEvent(base, exceptions, from, toExclusive).map(
    (occurrence) => ({
      ...occurrence,
      assigneeIds: [...new Set(occurrence.assigneeIds)] as Id<'users'>[],
    }),
  )
}

/** Repeating series a calendar may hold before a window stops reading them. */
const MAX_SERIES = 500

/**
 * A calendar's occurrences on the days of `[from, toExclusive)`, worked out
 * here so no client expands a rule (APP-330). Three index reads: events that
 * start in the window, multi-day ones that run into it (their last day is in
 * reach), and every repeating series.
 */
export async function occurrencesIn(
  ctx: QueryCtx,
  calendar: Doc<'calendars'>,
  from: string,
  toExclusive: string,
): Promise<NormalizedEvent[]> {
  const [starting, running, series] = await Promise.all([
    ctx.db
      .query('calendarEvents')
      .withIndex('by_calendar_date', (q) =>
        q
          .eq('calendarId', calendar._id)
          .gte('date', from)
          .lt('date', toExclusive),
      )
      .collect(),
    ctx.db
      .query('calendarEvents')
      .withIndex('by_calendar_end', (q) =>
        q
          .eq('calendarId', calendar._id)
          .gte('endDate', from)
          .lt('endDate', addDays(toExclusive, MAX_EVENT_SPAN_DAYS + 1)),
      )
      .collect(),
    ctx.db
      .query('calendarEvents')
      .withIndex('by_calendar_repeat', (q) =>
        q.eq('calendarId', calendar._id).gte('repeat.unit', 'day'),
      )
      .take(MAX_SERIES),
  ])
  const seen = new Set<string>()
  const rows = [...starting, ...running, ...series].filter((event) => {
    if (seen.has(event._id)) return false
    seen.add(event._id)
    return compareIsoDates(event.date, toExclusive) < 0
  })
  const expanded = await Promise.all(
    rows.map((event) =>
      expandStoredEvent(ctx, event, calendar, from, toExclusive),
    ),
  )
  return expanded.flat()
}

/**
 * The occurrence of a series that originally fell on `occurrenceDate`, as it
 * is now; null when the series does not fall there or it was cancelled.
 */
export async function occurrenceOf(
  ctx: QueryCtx,
  event: Doc<'calendarEvents'>,
  calendar: Doc<'calendars'>,
  occurrenceDate: string,
): Promise<NormalizedEvent | null> {
  if (!event.repeat || !isOccurrence(event.repeat, event.date, occurrenceDate))
    return null
  const exception = await exceptionAt(ctx, event._id, occurrenceDate)
  const [occurrence] = expandCalendarEvent(
    normalizedEvent(event, calendar),
    exception ? [asException(exception)] : [],
    exception?.override?.date ?? occurrenceDate,
    addDays(exception?.override?.date ?? occurrenceDate, 1),
  ).filter((each) => each.occurrenceDate === occurrenceDate)
  return occurrence ?? null
}

/**
 * An occurrence's times on one of its days, for the meal planner and the
 * watch. A start without an end reads as all-day in the calendar, but both
 * have always shown it from its start, on its own day.
 */
export function clockOnDate(event: CalendarEvent, date: string) {
  if (event.startMinutes !== undefined && event.endMinutes === undefined)
    return { startMinutes: event.startMinutes, endMinutes: undefined }
  return timesOnDate(event, date)
}

export async function exceptionAt(
  ctx: QueryCtx,
  eventId: Id<'calendarEvents'>,
  occurrenceDate: string,
) {
  return await ctx.db
    .query('calendarEventExceptions')
    .withIndex('by_event_date', (q) =>
      q.eq('eventId', eventId).eq('occurrenceDate', occurrenceDate),
    )
    .unique()
}
