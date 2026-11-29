import {
  CALENDAR_VIEWS,
  type CalendarEvent,
  type CalendarView,
  eventCoversDate,
  eventDays,
  eventLastDay,
  orderForDay,
  timesOnDate,
} from '@gather/core/calendar'
import {
  addDays,
  addMonths,
  compareIsoDates,
  daysBetween,
  isIsoDate,
  localMidnight,
  minutesToClock,
  mondayStart,
  monthStart,
  weekOf,
} from '@gather/core/civil-date'

/**
 * What the web's Calendar works out without a browser: the month's grid, what
 * the address selects, which stretch each view shows, and how days read.
 */

/**
 * The month holding a day, Monday first, in five weeks, or six when it needs
 * them. Days of the neighbouring months fill the first and last.
 */
export function monthWeeks(value: string): string[][] {
  const first = monthStart(value)
  const next = addMonths(first, 1)
  const weeks: string[][] = []
  for (
    let monday = mondayStart(first);
    weeks.length < 5 || compareIsoDates(monday, next) < 0;
    monday = addDays(monday, 7)
  )
    weeks.push(weekOf(monday))
  return weeks
}

export const sameMonth = (a: string, b: string) =>
  monthStart(a) === monthStart(b)

/** What `/calendar` selects: `?day=2026-11-24&event=<id>`. */
export interface CalendarSelection {
  day?: string
  event?: string
}

/** Anything that is not a real day or an id is dropped, never shown. */
export function readSelection(
  search: Record<string, unknown>,
): CalendarSelection {
  return {
    ...(typeof search.day === 'string' && isIsoDate(search.day)
      ? { day: search.day }
      : {}),
    ...(typeof search.event === 'string' && search.event
      ? { event: search.event }
      : {}),
  }
}

/**
 * Only a calendar kept in Gather can be written to. Every other source (an
 * iCal subscription, APP-332) is read-only here.
 */
export function isReadOnlySource(source: string): boolean {
  return source !== 'local'
}

export interface AgendaRange {
  from: string
  toExclusive: string
}

/** The agenda from a day to the end of the month after it. */
export function agendaRange(from: string): AgendaRange {
  return { from, toExclusive: addMonths(monthStart(from), 2) }
}

/** The day an agenda moves to: a month boundary, back or on. */
export function agendaStep(from: string, step: 1 | -1): string {
  const first = monthStart(from)
  if (step === 1) return addMonths(first, 1)
  return from === first ? addMonths(first, -1) : first
}

/** The agenda keeps its place while a selected day is in it. */
export function agendaFrom(current: string, day: string): string {
  const { from, toExclusive } = agendaRange(current)
  return compareIsoDates(day, from) >= 0 &&
    compareIsoDates(day, toExclusive) < 0
    ? current
    : day
}

export interface AgendaDay {
  date: string
  events: CalendarEvent[]
}

/**
 * The days in a range that have events, and today when it is in the range. A
 * multi-day event is on each of its days (APP-331).
 */
export function agendaDays(
  events: readonly CalendarEvent[],
  { from, toExclusive }: AgendaRange,
  today: string,
): AgendaDay[] {
  const inRange = (date: string) =>
    compareIsoDates(date, from) >= 0 && compareIsoDates(date, toExclusive) < 0
  const byDate = new Map<string, CalendarEvent[]>()
  if (inRange(today)) byDate.set(today, [])
  for (const event of events)
    for (const date of eventDays(event, from, toExclusive))
      byDate.set(date, [...(byDate.get(date) ?? []), event])
  return [...byDate]
    .map(([date, dayEvents]) => ({ date, events: orderForDay(dayEvents, date) }))
    .sort((a, b) => compareIsoDates(a.date, b.date))
}

/** A day's events, also those that started before it and run through it. */
export function eventsOn(
  events: readonly CalendarEvent[],
  date: string,
): CalendarEvent[] {
  return orderForDay(
    events.filter((event) => eventCoversDate(event, date)),
    date,
  )
}

/** Whether an event is on more than one day. */
export const isMultiDay = (event: CalendarEvent) =>
  eventLastDay(event) !== event.date

/** One multi-day event's bar in a week of the month (APP-331). */
export interface MonthBar {
  event: CalendarEvent
  /** The first column it covers, Monday 0. */
  start: number
  /** How many columns it covers. */
  span: number
  /** Its row among the week's bars, from 0. */
  lane: number
  /** It started before this week, and is cut off on the left. */
  continues: boolean
  /** It runs on after this week, and is cut off on the right. */
  continuesAfter: boolean
}

/**
 * A week's multi-day events as bars, the longest and earliest first, each in
 * the first row that is free over all its days.
 */
export function monthBars(
  week: readonly string[],
  events: readonly CalendarEvent[],
): MonthBar[] {
  const first = week[0]
  const after = addDays(week[week.length - 1], 1)
  const spans = events
    .filter(isMultiDay)
    .map((event) => ({ event, days: eventDays(event, first, after) }))
    .filter(({ days }) => days.length > 0)
    .sort(
      (a, b) =>
        compareIsoDates(a.days[0], b.days[0]) ||
        b.days.length - a.days.length ||
        a.event.title.localeCompare(b.event.title) ||
        a.event.id.localeCompare(b.event.id),
    )
  const lanes: number[][] = []
  return spans.map(({ event, days }) => {
    const start = daysBetween(first, days[0])
    const span = days.length
    const columns = Array.from({ length: span }, (_, i) => start + i)
    let lane = lanes.findIndex((taken) =>
      columns.every((column) => !taken.includes(column)),
    )
    if (lane === -1) lane = lanes.push([]) - 1
    lanes[lane].push(...columns)
    return {
      event,
      start,
      span,
      lane,
      continues: compareIsoDates(event.date, first) < 0,
      continuesAfter: compareIsoDates(eventLastDay(event), after) >= 0,
    }
  })
}

/** The months whose events the page needs, each by its first day. */
export function monthsNeeded(
  day: string,
  today: string,
  agenda: string,
): string[] {
  const anchor = monthStart(day)
  return [
    ...new Set([
      addMonths(anchor, -1),
      anchor,
      addMonths(anchor, 1),
      monthStart(today),
      monthStart(agenda),
      addMonths(monthStart(agenda), 1),
    ]),
  ].sort()
}

const VIEW_KEY = 'gather:calendar-view'

/** The view this browser last chose, or null. */
export function readView(): CalendarView | null {
  try {
    const stored = window.localStorage.getItem(VIEW_KEY)
    return CALENDAR_VIEWS.find((view) => view === stored) ?? null
  } catch {
    return null
  }
}

export function writeView(view: CalendarView): void {
  try {
    window.localStorage.setItem(VIEW_KEY, view)
  } catch {
    // Blocked storage: the choice holds until the page is left.
  }
}

/** Only the first letter: Dutch writes days and months in lowercase. */
const heading = (text: string, locale: string) =>
  text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)

const format = (
  date: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
) => localMidnight(date).toLocaleDateString(locale, options)

/** "November 2026" */
export const monthTitle = (date: string, locale: string) =>
  heading(format(date, locale, { month: 'long', year: 'numeric' }), locale)

/** "Dinsdag 24 november" */
export const dayTitle = (date: string, locale: string) =>
  heading(
    format(date, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    locale,
  )

/** "dinsdag 24 nov", a section's label. */
export const daySection = (date: string, locale: string) =>
  format(date, locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).replace(/\./g, '')

export const daySectionHeading = (date: string, locale: string) =>
  heading(daySection(date, locale), locale)

export const weekdayShort = (date: string, locale: string) =>
  format(date, locale, { weekday: 'short' }).replace(/\./g, '')

/** "23 – 29 nov 2026" */
export function weekTitle(date: string, locale: string): string {
  const days = weekOf(date)
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).formatRange(localMidnight(days[0]), localMidnight(days[6]))
}

/**
 * "08:30–09:00", or the words for an all-day event. On one of a multi-day
 * event's days, the times it has on that day: a night shift reads
 * "22:00–24:00" and then "00:00–06:00".
 */
export function eventTime(
  event: CalendarEvent,
  allDay: string,
  date: string = event.date,
): string {
  const times = timesOnDate(event, date)
  if (!times) return allDay
  return `${minutesToClock(times.startMinutes)}–${clock(times.endMinutes)}`
}

/** "08:30", or the words for an all-day event: a row's time column. */
export function eventStart(
  event: CalendarEvent,
  allDay: string,
  date: string = event.date,
): string {
  const times = timesOnDate(event, date)
  return times ? minutesToClock(times.startMinutes) : allDay
}

/** Midnight at the end of a day reads 24:00, not 00:00. */
const clock = (minutes: number) =>
  minutes >= 1440 ? '24:00' : minutesToClock(minutes)

/** "Tue 24 Nov", short enough for a range. */
const shortDay = (date: string, locale: string) =>
  format(date, locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).replace(/\./g, '')

/**
 * When an event is, in a line: "Tuesday 24 November · 08:30–09:00" for one
 * day, "Thu 29 Oct – Mon 2 Nov" for days, "Thu 5 Nov 22:00 – Fri 6 Nov 06:00"
 * for a night.
 */
export function eventWhen(
  event: CalendarEvent,
  locale: string,
  allDay: string,
): string {
  const end = event.endDate ?? event.date
  if (end === event.date)
    return `${dayTitle(event.date, locale)} · ${eventTime(event, allDay)}`
  const from = shortDay(event.date, locale)
  const to = shortDay(end, locale)
  if (
    event.allDay ||
    event.startMinutes === undefined ||
    event.endMinutes === undefined
  )
    return `${from} – ${to}`
  return `${from} ${minutesToClock(event.startMinutes)} – ${to} ${minutesToClock(event.endMinutes)}`
}

/** Monday 1 to Sunday 7, by name: 4 Jan 2027 is a Monday. */
export function weekdayName(
  day: number,
  locale: string,
  width: 'long' | 'short' = 'long',
): string {
  return format(addDays('2027-01-04', day - 1), locale, {
    weekday: width,
  }).replace(/\./g, '')
}

/** "28 November", for a yearly rule. */
export const dayAndMonth = (date: string, locale: string) =>
  format(date, locale, { day: 'numeric', month: 'long' })

/** "1 Jan 2027", for where a rule ends. */
export const shortDate = (date: string, locale: string) =>
  format(date, locale, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * What `?event=` names: a stored event, or one occurrence of a series as
 * `<eventId>:<occurrenceDate>` (APP-330).
 */
export function readEventRef(
  ref: string,
): { id: string; occurrenceDate?: string } {
  const at = ref.lastIndexOf(':')
  const date = at > 0 ? ref.slice(at + 1) : ''
  return isIsoDate(date)
    ? { id: ref.slice(0, at), occurrenceDate: date }
    : { id: ref }
}
