/**
 * Civil dates: a day on the calendar, written `YYYY-MM-DD`, with no moment and
 * no time zone attached.
 *
 * Due dates, event days, tastings and finance targets all store this
 * shape, because nobody means "23:59:59 in whichever timezone the server is in".
 * `new Date('2026-08-22')` parses as midnight *UTC*, and `toISOString()` writes
 * UTC back out: either one is the wrong day for somebody near midnight. So the
 * arithmetic below runs on UTC midnights it builds itself and never sees a local
 * timestamp, and only `localIsoDate`, `localMidnight`, `dayIn` and `hourIn`
 * (their fallback) touch the local calendar.
 */

import { resolveRuntimeZone } from './zoneAliases'

export interface CivilDateParts {
  year: number
  /** 1-12. */
  month: number
  day: number
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

/** The last day of a month (1-12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Year, month and day of a real date; null for anything else, 31 Feb included. */
export function parseIsoDate(value: string): CivilDateParts | null {
  const match = ISO_DATE.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null
  }
  return { year, month, day }
}

export function isIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null
}

/**
 * A real date from a year, a month (1-12) and a day that may not exist in it:
 * the 31st of a 30-day month, or 29 February outside a leap year, lands on the
 * month's last day.
 */
export function clampedIsoDate(year: number, month: number, day: number): string {
  return isoDate(year, month, Math.min(Math.max(1, day), daysInMonth(year, month)))
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function utcMidnight(value: string): number {
  const parsed = parseIsoDate(value)
  return parsed ? Date.UTC(parsed.year, parsed.month - 1, parsed.day) : Number.NaN
}

/** The day it is at `at` on this device's calendar: today, by default. */
export function localIsoDate(at: Date | number = new Date()): string {
  const date = new Date(at)
  return isoDate(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/**
 * The day it is at a moment in one IANA time zone, for a server told the
 * reader's zone. Throws `RangeError` for a zone the runtime does not know.
 * Returns a function because building the formatter is the expensive part.
 */
export function isoDateIn(timeZone: string): (at: number) => string {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveRuntimeZone(timeZone) ?? timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })
  return (at) => {
    const parts = format.formatToParts(at)
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value)
    return isoDate(get('year'), get('month'), get('day'))
  }
}

/**
 * The day it is at a moment in a zone, e.g. a Group's; on this device's
 * calendar when there is none, or when this runtime does not know the one a
 * newer runtime stored.
 */
export function dayIn(timeZone: string | undefined): (at: number) => string {
  if (timeZone !== undefined) {
    try {
      return isoDateIn(timeZone)
    } catch {
      // Not a zone here: the device's own day, below.
    }
  }
  return localIsoDate
}

/** Today, or the day it is at `at`, in a zone: `dayIn` for one moment. */
export function todayIn(
  timeZone: string | undefined,
  at: Date | number = new Date(),
): string {
  return dayIn(timeZone)(Number(at))
}

/**
 * The first moment of the day `at` falls in, in a zone, as `dayIn` reads it.
 * Searched rather than computed: a day can start at 01:00 where the clocks
 * skip midnight.
 */
export function dayStartIn(timeZone: string | undefined, at: number): number {
  const dayAt = dayIn(timeZone)
  const day = dayAt(at)
  // No day is longer than 25 hours, so this is in the one before.
  let before = at - 26 * 3_600_000
  let within = at
  while (within - before > 1) {
    const middle = Math.floor((before + within) / 2)
    if (dayAt(middle) === day) within = middle
    else before = middle
  }
  return within
}

/** The whole hour it is (0-23) in a zone, falling back as `dayIn` does. */
export function hourIn(
  timeZone: string | undefined,
  at: Date = new Date(),
): number {
  if (timeZone !== undefined) {
    const runtime = resolveRuntimeZone(timeZone)
    if (runtime !== null) {
      try {
        const raw = Number(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: runtime,
            hourCycle: 'h23',
            hour: '2-digit',
          })
            .formatToParts(at)
            .find((part) => part.type === 'hour')?.value,
        )
        const hour = raw === 24 ? 0 : raw
        // `en-GB` is 24-hour by itself, where a runtime ignores `hourCycle`.
        if (Number.isInteger(hour) && hour >= 0 && hour < 24) return hour
      } catch {
        // Not a zone here: the device's own hour, below.
      }
    }
  }
  return at.getHours()
}

/**
 * The minute it is in a zone, `HH:MM` on the 24-hour clock, falling back as
 * `dayIn` does: a due time is on the Group's clock (APP-1259).
 */
export function clockIn(
  timeZone: string | undefined,
  at: Date | number = new Date(),
): string {
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (timeZone !== undefined) {
    const runtime = resolveRuntimeZone(timeZone)
    if (runtime !== null) {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: runtime,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
        }).formatToParts(date)
        const raw = Number(parts.find((part) => part.type === 'hour')?.value)
        const hour = raw === 24 ? 0 : raw
        const minute = Number(parts.find((part) => part.type === 'minute')?.value)
        if (
          Number.isInteger(hour) &&
          hour >= 0 &&
          hour < 24 &&
          Number.isInteger(minute) &&
          minute >= 0 &&
          minute < 60
        )
          return `${pad(hour)}:${pad(minute)}`
      } catch {
        // Not a zone here: the device's own clock, below.
      }
    }
  }
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Local midnight on the day named, for handing to a locale formatter. */
export function localMidnight(value: string): Date {
  const parsed = parseIsoDate(value)
  return parsed
    ? new Date(parsed.year, parsed.month - 1, parsed.day)
    : new Date(Number.NaN)
}

export function compareIsoDates(a: string, b: string): number {
  return utcMidnight(a) - utcMidnight(b)
}

/** Whole days from `from` to `to`, negative for a date already gone. */
export function daysBetween(from: string, to: string): number {
  return compareIsoDates(to, from) / DAY_MS
}

export function addDays(value: string, amount: number): string {
  const parsed = parseIsoDate(value)
  if (!parsed) return value
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day))
  date.setUTCDate(date.getUTCDate() + Math.trunc(amount))
  return isoDate(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  )
}

/** Whole months, landing on a real day when the target month is shorter. */
export function addMonths(value: string, amount: number): string {
  const parsed = parseIsoDate(value)
  if (!parsed) return value
  const target = parsed.year * 12 + parsed.month - 1 + Math.trunc(amount)
  const year = Math.floor(target / 12)
  const month = (((target % 12) + 12) % 12) + 1
  return isoDate(year, month, Math.min(parsed.day, daysInMonth(year, month)))
}

/** Whole years, landing on 28 February when the day was 29 February. */
export function addYears(value: string, amount: number): string {
  return addMonths(value, Math.trunc(amount) * 12)
}

/** Monday 1 to Sunday 7, ISO 8601's numbering, for a real date; NaN otherwise. */
export function isoWeekday(value: string): number {
  const parsed = parseIsoDate(value)
  if (!parsed) return Number.NaN
  const weekday = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day),
  ).getUTCDay()
  return weekday === 0 ? 7 : weekday
}

/**
 * The day it is in the Netherlands at `at`, for a server that has no device
 * calendar to ask. Central European Time, with summer time from 01:00 UTC on
 * March's last Sunday to 01:00 UTC on October's last Sunday (the EU rule), so
 * it needs no time-zone database.
 */
export function amsterdamIsoDate(at: Date | number = Date.now()): string {
  const ms = new Date(at).getTime()
  const year = new Date(ms).getUTCFullYear()
  const summer =
    ms >= lastSundayAtOneUtc(year, 3) && ms < lastSundayAtOneUtc(year, 10)
  const local = new Date(ms + (summer ? 2 : 1) * 3_600_000)
  return isoDate(
    local.getUTCFullYear(),
    local.getUTCMonth() + 1,
    local.getUTCDate(),
  )
}

function lastSundayAtOneUtc(year: number, month: number): number {
  const last = daysInMonth(year, month)
  const weekday = new Date(Date.UTC(year, month - 1, last)).getUTCDay()
  return Date.UTC(year, month - 1, last - weekday, 1)
}

/**
 * Whole months from `from` to `to`, never below zero.
 *
 * A part month counts: a target 40 days out is two months to save for, not one,
 * because the last contribution has to have somewhere to land.
 */
export function monthsUntil(from: string, to: string): number {
  const start = parseIsoDate(from)
  const end = parseIsoDate(to)
  if (!start || !end) return 0
  let months = (end.year - start.year) * 12 + (end.month - start.month)
  if (end.day > start.day) months += 1
  return Math.max(0, months)
}

export function monthStart(value: string): string {
  const parsed = parseIsoDate(value)
  return parsed ? isoDate(parsed.year, parsed.month, 1) : value
}

/** The Monday on or before a day. Both of Gather's languages start there. */
export function mondayStart(value: string): string {
  const parsed = parseIsoDate(value)
  if (!parsed) return value
  const weekday = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day),
  ).getUTCDay()
  return addDays(value, -((weekday + 6) % 7))
}

/** The seven days of a day's Monday-first week. */
export function weekOf(value: string): string[] {
  const start = mondayStart(value)
  return Array.from({ length: 7 }, (_, index) => addDays(start, index))
}

/**
 * The month holding a day, as a calendar draws it: six Monday-first rows of
 * seven, `null` where a cell belongs to another month.
 *
 * Always six. A grid that is five rows in one month and six in the next makes a
 * sheet jump when you page through it, and the empty row costs nothing.
 */
export function monthGrid(value: string): (string | null)[][] {
  const first = monthStart(value)
  const parsed = parseIsoDate(first)
  if (!parsed) return []
  const start = mondayStart(first)
  const last = isoDate(
    parsed.year,
    parsed.month,
    daysInMonth(parsed.year, parsed.month),
  )
  const cells = Array.from({ length: 42 }, (_, index) => addDays(start, index))
  return Array.from({ length: 6 }, (_, row) =>
    cells
      .slice(row * 7, row * 7 + 7)
      .map((day) =>
        compareIsoDates(day, first) < 0 || compareIsoDates(day, last) > 0
          ? null
          : day,
      ),
  )
}

/** `HH:MM` for a count of minutes since midnight. */
export function minutesToClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
