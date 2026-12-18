/**
 * What Tasks means by a date: the weekend shortcut and how a due date reads.
 * The date arithmetic itself is `@gather/core/civil-date`.
 */
import {
  addDays,
  clockIn,
  compareIsoDates,
  daysBetween,
  localMidnight,
  todayIn,
} from './civilDate'

/**
 * The coming Saturday — and today, if today *is* Saturday.
 *
 * Sunday counts as still being the weekend rather than as six days early: a
 * person tapping "This weekend" on a Sunday means today, not next week.
 */
export function weekendFrom(iso: string): string {
  const weekday = localMidnight(iso).getDay()
  if (weekday === 0 || weekday === 6) return iso
  return addDays(iso, 6 - weekday)
}

const DUE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Whether a value is a due time: `HH:MM` on the 24-hour clock (APP-1259). */
export function isDueTime(value: string): boolean {
  return DUE_TIME.test(value)
}

/** Where a Group's clock is: its day and its minute, `HH:MM`. */
export interface ClockNow {
  today: string
  time: string
}

/** The Group's day and minute at `at`, falling back as `todayIn` does. */
export function nowIn(
  timeZone: string | undefined,
  at: Date | number = new Date(),
): ClockNow {
  return { today: todayIn(timeZone, at), time: clockIn(timeZone, at) }
}

/**
 * Whether a task is overdue. An all-day task is overdue from the day after its
 * due date. A timed one (APP-1259) also once the Group's clock is past its
 * minute on that day; without `now`, it is read as all-day.
 */
export function isOverdue(
  due: string,
  today: string,
  dueTime?: string,
  now?: string,
): boolean {
  const days = daysBetween(today, due)
  if (days !== 0) return days < 0
  return dueTime !== undefined && now !== undefined && now > dueTime
}

/** `isOverdue` for a task and the Group's clock. */
export function taskOverdue(
  task: { dueDate?: string; dueTime?: string },
  now: ClockNow,
): boolean {
  return (
    task.dueDate !== undefined &&
    isOverdue(task.dueDate, now.today, task.dueTime, now.time)
  )
}

/**
 * Two tasks by when they are due: the earlier day first, undated last, and on
 * one day the timed ones by their time before the all-day ones. Zero when
 * they are due alike, for the caller's own tie-break.
 */
export function byDue(
  a: { dueDate?: string; dueTime?: string },
  b: { dueDate?: string; dueTime?: string },
): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === undefined) return 1
    if (b.dueDate === undefined) return -1
    return compareIsoDates(a.dueDate, b.dueDate)
  }
  if (a.dueTime === b.dueTime) return 0
  if (a.dueTime === undefined) return 1
  if (b.dueTime === undefined) return -1
  return a.dueTime < b.dueTime ? -1 : 1
}

/**
 * How a due date reads on a row.
 *
 * Near dates get a word or a weekday, because "Thu" is something a person can
 * act on and "2026-08-27" is something they have to work out. Anything beyond
 * a week gets the actual date — by then the weekday has stopped being useful
 * and started being ambiguous about which Thursday it means.
 *
 * The locale is the *app's*, not the device's: this app has its own language
 * toggle, and a screen that mixes the two reads as a bug (ADR-0011).
 */
export function dueLabel(
  due: string,
  today: string,
  locale: string,
  words: { today: string; tomorrow: string },
): string {
  const offset = daysBetween(today, due)
  if (offset === 0) return words.today
  if (offset === 1) return words.tomorrow
  if (offset > 1 && offset < 7) {
    return localMidnight(due).toLocaleDateString(locale, { weekday: 'short' })
  }
  return localMidnight(due).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
  })
}

/**
 * A due date with its time, when it has one (APP-1259): `Today 14:00`,
 * `Thu 09:30`, `24 Dec`. The time is `HH:MM` as stored, on the Group's clock.
 */
export function dueLabelWithTime(
  due: string,
  dueTime: string | undefined,
  today: string,
  locale: string,
  words: { today: string; tomorrow: string },
): string {
  const day = dueLabel(due, today, locale, words)
  return dueTime ? `${day} ${dueTime}` : day
}
