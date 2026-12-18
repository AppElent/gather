/**
 * How the dashboard reads (APP-647, `designs/tv/tv_final.md`), decided
 * without React so a test can hold every rule at a fixed moment. Nothing here
 * reads the clock; the screen passes the Group's day and minute in.
 */
import {
  addDays,
  compareIsoDates,
  daysBetween,
  minutesToClock,
  parseIsoDate,
} from '@gather/core/civil-date'
import {
  formatGroceryAmount,
  type GroceryUnit,
  type GroceryUnitWords,
} from '@gather/core/groceries'
import { fmt, plural } from '@gather/core/i18n'
import type { Messages } from '@gather/core/messages'
import { isOverdue } from '@gather/core/task-dates'
import { runtimeTimeZone } from '@gather/core/time-zones'

type Words = Messages['tv']['dashboard']

export interface TvEvent {
  id: string
  date: string
  title: string
  allDay: boolean
  startMinutes?: number
  endMinutes?: number
  who: string[]
}

export type AgendaRow =
  | { kind: 'head'; key: string; label: string }
  | {
      kind: 'event'
      key: string
      time: string
      title: string
      who: string
      /** The event on now, or else the next one today. */
      current: boolean
    }

/**
 * The id of today's event that is on now, or the next one to start; null when
 * today has nothing timed left.
 */
export function currentEventId(
  events: readonly TvEvent[],
  today: string,
  nowMinutes: number,
): string | null {
  const timed = events.filter(
    (event) =>
      event.date === today && !event.allDay && event.startMinutes !== undefined,
  )
  const onNow = timed.find(
    (event) =>
      (event.startMinutes ?? 0) <= nowMinutes &&
      nowMinutes < (event.endMinutes ?? (event.startMinutes ?? 0) + 1),
  )
  if (onNow) return onNow.id
  return timed.find((event) => (event.startMinutes ?? 0) > nowMinutes)?.id ?? null
}

/** Today's timed events that have not started yet. */
export function eventsLeftToday(
  events: readonly TvEvent[],
  today: string,
  nowMinutes: number,
): number {
  return events.filter(
    (event) =>
      event.date === today &&
      !event.allDay &&
      (event.startMinutes ?? 0) > nowMinutes,
  ).length
}

/** The agenda panel: a heading per day that has events, then its events. */
export function agendaRows(
  events: readonly TvEvent[],
  today: string,
  nowMinutes: number,
  words: Words,
): AgendaRow[] {
  const current = currentEventId(events, today, nowMinutes)
  const days = [
    { date: today, label: words.today },
    { date: addDays(today, 1), label: words.tomorrow },
  ]
  return days.flatMap(({ date, label }) => {
    const ofDay = events.filter((event) => event.date === date)
    if (ofDay.length === 0) return []
    return [
      { kind: 'head' as const, key: `head-${date}`, label },
      ...ofDay.map((event) => ({
        kind: 'event' as const,
        key: event.id,
        time:
          event.allDay || event.startMinutes === undefined
            ? words.allDay
            : minutesToClock(event.startMinutes),
        title: event.title,
        who: event.who.join(', '),
        current: event.id === current,
      })),
    ]
  })
}

/** The line under the day: the Group, and what is left of today. */
export function daySubtitle(
  groupName: string,
  left: number,
  locale: string,
  words: Words,
): string {
  const rest =
    left === 0 ? words.nothingElseToday : plural(locale, left, words.moreToday)
  return `${groupName} · ${rest}`
}

function capitalised(value: string): string {
  return value.charAt(0).toLocaleUpperCase() + value.slice(1)
}

/** A civil date as a UTC midnight, for a formatter told `timeZone: 'UTC'`. */
function utcDate(value: string): Date {
  const parts = parseIsoDate(value)
  return new Date(
    parts ? Date.UTC(parts.year, parts.month - 1, parts.day) : Number.NaN,
  )
}

/** "Maandag 23 november", "Monday 23 November". */
export function dayTitle(today: string, locale: string): string {
  const date = utcDate(today)
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(date)
  return capitalised(
    `${format({ weekday: 'long' })} ${format({ day: 'numeric' })} ${format({ month: 'long' })}`,
  )
}

/** "Di", "Tue": a weekday short enough for the week row. */
export function shortWeekday(date: string, locale: string): string {
  return capitalised(
    new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short' })
      .format(utcDate(date))
      .replace(/\.$/, ''),
  )
}

export interface TvMeal {
  date: string
  title: string
  prepMinutes?: number
}

export interface MealsView {
  tonight: { title: string; sub: string; planned: boolean }
  week: { key: string; day: string; meal: string; planned: boolean }[]
}

/** Tonight large, then the six days after it, unplanned ones included. */
export function mealsView(
  meals: readonly TvMeal[],
  today: string,
  locale: string,
  words: Words,
): MealsView {
  const on = (date: string) => meals.find((meal) => meal.date === date)
  const tonight = on(today)
  return {
    tonight: tonight
      ? {
          title: tonight.title,
          sub:
            tonight.prepMinutes !== undefined
              ? fmt(words.prepMinutes, { minutes: tonight.prepMinutes })
              : '',
          planned: true,
        }
      : { title: words.nothingPlanned, sub: words.planOnPhone, planned: false },
    week: Array.from({ length: 6 }, (_, index) => {
      const date = addDays(today, index + 1)
      const meal = on(date)
      return {
        key: date,
        day: shortWeekday(date, locale),
        meal: meal ? meal.title : words.nothingYet,
        planned: meal !== undefined,
      }
    }),
  }
}

/** A grocery item's amount, trailing its name; empty when there is none. */
export function groceryAmount(
  item: { quantity?: number; unit?: GroceryUnit },
  locale: string,
  units: GroceryUnitWords,
): string {
  return formatGroceryAmount(item.quantity, item.unit, locale, units) ?? ''
}

/**
 * What trails a task: how many days late it is, else whose it is and its due
 * time, else "today". A timed task due today (APP-1259) is late once the
 * Group's clock, `minutes` after midnight, is past its minute.
 */
export function taskMeta(
  task: { dueDate: string; dueTime?: string; assignee?: string },
  today: string,
  minutes: number,
  locale: string,
  words: Words,
): { text: string; late: boolean } {
  if (compareIsoDates(task.dueDate, today) < 0)
    return {
      text: plural(locale, daysBetween(task.dueDate, today), words.late),
      late: true,
    }
  const late = isOverdue(task.dueDate, today, task.dueTime, minutesToClock(minutes))
  if (task.dueTime === undefined)
    return { text: task.assignee ?? words.dueToday, late }
  return {
    text: task.assignee ? `${task.assignee} · ${task.dueTime}` : task.dueTime,
    late,
  }
}

/**
 * The Group's day and minute at a moment, in its time zone: what the screen
 * asks Convex with and draws the clock from. The TV's own zone when the
 * Group has none or the runtime does not know it.
 */
export function groupClock(
  timeZone: string | undefined,
  at: Date,
): { today: string; minutes: number; label: string } {
  const runtime = timeZone ? runtimeTimeZone(timeZone) : null
  if (runtime) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: runtime,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).formatToParts(at)
      const part = (type: string) =>
        parts.find((each) => each.type === type)?.value ?? ''
      const hour = Number(part('hour')) % 24
      const minute = Number(part('minute'))
      const today = `${part('year')}-${part('month')}-${part('day')}`
      if (parseIsoDate(today) && Number.isInteger(hour) && Number.isInteger(minute))
        return clock(today, hour * 60 + minute)
    } catch {
      // Not a zone here: the TV's own clock, below.
    }
  }
  const today = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  return clock(today, at.getHours() * 60 + at.getMinutes())
}

function clock(today: string, minutes: number) {
  return { today, minutes, label: minutesToClock(minutes) }
}
