import { addDays, compareIsoDates, daysBetween, isIsoDate } from './civilDate'
import {
  type EventRepeat,
  occurrenceDates,
  validateEventRepeat,
} from './eventRepeat'
import type { ModuleGroup } from './modules'

export const CALENDAR_VIEWS = ['month', 'week', 'agenda'] as const
export type CalendarView = (typeof CALENDAR_VIEWS)[number]

/** In the order a new calendar picks its default: first least-used colour. */
export const CALENDAR_COLORS = [
  'home',
  'kitchen',
  'money',
  'tasting',
] as const satisfies readonly ModuleGroup[]
export type CalendarColor = (typeof CALENDAR_COLORS)[number]

export interface CalendarEventInput {
  id: string
  calendarId: string
  title: string
  /** The first day; for an occurrence, the day it falls on now. */
  date: string
  /** The last day (APP-331); absent is the same day as `date`. */
  endDate?: string
  startMinutes?: number
  endMinutes?: number
  allDay?: boolean
  assigneeIds?: readonly string[]
  location?: string
  notes?: string
  revision?: number
  calendarName?: string
  color?: CalendarColor
  /** The series' rule (APP-330), on every occurrence of it. */
  repeat?: EventRepeat
  /** The stored row: the series for an occurrence, else the same as `id`. */
  eventId?: string
  /**
   * The date this occurrence originally fell on, which names it: `id` is
   * `<eventId>:<occurrenceDate>`. Only on occurrences of a repeating event.
   */
  occurrenceDate?: string
  /** From a subscribed calendar (APP-332): nobody edits or deletes it here. */
  readOnly?: boolean
}

/**
 * Why a subscribed calendar's latest refresh failed (APP-332). Its events
 * stay as the last good one left them.
 */
export const CALENDAR_FEED_ERRORS = [
  'unreachable',
  'not-calendar',
  'too-large',
] as const
export type CalendarFeedError = (typeof CALENDAR_FEED_ERRORS)[number]

/**
 * What a Member sees of a subscription (APP-332): how its latest refresh went
 * and a hint of its link (`calendar.google.com/…/basic.ics`), never the link.
 */
export interface CalendarSubscriptionStatus {
  lastSyncedAt?: number
  lastError?: CalendarFeedError
  eventCount: number
  feedHint: string
}

/** The most subscriptions one Group keeps, each fetched every hour. */
export const MAX_CALENDAR_SUBSCRIPTIONS = 10

export interface CalendarEvent extends CalendarEventInput {
  allDay: boolean
  assigneeIds: string[]
  location: string
  notes: string
  revision: number
  color: CalendarColor
}

export interface CalendarPerson {
  id: string
  name: string
}

export interface CalendarPeopleFilter {
  userIds: readonly string[]
  includeUnassigned: boolean
}

export const CALENDAR_VALIDATION_KEYS = [
  'calendarRequired',
  'titleRequired',
  'titleTooLong',
  'invalidDate',
  'timeRequired',
  'invalidTime',
  'locationTooLong',
  'notesTooLong',
  'duplicateAssignee',
  'endBeforeStart',
  'spanTooLong',
  'invalidRepeat',
  'repeatUntilBeforeStart',
] as const
export type CalendarValidationKey = (typeof CALENDAR_VALIDATION_KEYS)[number]

export interface CalendarFieldErrors {
  calendarId?: CalendarValidationKey
  title?: CalendarValidationKey
  date?: CalendarValidationKey
  endDate?: CalendarValidationKey
  time?: CalendarValidationKey
  repeat?: CalendarValidationKey
  location?: CalendarValidationKey
  notes?: CalendarValidationKey
  assigneeIds?: CalendarValidationKey
}

export interface CalendarFieldValues {
  calendarId?: string | null
  title: string
  date: string
  /** Absent or null: the same day as `date`. */
  endDate?: string | null
  allDay: boolean
  startMinutes?: number | null
  endMinutes?: number | null
  assigneeIds: readonly string[]
  location?: string | null
  notes?: string | null
  repeat?: EventRepeat | null
}

/** The longest an event may run, first day to last: a year and a day. */
export const MAX_EVENT_SPAN_DAYS = 366

export function normalizeCalendarEvent(
  input: CalendarEventInput,
): CalendarEvent {
  const hasTime =
    input.startMinutes !== undefined && input.endMinutes !== undefined
  return {
    ...input,
    allDay: input.allDay ?? !hasTime,
    assigneeIds: [...new Set(input.assigneeIds ?? [])],
    location: input.location ?? '',
    notes: input.notes ?? '',
    revision: input.revision ?? 0,
    color: input.color ?? 'home',
  }
}

export function validateCalendarFields(
  values: CalendarFieldValues,
): CalendarFieldErrors {
  const errors: CalendarFieldErrors = {}
  if (!values.calendarId) errors.calendarId = 'calendarRequired'
  if (!values.title.trim()) errors.title = 'titleRequired'
  else if (values.title.trim().length > 200) errors.title = 'titleTooLong'
  if (!isIsoDate(values.date)) errors.date = 'invalidDate'
  const endDate = values.endDate ?? values.date
  const days =
    isIsoDate(values.date) && isIsoDate(endDate)
      ? daysBetween(values.date, endDate)
      : 0
  if (values.endDate != null && !isIsoDate(values.endDate))
    errors.endDate = 'invalidDate'
  else if (days < 0) errors.endDate = 'endBeforeStart'
  else if (days > MAX_EVENT_SPAN_DAYS) errors.endDate = 'spanTooLong'
  if (!values.allDay) {
    if (values.startMinutes == null || values.endMinutes == null)
      errors.time = 'timeRequired'
    else if (
      !Number.isInteger(values.startMinutes) ||
      !Number.isInteger(values.endMinutes) ||
      values.startMinutes < 0 ||
      values.endMinutes < 0 ||
      values.startMinutes >= 1440 ||
      values.endMinutes >= 1440
    ) {
      errors.time = 'invalidTime'
    } else if (days === 0 && values.startMinutes >= values.endMinutes) {
      // On one day the end comes after the start; across midnight it may be
      // earlier on the clock (a night shift, 22:00 to 06:00).
      errors.time = errors.endDate ? errors.time : 'endBeforeStart'
    }
  }
  if (values.repeat && isIsoDate(values.date)) {
    const problem = validateEventRepeat(values.repeat, values.date)
    if (problem) errors.repeat = problem
  }
  if ((values.location ?? '').length > 500) errors.location = 'locationTooLong'
  if ((values.notes ?? '').length > 10_000) errors.notes = 'notesTooLong'
  if (new Set(values.assigneeIds).size !== values.assigneeIds.length) {
    errors.assigneeIds = 'duplicateAssignee'
  }
  return errors
}

export function hasCalendarErrors(errors: CalendarFieldErrors): boolean {
  return Object.keys(errors).length > 0
}

function eventMatchesPeopleFilter(
  event: CalendarEvent,
  filter: CalendarPeopleFilter | null,
): boolean {
  if (!filter) return true
  if (filter.userIds.length === 0 && !filter.includeUnassigned) return false
  return (
    (filter.includeUnassigned && event.assigneeIds.length === 0) ||
    event.assigneeIds.some((id) => filter.userIds.includes(id))
  )
}

export function filterCalendarEvents(
  events: readonly CalendarEvent[],
  hiddenCalendarIds: readonly string[],
  peopleFilter: CalendarPeopleFilter | null,
): CalendarEvent[] {
  const hidden = new Set(hiddenCalendarIds)
  return events.filter(
    (event) =>
      !hidden.has(event.calendarId) &&
      eventMatchesPeopleFilter(event, peopleFilter),
  )
}

export function orderCalendarEvents(
  events: readonly CalendarEvent[],
): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const date = compareIsoDates(a.date, b.date)
    if (date !== 0) return date
    const allDay = Number(b.allDay) - Number(a.allDay)
    if (allDay !== 0) return allDay
    const time = (a.startMinutes ?? -1) - (b.startMinutes ?? -1)
    if (time !== 0) return time
    const title = a.title.localeCompare(b.title)
    return title !== 0 ? title : a.id.localeCompare(b.id)
  })
}

export interface CalendarMark {
  key: string
  kind: 'person' | 'unassigned'
  initial?: string
  color: CalendarColor
}

export function initialsForPeople(
  people: readonly CalendarPerson[],
): Map<string, string> {
  const firstCounts = new Map<string, number>()
  for (const person of people) {
    const first = [...person.name.trim()][0]?.toLocaleUpperCase() ?? '?'
    firstCounts.set(first, (firstCounts.get(first) ?? 0) + 1)
  }
  return new Map(
    people.map((person) => {
      const letters = [...person.name.trim()]
      const first = letters[0]?.toLocaleUpperCase() ?? '?'
      const value =
        (firstCounts.get(first) ?? 0) > 1
          ? letters.slice(0, 2).join('').toLocaleUpperCase()
          : first
      return [person.id, value]
    }),
  )
}

export function marksForDate(
  date: string,
  events: readonly CalendarEvent[],
  people: readonly CalendarPerson[],
): CalendarMark[] {
  const initials = initialsForPeople(people)
  const result: CalendarMark[] = []
  for (const event of events) {
    if (!eventCoversDate(event, date)) continue
    if (event.assigneeIds.length > 0) {
      for (const id of event.assigneeIds) {
        result.push({
          key: `${event.id}:${id}`,
          kind: 'person',
          initial: initials.get(id) ?? '?',
          color: event.color,
        })
      }
    } else {
      result.push({
        key: `${event.id}:unassigned`,
        kind: 'unassigned',
        color: event.color,
      })
    }
  }
  return result
}

export function visibleMarksForDate(
  date: string,
  events: readonly CalendarEvent[],
  people: readonly CalendarPerson[],
  limit = 1,
) {
  const marks = marksForDate(date, events, people)
  return {
    marks: marks.slice(0, limit),
    overflow: Math.max(0, marks.length - limit),
    total: marks.length,
  }
}

export type AgendaRow =
  | { kind: 'day'; key: string; date: string; events: CalendarEvent[] }
  | {
      kind: 'gap'
      key: string
      from: string
      to: string
      dates: string[]
      selected: boolean
    }

export function agendaRows(
  events: readonly CalendarEvent[],
  from: string,
  toExclusive: string,
  today: string,
  selectedDate?: string,
  expandedDates: readonly string[] = [],
): AgendaRow[] {
  const ordered = orderCalendarEvents(events)
  const dates = []
  for (
    let date = from;
    compareIsoDates(date, toExclusive) < 0;
    date = addDays(date, 1)
  )
    dates.push(date)
  const byDate = new Map<string, CalendarEvent[]>()
  for (const event of ordered) {
    for (const date of eventDays(event, from, toExclusive))
      byDate.set(date, [...(byDate.get(date) ?? []), event])
  }
  for (const [date, list] of byDate) byDate.set(date, orderForDay(list, date))
  const rows: AgendaRow[] = []
  const expanded = new Set(expandedDates)
  let index = 0
  while (index < dates.length) {
    const date = dates[index]
    if (
      byDate.has(date) ||
      expanded.has(date) ||
      date === selectedDate ||
      date === today
    ) {
      rows.push({
        kind: 'day',
        key: `day:${date}`,
        date,
        events: byDate.get(date) ?? [],
      })
      index++
      continue
    }
    const start = index
    while (
      index < dates.length &&
      !byDate.has(dates[index]) &&
      !expanded.has(dates[index]) &&
      dates[index] !== selectedDate &&
      dates[index] !== today
    )
      index++
    const gapDates = dates.slice(start, index)
    if (gapDates.length <= 6) {
      for (const gapDate of gapDates)
        rows.push({
          kind: 'day',
          key: `day:${gapDate}`,
          date: gapDate,
          events: [],
        })
    } else {
      rows.push({
        kind: 'gap',
        key: `gap:${gapDates[0]}:${gapDates[gapDates.length - 1]}`,
        from: gapDates[0],
        to: gapDates[gapDates.length - 1],
        dates: gapDates,
        selected: gapDates.includes(selectedDate ?? ''),
      })
    }
  }
  return rows
}

/**
 * The last day an event shows on. A timed event that ends at midnight on a
 * later day is over before that day starts, so it stops the day before.
 */
export function eventLastDay(
  event: Pick<
    CalendarEventInput,
    'date' | 'endDate' | 'allDay' | 'endMinutes'
  >,
): string {
  const end = event.endDate ?? event.date
  if (compareIsoDates(end, event.date) <= 0) return event.date
  if (!event.allDay && event.endMinutes === 0) return addDays(end, -1)
  return end
}

/** Whether an event is on a day: any day from its first to its last. */
export function eventCoversDate(
  event: Pick<CalendarEventInput, 'date' | 'endDate' | 'allDay' | 'endMinutes'>,
  date: string,
): boolean {
  return (
    compareIsoDates(date, event.date) >= 0 &&
    compareIsoDates(date, eventLastDay(event)) <= 0
  )
}

/** The days of `[from, toExclusive)` an event is on. */
export function eventDays(
  event: Pick<CalendarEventInput, 'date' | 'endDate' | 'allDay' | 'endMinutes'>,
  from: string,
  toExclusive: string,
): string[] {
  const days: string[] = []
  const last = eventLastDay(event)
  let day = compareIsoDates(event.date, from) > 0 ? event.date : from
  while (
    compareIsoDates(day, last) <= 0 &&
    compareIsoDates(day, toExclusive) < 0
  ) {
    days.push(day)
    day = addDays(day, 1)
  }
  return days
}

/** A multi-day event's bar across one week row of Month or Week (APP-331). */
export interface CalendarWeekBar {
  event: CalendarEvent
  /** The column it starts in, 0 to 6. */
  start: number
  /** How many columns it covers. */
  length: number
  /** Running in from the week before, or on into the next: drawn cut off. */
  continuesBefore: boolean
  continuesAfter: boolean
}

/**
 * The bars a week row draws, at most `lanes` of them stacked: the earliest
 * start first, then the longest. `week` holds the row's dates, null for a cell
 * outside the month. A multi-day event left without a lane keeps its marks.
 */
export function weekBars(
  week: readonly (string | null)[],
  events: readonly CalendarEvent[],
  lanes = 1,
): CalendarWeekBar[] {
  const shown = week.flatMap((date, column) => (date ? [{ date, column }] : []))
  if (shown.length === 0) return []
  const first = shown[0]
  const last = shown[shown.length - 1]
  const bars = events
    .filter((event) => eventLastDay(event) !== event.date)
    .flatMap((event) => {
      const days = shown.filter(({ date }) => eventCoversDate(event, date))
      if (days.length === 0) return []
      const start = days[0]
      const end = days[days.length - 1]
      return [
        {
          event,
          start: start.column,
          length: end.column - start.column + 1,
          continuesBefore:
            start.date === first.date && compareIsoDates(event.date, first.date) < 0,
          continuesAfter:
            end.date === last.date &&
            compareIsoDates(eventLastDay(event), last.date) > 0,
        },
      ]
    })
    .sort(
      (a, b) =>
        a.start - b.start ||
        b.length - a.length ||
        a.event.title.localeCompare(b.event.title),
    )
  return bars.slice(0, lanes)
}

/** "Day 2 of 5": where `date` falls in a multi-day event; null for one day. */
export function spanPosition(
  event: Pick<CalendarEventInput, 'date' | 'endDate' | 'allDay' | 'endMinutes'>,
  date: string,
): { day: number; of: number } | null {
  const of = daysBetween(event.date, eventLastDay(event)) + 1
  if (of <= 1 || !eventCoversDate(event, date)) return null
  return { day: daysBetween(event.date, date) + 1, of }
}

/**
 * The clock times an event has on one of its days: a night shift runs from
 * its start to midnight on the first day and from midnight to its end on the
 * last. Null for an all-day event.
 */
export function timesOnDate(
  event: Pick<
    CalendarEventInput,
    'date' | 'endDate' | 'allDay' | 'startMinutes' | 'endMinutes'
  >,
  date: string,
): { startMinutes: number; endMinutes: number } | null {
  if (event.allDay || event.startMinutes == null || event.endMinutes == null)
    return null
  const first = date === event.date
  const last = date === (event.endDate ?? event.date)
  return {
    startMinutes: first ? event.startMinutes : 0,
    endMinutes: last ? event.endMinutes : 1440,
  }
}

/**
 * One day's events in the order a day lists them: all-day and spans first,
 * then by when each starts on that day.
 */
export function orderForDay(
  events: readonly CalendarEvent[],
  date: string,
): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const allDay = Number(b.allDay) - Number(a.allDay)
    if (allDay !== 0) return allDay
    const time =
      (timesOnDate(a, date)?.startMinutes ?? -1) -
      (timesOnDate(b, date)?.startMinutes ?? -1)
    if (time !== 0) return time
    const title = a.title.localeCompare(b.title)
    return title !== 0 ? title : a.id.localeCompare(b.id)
  })
}

/** What an occurrence of a series looks like where it differs. */
export interface CalendarOccurrenceOverride {
  title?: string
  date?: string
  endDate?: string
  allDay?: boolean
  startMinutes?: number
  endMinutes?: number
  location?: string
  notes?: string
  assigneeIds?: readonly string[]
}

export interface CalendarOccurrenceException {
  occurrenceDate: string
  cancelled?: boolean
  override?: CalendarOccurrenceOverride
}

/** `<eventId>:<occurrenceDate>`: an occurrence's id, unique in any list. */
export function occurrenceId(eventId: string, occurrenceDate: string): string {
  return `${eventId}:${occurrenceDate}`
}

/**
 * The occurrences of one stored event that are on any day of
 * `[from, toExclusive)`, exceptions applied. A single event is itself, when it
 * is in the window. An occurrence takes an override's fields over the
 * series'; an override always carries its own times, so "all day" on one
 * occurrence clears them.
 */
export function expandCalendarEvent<T extends CalendarEventInput>(
  event: T,
  exceptions: readonly CalendarOccurrenceException[],
  from: string,
  toExclusive: string,
): T[] {
  const inWindow = (e: CalendarEventInput) =>
    eventDays(e, from, toExclusive).length > 0
  const eventId = event.eventId ?? event.id
  if (!event.repeat) return inWindow(event) ? [{ ...event, eventId }] : []
  const span = daysBetween(event.date, event.endDate ?? event.date)
  const byDate = new Map(exceptions.map((e) => [e.occurrenceDate, e]))
  // Occurrences that start before the window can still run into it; one an
  // exception moved can land in it from anywhere.
  const dates = new Set(
    occurrenceDates(
      event.repeat,
      event.date,
      addDays(from, -Math.max(span, 0) - 1),
      toExclusive,
    ),
  )
  for (const exception of exceptions)
    if (
      exception.override?.date &&
      !dates.has(exception.occurrenceDate) &&
      occurrenceDates(
        event.repeat,
        event.date,
        exception.occurrenceDate,
        addDays(exception.occurrenceDate, 1),
      ).length === 1
    )
      dates.add(exception.occurrenceDate)
  const result: T[] = []
  for (const occurrenceDate of [...dates].sort(compareIsoDates)) {
    const exception = byDate.get(occurrenceDate)
    if (exception?.cancelled) continue
    const override = exception?.override
    const date = override?.date ?? occurrenceDate
    const occurrence: T = {
      ...event,
      id: occurrenceId(eventId, occurrenceDate),
      eventId,
      occurrenceDate,
      date,
      endDate:
        override?.endDate ??
        (span > 0 ? addDays(date, span) : undefined),
    }
    if (override) {
      if (override.title !== undefined) occurrence.title = override.title
      if (override.allDay !== undefined) {
        occurrence.allDay = override.allDay
        occurrence.startMinutes = override.startMinutes
        occurrence.endMinutes = override.endMinutes
      }
      if (override.location !== undefined)
        occurrence.location = override.location
      if (override.notes !== undefined) occurrence.notes = override.notes
      if (override.assigneeIds !== undefined)
        occurrence.assigneeIds = override.assigneeIds
    }
    if (inWindow(occurrence)) result.push(occurrence)
  }
  return result
}
