import { addDays } from '@gather/core/civil-date'
import type { EventRepeat } from '@gather/core/event-repeat'
import { z } from 'zod'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import {
  asId,
  defineTool,
  groupSlug,
  publicDoc,
  type ToolContext,
  ToolInputError,
} from './define'
import {
  clockOf,
  clockTime,
  day,
  groupId,
  idempotencyKey,
  minutesOf,
} from './shared'

const NOT_FOUND = 'Calendar or event not found.'
/** The longest range list_events reads, so one call stays one answer. */
const MAX_RANGE_DAYS = 92
const MAX_EVENTS = 500

export type Event = {
  _id: string
  id: string
  calendarId: string
  calendarName: string
  title: string
  date: string
  endDate?: string
  allDay: boolean
  startMinutes?: number
  endMinutes?: number
  location: string
  notes: string
  repeat?: EventRepeat
  occurrenceDate?: string
}

/** The longest window one `listOccurrences` read covers. */
const WINDOW_DAYS = 62

/** How an event repeats, as tools take and return it (APP-330). */
const repeatRule = z
  .object({
    unit: z.enum(['day', 'week', 'month', 'year']),
    every: z.number().int().min(1).max(99).default(1),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .optional()
      .describe('Weekly only: Monday 1 to Sunday 7; the start\'s weekday if left out'),
    monthRule: z
      .union([
        z.object({ day: z.number().int().min(1).max(31) }),
        z.object({
          nth: z.union([
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
            z.literal(-1),
          ]),
          weekday: z.number().int().min(1).max(7),
        }),
        z.object({ last: z.literal(true) }),
      ])
      .optional()
      .describe(
        'Monthly only: on day N (months without it are skipped), on the nth weekday (-1 the last), or on the last day. The start\'s day if left out.',
      ),
    until: day.optional().describe('Last day it may fall on, inclusive'),
    count: z.number().int().min(1).max(999).optional().describe('How many times'),
  })
  .describe('How the event repeats. Without until or count it repeats forever.')

function storedRepeat(
  rule: z.infer<typeof repeatRule>,
  date: string,
): EventRepeat {
  if (rule.until && rule.count)
    throw new ToolInputError('Give until or count, not both.')
  const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
  return {
    unit: rule.unit,
    every: rule.every,
    ...(rule.unit === 'week' ? { weekdays: rule.weekdays ?? [weekday] } : {}),
    ...(rule.unit === 'month' && rule.monthRule
      ? { monthRule: rule.monthRule }
      : {}),
    ends: rule.until
      ? { until: rule.until }
      : rule.count
        ? { count: rule.count }
        : { never: true },
  }
}

function publicRepeat(repeat: EventRepeat | undefined) {
  if (!repeat) return undefined
  return publicDoc({
    unit: repeat.unit,
    every: repeat.every,
    weekdays: repeat.weekdays,
    monthRule: repeat.monthRule,
    until: 'until' in repeat.ends ? repeat.ends.until : undefined,
    count: 'count' in repeat.ends ? repeat.ends.count : undefined,
  })
}

/** An event as tools return it: times as HH:MM, empty text left out. */
function publicEvent(event: Event) {
  return publicDoc({
    _id: event._id,
    calendarId: event.calendarId,
    calendar: event.calendarName,
    title: event.title,
    date: event.date,
    endDate: event.endDate,
    allDay: event.allDay,
    start: event.allDay ? undefined : clockOf(event.startMinutes),
    end: event.allDay ? undefined : clockOf(event.endMinutes),
    location: event.location || undefined,
    notes: event.notes || undefined,
    repeat: publicRepeat(event.repeat),
    occurrenceDate: event.occurrenceDate,
  })
}

function daysBetween(from: string, to: string) {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5
}

export async function calendarsOf(context: ToolContext, slug: string) {
  const page = await context.backend.query(api.calendar.listCalendars, {
    groupSlug: slug,
    paginationOpts: { numItems: 100, cursor: null },
  })
  return page.page
}

/**
 * One calendar's events on the days of `[from, toExclusive)`, repeating ones
 * expanded and multi-day ones that run into the range included, read a window
 * at a time.
 */
export async function eventsOf(
  context: ToolContext,
  slug: string,
  calendarId: Id<'calendars'>,
  from: string,
  toExclusive: string,
  room: number,
) {
  const byId = new Map<string, Event>()
  for (
    let start = from;
    start < toExclusive && byId.size < room;
    start = shiftDay(start, WINDOW_DAYS)
  ) {
    const end = shiftDay(start, WINDOW_DAYS)
    const page: Event[] = await context.backend.query(
      api.calendar.listOccurrences,
      {
        groupSlug: slug,
        calendarId,
        from: start,
        toExclusive: end < toExclusive ? end : toExclusive,
      },
    )
    for (const event of page) byId.set(event.id, event)
  }
  return [...byId.values()].slice(0, room)
}

function shiftDay(date: string, days: number) {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

export const calendarTools = [
  defineTool({
    name: 'list_calendars',
    title: 'List calendars',
    description: "List a Group's calendars.",
    access: 'read',
    input: { groupId },
    async run({ groupId }, context) {
      const calendars = await calendarsOf(
        context,
        await groupSlug(context, groupId),
      )
      return {
        calendars: calendars.map((c) =>
          publicDoc({ _id: c._id, name: c.name, color: c.color }),
        ),
      }
    },
  }),
  defineTool({
    name: 'list_events',
    title: 'List events',
    description: `List a Group's calendar events from one day up to, not including, another, at most ${MAX_RANGE_DAYS} days apart. Leave calendarId out for every calendar. Times are local HH:MM. A repeating event is listed once per occurrence, each with its occurrenceDate; a multi-day event (endDate) is listed when any of its days is in the range.`,
    access: 'read',
    input: {
      groupId,
      from: day,
      to: day.describe('First day not included, YYYY-MM-DD'),
      calendarId: z.string().min(1).optional(),
    },
    async run({ groupId, from, to, calendarId }, context) {
      const span = daysBetween(from, to)
      if (!(span > 0 && span <= MAX_RANGE_DAYS))
        throw new ToolInputError(
          `to must be after from and at most ${MAX_RANGE_DAYS} days later.`,
        )
      const slug = await groupSlug(context, groupId)
      const calendarIds = calendarId
        ? [asId<'calendars'>(calendarId)]
        : (await calendarsOf(context, slug)).map((c) => c._id)
      const events: Event[] = []
      for (const id of calendarIds) {
        const room = MAX_EVENTS - events.length
        if (room <= 0) break
        events.push(...(await eventsOf(context, slug, id, from, to, room)))
      }
      events.sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          (a.startMinutes ?? -1) - (b.startMinutes ?? -1),
      )
      return {
        events: events.map(publicEvent),
        truncated: events.length >= MAX_EVENTS,
      }
    },
  }),
  defineTool({
    name: 'create_event',
    title: 'Create event',
    description:
      'Add an event to one of a Group\'s calendars. Leave start and end out for an all-day event. endDate makes it run over several days; a timed event may end earlier on the clock on a later day (a night shift, 22:00 to 06:00 the next day). repeat makes it repeat.',
    access: 'write',
    input: {
      groupId,
      calendarId: z.string().min(1),
      idempotencyKey,
      title: z.string().min(1).max(200),
      date: day,
      endDate: day.optional().describe('Last day, YYYY-MM-DD; the same day if left out'),
      start: clockTime.optional(),
      end: clockTime.optional(),
      location: z.string().max(500).optional(),
      notes: z.string().max(5000).optional(),
      repeat: repeatRule.optional(),
    },
    async run({ groupId, calendarId, start, end, repeat, ...input }, context) {
      const id = await context.backend.mutation(api.calendar.addCalendarEvent, {
        groupSlug: await groupSlug(context, groupId),
        calendarId: asId<'calendars'>(calendarId),
        ...input,
        repeat: repeat ? storedRepeat(repeat, input.date) : undefined,
        startMinutes: start === undefined ? undefined : minutesOf(start),
        endMinutes: end === undefined ? undefined : minutesOf(end),
        allDay: start === undefined && end === undefined,
      })
      return { eventId: id }
    },
  }),
  defineTool({
    name: 'update_event',
    title: 'Update event',
    description:
      'Change an event. Only the fields you pass change. Set allDay true to drop its times; start, end, endDate, repeat, location or notes set to null are cleared. calendarId moves it to another calendar of the same Group. For one occurrence of a repeating event pass its occurrenceDate (from list_events) and a scope: this (that occurrence only), following (it and every later one), or series (all of them, the default).',
    access: 'write',
    annotations: { idempotentHint: true },
    input: {
      groupId,
      eventId: z.string().min(1),
      calendarId: z.string().min(1).optional(),
      title: z.string().min(1).max(200).optional(),
      date: day.optional(),
      endDate: day.nullable().optional(),
      allDay: z.boolean().optional(),
      start: clockTime.nullable().optional(),
      end: clockTime.nullable().optional(),
      location: z.string().max(500).nullable().optional(),
      notes: z.string().max(5000).nullable().optional(),
      repeat: repeatRule.nullable().optional(),
      occurrenceDate: day.optional(),
      scope: z.enum(['this', 'following', 'series']).optional(),
    },
    async run(
      { groupId, eventId, occurrenceDate, scope, ...changes },
      context,
    ) {
      const slug = await groupSlug(context, groupId)
      const id = asId<'calendarEvents'>(eventId)
      const current = await context.backend.query(
        api.calendar.getCalendarEvent,
        { groupSlug: slug, id, occurrenceDate },
      )
      if (!current) throw new ToolInputError(NOT_FOUND)
      const pick = <T>(next: T | null | undefined, now: T) =>
        next === undefined ? now : next
      const startMinutes = pick(
        changes.start === undefined
          ? undefined
          : changes.start === null
            ? null
            : minutesOf(changes.start),
        current.startMinutes ?? null,
      )
      const endMinutes = pick(
        changes.end === undefined
          ? undefined
          : changes.end === null
            ? null
            : minutesOf(changes.end),
        current.endMinutes ?? null,
      )
      // Giving a time makes a timed event unless allDay says otherwise.
      const allDay =
        changes.allDay ??
        (changes.start || changes.end ? false : current.allDay)
      const result = await context.backend.mutation(api.calendar.updateEvent, {
        groupSlug: slug,
        id,
        expectedRevision: current.revision,
        calendarId: changes.calendarId
          ? asId<'calendars'>(changes.calendarId)
          : current.calendarId,
        title: changes.title ?? current.title,
        date: changes.date ?? current.date,
        // Left out, the end moves with `date`: this event's (or this
        // occurrence's own) length stays.
        endDate:
          changes.endDate !== undefined
            ? changes.endDate
            : current.endDate
              ? addDays(
                  changes.date ?? current.date,
                  daysBetween(current.date, current.endDate),
                )
              : null,
        repeat:
          changes.repeat === undefined
            ? (current.repeat ?? null)
            : changes.repeat === null
              ? null
              : storedRepeat(changes.repeat, changes.date ?? current.date),
        occurrenceDate: current.occurrenceDate,
        scope,
        allDay,
        startMinutes: allDay ? null : startMinutes,
        endMinutes: allDay ? null : endMinutes,
        // Assignees are kept; MCP does not name people by id.
        assigneeIds: current.assigneeIds,
        location: pick(changes.location, current.location || null),
        notes: pick(changes.notes, current.notes || null),
      })
      return { eventId: result.id, updated: true }
    },
  }),
]
