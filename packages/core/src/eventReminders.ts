/**
 * An event's reminder (APP-333): how long before an event a person hears of
 * it. Decided 16 Sept: 15 minutes before a timed event by default, chosen per
 * person, or off; an all-day event has none unless somebody sets one.
 *
 * A reminder is personal. Each person has a default (`users.eventReminderDefault`)
 * and may set one event differently for themselves (`calendarEventReminders`).
 * The people on an event get their own reminder; anybody else gets one only
 * when they set it for themselves, so the creator of an event, or somebody
 * reading a subscribed calendar, is reminded only when they ask.
 *
 * An event's day and times are the Group's wall clock: its time zone
 * (`groups.timeZone`), or Amsterdam where the Group has none, since a phone's
 * own zone is not something the server can know.
 *
 * Dependency-free on purpose (ADR-0016): the server and the phone both read it.
 */

import { addDays, minutesToClock } from './civilDate'
import { fmt } from './i18n'
import { clockMoment } from './taskReminders'

/** Minutes before, or `off`: what a person chose. */
export type EventReminderSetting = number | 'off'

/** The default where a person chose none: 15 minutes before (16 Sept). */
export const DEFAULT_EVENT_REMINDER = 15

/** The choices for a timed event, in minutes before its start. */
export const TIMED_REMINDER_CHOICES = [0, 5, 15, 30, 60, 1440] as const

/**
 * The choices for an all-day event: on the morning of the day, or the
 * morning before. An all-day event has no start time, so its reminder is
 * read from 08:00 on its first day (`ALL_DAY_REMINDER_MINUTES`).
 */
export const ALL_DAY_REMINDER_CHOICES = [0, 1440] as const

/** 08:00: the moment an all-day event's reminder counts back from. */
export const ALL_DAY_REMINDER_MINUTES = 8 * 60

/** The longest a reminder may be ahead of its event: one week. */
export const MAX_REMINDER_MINUTES = 7 * 24 * 60

/** Where a Group has no time zone of its own (`groups.timeZone`). */
export const FALLBACK_EVENT_TIME_ZONE = 'Europe/Amsterdam'

/** The dedupe key an event's reminder is scheduled under, per person. */
export function eventReminderKey(eventId: string): string {
  return `event:${eventId}:reminder`
}

export function isEventReminderSetting(
  value: unknown,
): value is EventReminderSetting {
  return (
    value === 'off' ||
    (typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= MAX_REMINDER_MINUTES)
  )
}

/**
 * How many minutes before the event this person hears of it, or null for
 * no reminder. Their own choice for the event wins; otherwise a timed event
 * takes their default and an all-day one has none.
 */
export function effectiveReminder(
  event: { allDay: boolean },
  personal: EventReminderSetting | undefined,
  personDefault: EventReminderSetting | undefined,
): number | null {
  const chosen =
    personal ??
    (event.allDay ? 'off' : (personDefault ?? DEFAULT_EVENT_REMINDER))
  return chosen === 'off' ? null : chosen
}

/** The occurrence a reminder counts back from. */
export interface ReminderOccurrence {
  date: string
  allDay: boolean
  startMinutes?: number
}

/** When the occurrence starts, in ms since the epoch, in the Group's zone. */
export function occurrenceStart(
  occurrence: ReminderOccurrence,
  timeZone: string,
): number {
  const minutes =
    occurrence.allDay || occurrence.startMinutes === undefined
      ? ALL_DAY_REMINDER_MINUTES
      : occurrence.startMinutes
  return clockMoment({
    date: occurrence.date,
    time: minutesToClock(minutes),
    timeZone,
  })
}

/** When a reminder `minutes` before the occurrence goes out. */
export function reminderMoment(
  occurrence: ReminderOccurrence,
  minutes: number,
  timeZone: string,
): number {
  return occurrenceStart(occurrence, timeZone) - minutes * 60_000
}

/** The words a reminder choice is said in, from `calendar.reminder`. */
export interface ReminderChoiceWords {
  none: string
  atTime: string
  minutesBefore: string
  hourBefore: string
  hoursBefore: string
  dayBefore: string
  daysBefore: string
  allDayOnDay: string
  allDayDayBefore: string
  allDayDaysBefore: string
}

/** A choice as the Reminder row and sheet say it: "15 min before". */
export function reminderChoiceLabel(
  setting: EventReminderSetting,
  allDay: boolean,
  words: ReminderChoiceWords,
): string {
  if (setting === 'off') return words.none
  const clock = minutesToClock(ALL_DAY_REMINDER_MINUTES)
  if (allDay) {
    if (setting === 0) return fmt(words.allDayOnDay, { time: clock })
    const days = Math.round(setting / 1440)
    return days <= 1
      ? fmt(words.allDayDayBefore, { time: clock })
      : fmt(words.allDayDaysBefore, { time: clock, count: String(days) })
  }
  if (setting === 0) return words.atTime
  if (setting % 1440 === 0)
    return setting === 1440
      ? words.dayBefore
      : fmt(words.daysBefore, { count: String(setting / 1440) })
  if (setting % 60 === 0)
    return setting === 60
      ? words.hourBefore
      : fmt(words.hoursBefore, { count: String(setting / 60) })
  return fmt(words.minutesBefore, { count: String(setting) })
}

/** The choices the sheet offers, with this person's current one kept. */
export function reminderChoices(
  allDay: boolean,
  current: EventReminderSetting | undefined,
): EventReminderSetting[] {
  const base: EventReminderSetting[] = [
    'off',
    ...(allDay ? ALL_DAY_REMINDER_CHOICES : TIMED_REMINDER_CHOICES),
  ]
  if (typeof current === 'number' && !base.includes(current))
    base.push(current)
  return base.sort((a, b) =>
    a === 'off' ? -1 : b === 'off' ? 1 : (a as number) - (b as number),
  )
}

/** The words a reminder push is said in, from `notifications.eventReminder`. */
export interface EventReminderPushWords {
  now: string
  inMinutes: string
  inHours: string
  inDays: string
  allDay: string
}

/**
 * The title of a reminder push: "Swimming lesson · in 15 min", read from the
 * minutes the person chose rather than the clock, so a send a few seconds
 * late still says what they asked for.
 */
export function eventReminderTitle(
  title: string,
  minutes: number,
  allDay: boolean,
  words: EventReminderPushWords,
): string {
  // An all-day reminder comes at 08:00: on the day it is "now", before it in
  // whole days.
  if (minutes === 0 || (allDay && minutes < 1440))
    return fmt(words.now, { title })
  if (allDay)
    return fmt(words.inDays, {
      title,
      count: String(Math.floor(minutes / 1440)),
    })
  if (minutes % 1440 === 0)
    return fmt(words.inDays, { title, count: String(minutes / 1440) })
  if (minutes % 60 === 0)
    return fmt(words.inHours, { title, count: String(minutes / 60) })
  return fmt(words.inMinutes, { title, count: String(minutes) })
}

/** "09:30 · Sports centre pool", or "All day · …", or the Group's name. */
export function eventReminderBody(
  occurrence: ReminderOccurrence & { location?: string },
  groupName: string,
  words: Pick<EventReminderPushWords, 'allDay'>,
): string {
  const when =
    occurrence.allDay || occurrence.startMinutes === undefined
      ? words.allDay
      : minutesToClock(occurrence.startMinutes)
  const where = occurrence.location?.trim() || groupName
  return `${when} · ${where}`
}

/**
 * The day after which a repeating event's next reminder is looked for no
 * further: a yearly event's next occurrence is at most a year and a day off.
 */
export function reminderHorizon(today: string): string {
  return addDays(today, 400)
}
