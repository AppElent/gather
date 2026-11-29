/**
 * Reading an iCalendar feed (RFC 5545) into the events a subscribed calendar
 * holds (APP-332).
 *
 * Two steps, both pure. `parseIcs` reads the text: every `VEVENT` with its
 * times as the feed wrote them. `importIcs` turns those into Gather's events in
 * the Group's time zone: timed events display there and keep the zone they
 * came in (`sourceTimeZone`, 16 Sept record), all-day dates stay dates.
 *
 * A repeat rule becomes Gather's `EventRepeat` where it has one. A rule it has
 * none for (every 2nd and 4th Tuesday, BYSETPOS, hourly) keeps its first
 * occurrence only and is counted in `unsupportedRules`, so a feed is never
 * refused for one odd series. `EXDATE` cancels an occurrence and a
 * `RECURRENCE-ID` event overrides one, both as exceptions keyed by the date
 * the occurrence fell on.
 *
 * Dependency-free on purpose (ADR-0016).
 */

import {
  hasCalendarErrors,
  MAX_EVENT_SPAN_DAYS,
  validateCalendarFields,
} from './calendar'
import { addDays, compareIsoDates, daysBetween, isIsoDate, isoWeekday } from './civilDate'
import { type EventRepeat, normalizeEventRepeat } from './eventRepeat'
import { clockMoment, momentClock } from './taskReminders'
import { canonicalTimeZone } from './timeZones'

/** A time as the feed wrote it. */
export type IcsTime =
  | { kind: 'date'; date: string }
  | { kind: 'utc'; at: number }
  /** A wall clock, in `tzid` or floating (the reader's own zone). */
  | { kind: 'local'; date: string; minutes: number; tzid?: string }

export interface IcsEvent {
  uid: string
  summary: string
  location: string
  description: string
  start: IcsTime
  end?: IcsTime
  /** `DURATION`, in ms, when there is no `DTEND`. */
  duration?: number
  /** `RRULE` as its parts, e.g. `{ FREQ: 'WEEKLY', BYDAY: 'MO,WE' }`. */
  rrule?: Record<string, string>
  exdates: IcsTime[]
  recurrenceId?: IcsTime
  cancelled: boolean
}

export interface ParsedIcs {
  events: IcsEvent[]
  /** `X-WR-TIMEZONE`, which some feeds name for their floating times. */
  calendarTimeZone?: string
}

/** Null when the text is not an iCalendar file at all. */
export function parseIcs(text: string): ParsedIcs | null {
  if (!/BEGIN:VCALENDAR/i.test(text)) return null
  const lines = unfold(text)
  const events: IcsEvent[] = []
  let calendarTimeZone: string | undefined
  // The components we are inside; only a VEVENT's own lines count, not its
  // VALARM's.
  const stack: string[] = []
  let current: Partial<IcsEvent> & { exdates: IcsTime[] } = { exdates: [] }
  // A feed cut off mid-way is not a calendar: taking it would empty one.
  let closed = false
  for (const line of lines) {
    const property = parseLine(line)
    if (!property) continue
    const { name, params, value } = property
    if (name === 'BEGIN') {
      stack.push(value.toUpperCase())
      if (value.toUpperCase() === 'VEVENT') current = { exdates: [] }
      continue
    }
    if (name === 'END') {
      const ended = stack.pop()
      if (ended === 'VCALENDAR' && stack.length === 0) closed = true
      if (ended === 'VEVENT') {
        if (current.uid && current.start)
          events.push({
            uid: current.uid,
            summary: current.summary ?? '',
            location: current.location ?? '',
            description: current.description ?? '',
            start: current.start,
            end: current.end,
            duration: current.duration,
            rrule: current.rrule,
            exdates: current.exdates,
            recurrenceId: current.recurrenceId,
            cancelled: current.cancelled ?? false,
          })
      }
      continue
    }
    const inside = stack[stack.length - 1]
    if (inside === 'VCALENDAR' && name === 'X-WR-TIMEZONE') {
      calendarTimeZone = value.trim()
      continue
    }
    if (inside !== 'VEVENT') continue
    switch (name) {
      case 'UID':
        current.uid = value.trim()
        break
      case 'SUMMARY':
        current.summary = unescapeText(value)
        break
      case 'LOCATION':
        current.location = unescapeText(value)
        break
      case 'DESCRIPTION':
        current.description = unescapeText(value)
        break
      case 'STATUS':
        current.cancelled = value.trim().toUpperCase() === 'CANCELLED'
        break
      case 'DTSTART':
        current.start = parseTime(value, params) ?? undefined
        break
      case 'DTEND':
        current.end = parseTime(value, params) ?? undefined
        break
      case 'DURATION':
        current.duration = parseDuration(value) ?? undefined
        break
      case 'RRULE':
        current.rrule = parseRule(value)
        break
      case 'EXDATE':
        for (const each of value.split(',')) {
          const time = parseTime(each, params)
          if (time) current.exdates.push(time)
        }
        break
      case 'RECURRENCE-ID':
        current.recurrenceId = parseTime(value, params) ?? undefined
        break
    }
  }
  if (!closed) return null
  return { events, calendarTimeZone }
}

/** Lines with their folded continuations joined back on (RFC 5545 3.1). */
function unfold(text: string): string[] {
  return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
}

function parseLine(
  line: string,
): { name: string; params: Record<string, string>; value: string } | null {
  // The value starts at the first colon outside a quoted parameter.
  let quoted = false
  let colon = -1
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') quoted = !quoted
    else if (char === ':' && !quoted) {
      colon = i
      break
    }
  }
  if (colon <= 0) return null
  const [rawName, ...rawParams] = line.slice(0, colon).split(';')
  const params: Record<string, string> = {}
  for (const param of rawParams) {
    const equals = param.indexOf('=')
    if (equals > 0)
      params[param.slice(0, equals).toUpperCase()] = param
        .slice(equals + 1)
        .replace(/^"|"$/g, '')
  }
  return {
    name: (rawName ?? '').toUpperCase(),
    params,
    value: line.slice(colon + 1),
  }
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) =>
    char === 'n' || char === 'N' ? '\n' : char,
  )
}

export function parseTime(
  value: string,
  params: Record<string, string> = {},
): IcsTime | null {
  const text = value.trim()
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (date) {
    const iso = `${date[1]}-${date[2]}-${date[3]}`
    return isIsoDate(iso) ? { kind: 'date', date: iso } : null
  }
  const time = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i.exec(text)
  if (!time) return null
  const iso = `${time[1]}-${time[2]}-${time[3]}`
  const hours = Number(time[4])
  const minutes = Number(time[5])
  if (!isIsoDate(iso) || hours > 23 || minutes > 59) return null
  if (time[7])
    return {
      kind: 'utc',
      at: Date.UTC(
        Number(time[1]),
        Number(time[2]) - 1,
        Number(time[3]),
        hours,
        minutes,
        Number(time[6]),
      ),
    }
  return {
    kind: 'local',
    date: iso,
    minutes: hours * 60 + minutes,
    ...(params.TZID ? { tzid: params.TZID } : {}),
  }
}

/** An ISO 8601 duration as RFC 5545 writes it (`P1D`, `PT1H30M`), in ms. */
export function parseDuration(value: string): number | null {
  const match =
    /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
      value.trim(),
    )
  if (!match) return null
  const [, sign, w, d, h, m, s] = match
  const ms =
    ((Number(w ?? 0) * 7 + Number(d ?? 0)) * 86_400 +
      Number(h ?? 0) * 3_600 +
      Number(m ?? 0) * 60 +
      Number(s ?? 0)) *
    1000
  return sign === '-' ? -ms : ms
}

function parseRule(value: string): Record<string, string> {
  const rule: Record<string, string> = {}
  for (const part of value.split(';')) {
    const equals = part.indexOf('=')
    if (equals > 0)
      rule[part.slice(0, equals).trim().toUpperCase()] = part
        .slice(equals + 1)
        .trim()
        .toUpperCase()
  }
  return rule
}

// ---------------------------------------------------------------------------

/** What one imported event is stored as, in the Group's time zone. */
export interface ImportedEvent {
  externalUid: string
  title: string
  date: string
  endDate?: string
  allDay: boolean
  startMinutes?: number
  endMinutes?: number
  location?: string
  notes?: string
  repeat?: EventRepeat
  sourceTimeZone?: string
  exceptions: ImportedException[]
}

export interface ImportedException {
  occurrenceDate: string
  cancelled?: true
  override?: {
    title: string
    date: string
    endDate: string
    allDay: boolean
    startMinutes?: number
    endMinutes?: number
    location: string
    notes: string
  }
}

export interface IcsImport {
  events: ImportedEvent[]
  /** Series whose rule Gather cannot repeat; their first occurrence is kept. */
  unsupportedRules: number
  /** Events left out: beyond the limit, or too far in the past. */
  skipped: number
}

export interface IcsImportOptions {
  /** The Group's zone, which timed events are shown in. */
  timeZone: string
  /** Events that ended before this day are left out. */
  from: string
  /** The most events one calendar keeps. */
  limit: number
  /**
   * Today in the Group's zone. Over `limit`, events still running or ahead
   * of it are kept before past ones.
   */
  today?: string
  /** A title for an event with none: the subscription's name. */
  untitled: string
}

/** The longest text an imported event keeps, under `validateCalendarFields`. */
const TITLE_MAX = 200
const LOCATION_MAX = 500
const NOTES_MAX = 2000

/** The most cancelled or moved occurrences one imported series keeps. */
const MAX_EXCEPTIONS = 200

/** A timed event the feed gave no length is half an hour. */
const DEFAULT_TIMED_MS = 30 * 60_000

export function importIcs(parsed: ParsedIcs, options: IcsImportOptions): IcsImport {
  const zone = canonicalTimeZone(options.timeZone) ?? 'UTC'
  const floatingZone =
    (parsed.calendarTimeZone && zoneOf(parsed.calendarTimeZone)) || zone
  const reader = new Reader(zone, floatingZone)

  const masters = new Map<string, IcsEvent>()
  const overrides: IcsEvent[] = []
  for (const event of parsed.events) {
    if (event.recurrenceId) overrides.push(event)
    else if (!masters.has(event.uid)) masters.set(event.uid, event)
  }

  let unsupportedRules = 0
  const byUid = new Map<string, ImportedEvent>()
  for (const event of masters.values()) {
    if (event.cancelled) continue
    const imported = reader.event(event, options.untitled)
    if (!imported) continue
    if (event.rrule) {
      const repeat = reader.repeat(event, imported)
      if (repeat) {
        imported.repeat = repeat
        for (const exdate of event.exdates) {
          const day = reader.day(exdate)
          if (day) imported.exceptions.push({ occurrenceDate: day, cancelled: true })
        }
      } else unsupportedRules++
    }
    byUid.set(event.uid, imported)
  }

  for (const event of overrides) {
    const occurrenceDate = reader.day(event.recurrenceId!)
    if (!occurrenceDate) continue
    const series = byUid.get(event.uid)
    if (series?.repeat) {
      series.exceptions = series.exceptions.filter(
        (each) => each.occurrenceDate !== occurrenceDate,
      )
      if (event.cancelled) {
        series.exceptions.push({ occurrenceDate, cancelled: true })
        continue
      }
      const moved = reader.event(event, series.title)
      if (!moved) continue
      series.exceptions.push({
        occurrenceDate,
        override: {
          title: moved.title,
          date: moved.date,
          endDate: moved.endDate ?? moved.date,
          allDay: moved.allDay,
          startMinutes: moved.startMinutes,
          endMinutes: moved.endMinutes,
          location: moved.location ?? '',
          notes: moved.notes ?? '',
        },
      })
      continue
    }
    // An occurrence of a series Gather did not repeat: an event of its own.
    if (event.cancelled) continue
    const single = reader.event(event, series?.title ?? options.untitled)
    if (!single) continue
    single.externalUid = `${event.uid}#${occurrenceDate}`
    byUid.set(single.externalUid, single)
  }

  const current = [...byUid.values()]
    .filter((event) => compareIsoDates(lastDay(event), options.from) >= 0)
    .filter((event) => !hasCalendarErrors(validateCalendarFields({ ...event, calendarId: 'feed', assigneeIds: [] })))
    .sort(
      (a, b) =>
        compareIsoDates(a.date, b.date) ||
        (a.startMinutes ?? -1) - (b.startMinutes ?? -1),
    )
  const events = keepWithin(current, options.limit, options.today)
  for (const event of events)
    event.exceptions = event.exceptions
      .sort((a, b) => compareIsoDates(a.occurrenceDate, b.occurrenceDate))
      .slice(0, MAX_EXCEPTIONS)
  return {
    events,
    unsupportedRules,
    skipped: byUid.size - events.length,
  }
}

/**
 * At most `limit` of `sorted`: what is still running or ahead of `today`
 * first, then the most recent past events, in date order.
 */
function keepWithin(
  sorted: ImportedEvent[],
  limit: number,
  today: string | undefined,
): ImportedEvent[] {
  if (sorted.length <= limit) return sorted
  if (!today) return sorted.slice(0, limit)
  const ahead = sorted.filter((event) => compareIsoDates(lastDay(event), today) >= 0)
  const past = sorted.filter((event) => compareIsoDates(lastDay(event), today) < 0)
  const kept = new Set([
    ...ahead.slice(0, limit),
    ...past.slice(Math.max(0, past.length - Math.max(0, limit - ahead.length))),
  ])
  return sorted.filter((event) => kept.has(event))
}

/** The last day an event (or series) can show on; far ahead for "never". */
function lastDay(event: ImportedEvent): string {
  const own = event.endDate ?? event.date
  if (!event.repeat) return own
  if ('until' in event.repeat.ends) return event.repeat.ends.until
  // A counted series is kept: working out its last date is not worth it here.
  return '9999-12-31'
}

/** An IANA zone for a feed's TZID, or null when it names none we know. */
export function zoneOf(tzid: string): string | null {
  const name = tzid.trim().replace(/^"|"$/g, '')
  const windows = WINDOWS_ZONES[name.toLowerCase()]
  if (windows) return windows
  const direct = canonicalTimeZone(name)
  if (direct) return direct
  // `/mozilla.org/20050126_1/Europe/Amsterdam` and the like.
  const parts = name.split('/').filter(Boolean)
  for (let take = Math.min(3, parts.length); take >= 2; take--) {
    const tail = canonicalTimeZone(parts.slice(-take).join('/'))
    if (tail) return tail
  }
  return null
}

/** The Windows names Outlook and Exchange feeds use most, for this audience. */
const WINDOWS_ZONES: Record<string, string> = {
  'w. europe standard time': 'Europe/Amsterdam',
  'romance standard time': 'Europe/Paris',
  'central europe standard time': 'Europe/Budapest',
  'central european standard time': 'Europe/Warsaw',
  'gmt standard time': 'Europe/London',
  'greenwich standard time': 'Atlantic/Reykjavik',
  utc: 'UTC',
  'eastern standard time': 'America/New_York',
  'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver',
  'pacific standard time': 'America/Los_Angeles',
}

interface Clock {
  date: string
  minutes: number
}

class Reader {
  constructor(
    private readonly zone: string,
    private readonly floatingZone: string,
  ) {}

  /** A moment, or null for a floating time with no zone to read it in. */
  private moment(time: Exclude<IcsTime, { kind: 'date' }>): number {
    if (time.kind === 'utc') return time.at
    const zone = (time.tzid && zoneOf(time.tzid)) || this.floatingZone
    return clockMoment({
      date: time.date,
      time: clock(time.minutes),
      timeZone: zone,
    })
  }

  /** Where a timed moment falls on the Group's clock. */
  private local(time: Exclude<IcsTime, { kind: 'date' }>): Clock {
    if (time.kind === 'local') {
      const zone = (time.tzid && zoneOf(time.tzid)) || this.floatingZone
      if (zone === this.zone) return { date: time.date, minutes: time.minutes }
    }
    const shown = momentClock(this.moment(time), this.zone)
    const [hours, minutes] = shown.time.split(':').map(Number)
    return { date: shown.date, minutes: (hours ?? 0) * 60 + (minutes ?? 0) }
  }

  /** The Group's day a time falls on. */
  day(time: IcsTime): string | null {
    if (time.kind === 'date') return time.date
    return this.local(time).date
  }

  sourceZone(time: IcsTime): string | undefined {
    if (time.kind === 'utc') return 'UTC'
    if (time.kind === 'local' && time.tzid) return zoneOf(time.tzid) ?? undefined
    return undefined
  }

  event(event: IcsEvent, untitled: string): ImportedEvent | null {
    const base = {
      externalUid: event.uid,
      title: clip(event.summary.trim() || untitled, TITLE_MAX),
      location: clip(event.location.trim(), LOCATION_MAX) || undefined,
      notes: clip(event.description.trim(), NOTES_MAX) || undefined,
      exceptions: [] as ImportedException[],
    }
    if (event.start.kind === 'date') {
      const date = event.start.date
      // DTEND is exclusive: a one-day event ends the next day.
      const endExclusive =
        event.end?.kind === 'date'
          ? event.end.date
          : event.duration !== undefined && event.duration > 0
            ? addDays(date, Math.max(1, Math.round(event.duration / 86_400_000)))
            : addDays(date, 1)
      let last = addDays(endExclusive, -1)
      if (compareIsoDates(last, date) < 0) last = date
      if (daysBetween(date, last) > MAX_EVENT_SPAN_DAYS)
        last = addDays(date, MAX_EVENT_SPAN_DAYS)
      return {
        ...base,
        date,
        endDate: last === date ? undefined : last,
        allDay: true,
      }
    }
    const startAt = this.moment(event.start)
    const start = this.local(event.start)
    let endAt =
      event.end && event.end.kind !== 'date'
        ? this.moment(event.end)
        : event.duration !== undefined
          ? startAt + event.duration
          : startAt
    if (endAt <= startAt) endAt = startAt + DEFAULT_TIMED_MS
    const endShown = momentClock(endAt, this.zone)
    const [eh, em] = endShown.time.split(':').map(Number)
    let end: Clock = {
      date: endShown.date,
      minutes: (eh ?? 0) * 60 + (em ?? 0),
    }
    // Ending at midnight is the end of the day before, not a minute of the next.
    if (end.minutes === 0 && compareIsoDates(end.date, start.date) > 0)
      end = { date: addDays(end.date, -1), minutes: 1439 }
    if (end.date === start.date && end.minutes <= start.minutes)
      end = { date: start.date, minutes: Math.min(1439, start.minutes + 30) }
    if (end.date === start.date && end.minutes <= start.minutes) return null
    if (daysBetween(start.date, end.date) > MAX_EVENT_SPAN_DAYS)
      end = { date: addDays(start.date, MAX_EVENT_SPAN_DAYS), minutes: end.minutes }
    return {
      ...base,
      date: start.date,
      endDate: end.date === start.date ? undefined : end.date,
      allDay: false,
      startMinutes: start.minutes,
      endMinutes: end.minutes,
      sourceTimeZone: this.sourceZone(event.start),
    }
  }

  /**
   * The rule as Gather's, or null when it has none like it. `imported` is the
   * first occurrence on the Group's clock, which can be a day off the feed's
   * own (a Monday evening in New York is a Tuesday in Amsterdam): weekdays
   * move with it; a monthly day cannot, and is not repeated.
   */
  repeat(event: IcsEvent, imported: ImportedEvent): EventRepeat | null {
    const rule = event.rrule!
    const unsupported = ['BYSETPOS', 'BYHOUR', 'BYMINUTE', 'BYSECOND', 'BYWEEKNO', 'BYYEARDAY']
    if (unsupported.some((key) => key in rule)) return null
    const sourceDay =
      event.start.kind === 'date'
        ? event.start.date
        : event.start.kind === 'local'
          ? event.start.date
          : event.start.kind === 'utc'
            ? new Date(event.start.at).toISOString().slice(0, 10)
            : null
    const shift =
      sourceDay === null
        ? 0
        : daysBetween(sourceDay, imported.date)
    const every = rule.INTERVAL ? Number(rule.INTERVAL) : 1
    if (!Number.isInteger(every) || every < 1) return null
    let ends: EventRepeat['ends'] = { never: true }
    if (rule.COUNT) {
      const count = Number(rule.COUNT)
      if (!Number.isInteger(count) || count < 1) return null
      ends = { count }
    } else if (rule.UNTIL) {
      const until = parseTime(rule.UNTIL)
      if (!until) return null
      let day = this.day(until)
      if (!day) return null
      // A cutoff before the event's clock time ends the series the day before.
      if (until.kind !== 'date' && imported.startMinutes !== undefined) {
        const cutoff = this.local(until)
        if (cutoff.minutes < imported.startMinutes) day = addDays(cutoff.date, -1)
      }
      ends = { until: day }
    }
    const date = imported.date
    const byDay = rule.BYDAY ? rule.BYDAY.split(',') : []
    const plainDays = byDay.map((each) => WEEKDAYS[each])
    let repeat: EventRepeat | null = null
    switch (rule.FREQ) {
      case 'DAILY':
        if (rule.BYMONTH || rule.BYMONTHDAY) return null
        if (byDay.length === 0) {
          repeat = { unit: 'day', every, ends }
          break
        }
        // Every weekday: a weekly rule on those days, when it is every day.
        if (every !== 1 || plainDays.some((day) => day === undefined)) return null
        repeat = { unit: 'week', every: 1, weekdays: shifted(plainDays as number[], shift), ends }
        break
      case 'WEEKLY':
        if (rule.BYMONTH || rule.BYMONTHDAY) return null
        if (plainDays.some((day) => day === undefined)) return null
        // Gather's weeks start on Monday; every other week from another
        // start day groups the days differently.
        // Nor can days the zone moved keep their source weeks.
        if (
          every > 1 &&
          byDay.length > 1 &&
          ((rule.WKST && rule.WKST !== 'MO') || shift !== 0)
        )
          return null
        repeat = {
          unit: 'week',
          every,
          weekdays:
            byDay.length > 0
              ? shifted(plainDays as number[], shift)
              : [isoWeekday(date)],
          ends,
        }
        break
      case 'MONTHLY': {
        if (rule.BYMONTH) return null
        // A moved day past the 28th skips other months than the source's.
        if (
          shift !== 0 &&
          (rule.BYMONTHDAY ||
            byDay.length > 0 ||
            Number(sourceDay!.slice(8)) > 28 ||
            Number(date.slice(8)) > 28)
        )
          return null
        if (rule.BYMONTHDAY) {
          // Friday the 13th: Gather cannot hold both at once.
          if (rule.BYMONTHDAY.includes(',') || byDay.length > 0) return null
          const day = Number(rule.BYMONTHDAY)
          if (day === -1) {
            repeat = { unit: 'month', every, monthRule: { last: true }, ends }
            break
          }
          if (!Number.isInteger(day) || day < 1 || day > 31) return null
          repeat = { unit: 'month', every, monthRule: { day }, ends }
          break
        }
        if (byDay.length > 1) return null
        if (byDay.length === 1) {
          const match = /^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(byDay[0]!)
          if (!match || !match[1]) return null
          const nth = Number(match[1])
          if (![1, 2, 3, 4, -1].includes(nth)) return null
          repeat = {
            unit: 'month',
            every,
            monthRule: {
              nth: nth as 1 | 2 | 3 | 4 | -1,
              weekday: WEEKDAYS[match[2]!]!,
            },
            ends,
          }
          break
        }
        repeat = {
          unit: 'month',
          every,
          monthRule: { day: Number(date.slice(8)) },
          ends,
        }
        break
      }
      case 'YEARLY':
        if (byDay.length > 0) return null
        // Moved around 29 February, leap years land on other days.
        if (
          shift !== 0 &&
          [sourceDay!, date].some((day) => ['02-28', '02-29', '03-01'].includes(day.slice(5)))
        )
          return null
        if (rule.BYMONTH && Number(rule.BYMONTH) !== Number(date.slice(5, 7)))
          return null
        if (rule.BYMONTHDAY && Number(rule.BYMONTHDAY) !== Number(date.slice(8)))
          return null
        repeat = { unit: 'year', every, ends }
        break
      default:
        return null
    }
    return normalizeEventRepeat(repeat, date)
  }
}

const WEEKDAYS: Record<string, number> = {
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
  SU: 7,
}

function shifted(days: number[], shift: number): number[] {
  return days.map((day) => ((((day - 1 + shift) % 7) + 7) % 7) + 1)
}

function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text
}
