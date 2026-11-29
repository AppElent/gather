/**
 * Keeping an event's reminders and their scheduled sends in step (APP-333).
 *
 * Each person's reminder for an event is one `scheduledNotifications` row
 * under `eventReminderKey(event)`. Every write that changes when an event
 * happens, who is on it, or what somebody chose ends by calling
 * `syncEventReminders` with the people it may concern (a subscription's
 * refresh hands its events to `syncFeedReminders`, a page at a time), so
 * there is one rule for when a reminder is queued:
 *
 * - the person is on the occurrence, or chose a reminder for the event
 *   themselves (`calendarEventReminders`), and
 * - their reminder for it (`effectiveReminder`) is not off, and
 * - its moment is still ahead.
 *
 * Only the next such occurrence of a repeating event is queued. When it
 * sends, `fireScheduled` calls `syncEventReminder` again, which finds the one
 * after it.
 *
 * Whether the person still wants it — their switch, the Group's mute, still
 * being a Member — is checked when it sends (`lib/notifications.ts`), not here.
 */

import { expandCalendarEvent } from '@gather/core/calendar'
import { addDays, daysBetween, isoDateIn } from '@gather/core/civil-date'
import {
  type EventReminderSetting,
  effectiveReminder,
  eventReminderKey,
  FALLBACK_EVENT_TIME_ZONE,
  reminderHorizon,
  reminderMoment,
} from '@gather/core/event-reminders'
import { isOccurrence } from '@gather/core/event-repeat'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import {
  asException,
  exceptionsOf,
  type NormalizedEvent,
  normalizedEvent,
} from './calendar'
import { cancelScheduled, schedule } from './notifications'

/** Days of occurrences read at once while looking for the next reminder. */
const WINDOW_DAYS = 62

/** The zone an event's wall clock is in: its Group's, or Amsterdam's. */
export function eventTimeZone(group: Doc<'groups'>): string {
  return group.timeZone ?? FALLBACK_EVENT_TIME_ZONE
}

/** This person's own choice for the event, if they made one. */
export async function reminderRowOf(
  ctx: QueryCtx,
  eventId: Id<'calendarEvents'>,
  userId: Id<'users'>,
) {
  return await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_event_user', (q) =>
      q.eq('eventId', eventId).eq('userId', userId),
    )
    .first()
}

/**
 * Everybody an event's reminders may concern: the people on it, on any
 * occurrence edited on its own, and anybody who chose a reminder for it.
 */
export async function reminderAudience(
  ctx: QueryCtx,
  event: Doc<'calendarEvents'>,
): Promise<Id<'users'>[]> {
  const people = new Set<Id<'users'>>(event.assigneeIds ?? [])
  if (event.repeat)
    for (const exception of await exceptionsOf(ctx, event._id))
      for (const id of exception.override?.assigneeIds ?? []) people.add(id)
  const rows = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_event_user', (q) => q.eq('eventId', event._id))
    .collect()
  for (const row of rows) people.add(row.userId)
  return [...people]
}

/**
 * The next reminder this person should get for the event, after `now`: when
 * it goes out and which occurrence it is for. Null when there is none.
 */
export async function nextReminder(
  ctx: QueryCtx,
  event: Doc<'calendarEvents'>,
  calendar: Doc<'calendars'>,
  group: Doc<'groups'>,
  user: Doc<'users'>,
  personal: EventReminderSetting | undefined,
  now: number,
): Promise<{ at: number; occurrence: NormalizedEvent } | null> {
  const zone = eventTimeZone(group)
  const isFor = (occurrence: NormalizedEvent) =>
    typeof personal === 'number' ||
    occurrence.assigneeIds.includes(user._id)
  const at = (occurrence: NormalizedEvent) => {
    const minutes = effectiveReminder(
      occurrence,
      personal,
      user.eventReminderDefault,
    )
    return minutes === null ? null : reminderMoment(occurrence, minutes, zone)
  }
  const base = normalizedEvent(event, calendar)
  if (!event.repeat) {
    if (!isFor(base)) return null
    const moment = at(base)
    return moment !== null && moment > now
      ? { at: moment, occurrence: base }
      : null
  }
  const exceptions = (await exceptionsOf(ctx, event._id)).map(asException)
  // A reminder is at most a week ahead of its occurrence, so the occurrences
  // worth reading start no earlier than today, or the series' first day.
  // An occurrence moved earlier than the first day counts as the first.
  const nowDate = isoDateIn(zone)(now)
  let first = base.date
  for (const exception of exceptions) {
    const moved = exception.override?.date
    // An exception a series edit left behind is no occurrence any more.
    if (
      moved &&
      moved < first &&
      isOccurrence(event.repeat, base.date, exception.occurrenceDate)
    )
      first = moved
  }
  const today = first > nowDate ? first : nowDate
  // A rule can skip long gaps (every 18 months, every 3 years, 29 February,
  // day 31), so the stretch read is long enough for its next one: about four
  // of its periods. A long stretch has few occurrences, so it is read at once.
  const period = { day: 1, week: 7, month: 31, year: 366 }[event.repeat.unit]
  const stretch = event.repeat.every * period * 4 + 8
  const usual = daysBetween(today, reminderHorizon(today))
  const horizon = addDays(today, Math.max(usual, stretch))
  const window =
    stretch > WINDOW_DAYS * 4 ? daysBetween(today, horizon) : WINDOW_DAYS
  for (let from = today; from < horizon; from = addDays(from, window)) {
    const occurrences = expandCalendarEvent(
      base,
      exceptions,
      from,
      addDays(from, window + 8),
    )
    // An occurrence moved on its own can come out of order: the earliest.
    let best: { at: number; occurrence: NormalizedEvent } | null = null
    for (const occurrence of occurrences) {
      if (!isFor(occurrence)) continue
      const moment = at(occurrence)
      if (moment !== null && moment > now && (!best || moment < best.at))
        best = { at: moment, occurrence }
    }
    if (best) return best
  }
  // Somebody on one occurrence only may be on one past the stretch read.
  const own = exceptions
    .filter((e) => !e.cancelled && e.override?.assigneeIds?.includes(user._id))
    .map((e) => e.override?.date ?? e.occurrenceDate)
    .filter((date) => date >= horizon)
    .sort()
  // The earliest moment, as above: offsets differ between occurrences.
  let best: { at: number; occurrence: NormalizedEvent } | null = null
  for (const date of own)
    for (const occurrence of expandCalendarEvent(
      base,
      exceptions,
      date,
      addDays(date, 1),
    )) {
      if (!isFor(occurrence)) continue
      const moment = at(occurrence)
      if (moment !== null && moment > now && (!best || moment < best.at))
        best = { at: moment, occurrence }
    }
  return best
}

/**
 * Queue or withdraw one person's reminder for an event as it now is. An
 * event that is gone withdraws it.
 */
export async function syncEventReminder(
  ctx: MutationCtx,
  eventId: Id<'calendarEvents'>,
  userId: Id<'users'>,
  now = Date.now(),
): Promise<void> {
  const key = eventReminderKey(eventId)
  const event = await ctx.db.get(eventId)
  const calendar = event && (await ctx.db.get(event.calendarId))
  const group = calendar && (await ctx.db.get(calendar.groupId))
  const user = await ctx.db.get(userId)
  if (!event || !calendar || !group || !user || user.deletedAt) {
    await cancelScheduled(ctx, userId, key)
    return
  }
  const row = await reminderRowOf(ctx, eventId, userId)
  const next = await nextReminder(
    ctx,
    event,
    calendar,
    group,
    user,
    row?.minutes,
    now,
  )
  if (!next) {
    await cancelScheduled(ctx, userId, key)
    return
  }
  await schedule(
    ctx,
    userId,
    next.at,
    {
      kind: 'eventReminder',
      groupId: group._id,
      target: {
        type: 'event',
        id: eventId,
        ...(next.occurrence.occurrenceDate
          ? { occurrenceDate: next.occurrence.occurrenceDate }
          : {}),
      },
    },
    key,
  )
}

/** Sync each of these people's reminders for the event. */
export async function syncEventReminders(
  ctx: MutationCtx,
  eventId: Id<'calendarEvents'>,
  userIds: Iterable<Id<'users'>>,
): Promise<void> {
  const event = await ctx.db.get(eventId)
  const people = new Set(userIds)
  if (event) for (const id of await reminderAudience(ctx, event)) people.add(id)
  for (const userId of people) await syncEventReminder(ctx, eventId, userId)
}

/**
 * The people an event should have a queued reminder for who have none: the
 * events stored before reminders existed (`backfillEventReminders`).
 */
export async function missingEventReminders(
  ctx: QueryCtx,
  event: Doc<'calendarEvents'>,
  now = Date.now(),
): Promise<Id<'users'>[]> {
  const calendar = await ctx.db.get(event.calendarId)
  const group = calendar && (await ctx.db.get(calendar.groupId))
  if (!calendar || !group) return []
  // Most stored events are one-offs that are over: nobody to remind.
  const today = isoDateIn(eventTimeZone(group))(now)
  if (!event.repeat && (event.endDate ?? event.date) < today) return []
  const key = eventReminderKey(event._id)
  const missing: Id<'users'>[] = []
  for (const userId of await reminderAudience(ctx, event)) {
    const user = await ctx.db.get(userId)
    if (!user || user.deletedAt) continue
    const queued = await ctx.db
      .query('scheduledNotifications')
      .withIndex('by_user_and_key', (q) =>
        q.eq('userId', userId).eq('dedupeKey', key),
      )
      .first()
    if (queued) continue
    const row = await reminderRowOf(ctx, event._id, userId)
    const next = await nextReminder(
      ctx,
      event,
      calendar,
      group,
      user,
      row?.minutes,
      now,
    )
    if (next) missing.push(userId)
  }
  return missing
}

/**
 * An event about to be deleted: withdraw every send for it and delete the
 * choices people made for it.
 */
export async function dropEventReminders(
  ctx: MutationCtx,
  event: Doc<'calendarEvents'>,
): Promise<void> {
  const key = eventReminderKey(event._id)
  for (const userId of await reminderAudience(ctx, event))
    await cancelScheduled(ctx, userId, key)
  const rows = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_event_user', (q) => q.eq('eventId', event._id))
    .collect()
  for (const row of rows) await ctx.db.delete(row._id)
}

/**
 * Copy the choices people made for a series to the series split off it
 * ("this and following"), so a reminder somebody set keeps going.
 */
export async function copyEventReminders(
  ctx: MutationCtx,
  from: Id<'calendarEvents'>,
  to: Id<'calendarEvents'>,
): Promise<void> {
  const rows = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_event_user', (q) => q.eq('eventId', from))
    .collect()
  for (const row of rows)
    await ctx.db.insert('calendarEventReminders', {
      eventId: to,
      userId: row.userId,
      minutes: row.minutes,
    })
}

/**
 * A departing Member's choices for one Group's events go with them, sends
 * included (`detachFromGroup`).
 */
export async function dropMemberEventReminders(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
): Promise<void> {
  const rows = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  for (const row of rows) {
    const event = await ctx.db.get(row.eventId)
    const calendar = event && (await ctx.db.get(event.calendarId))
    if (calendar && calendar.groupId !== groupId) continue
    await cancelScheduled(ctx, userId, eventReminderKey(row.eventId))
    await ctx.db.delete(row._id)
  }
}

/**
 * Every event this person's default may reach, for when they change it: the
 * ones they are on from today, the repeating ones they are on, and every one
 * they already have a send or a choice for. Bounded per calendar.
 */
export async function eventsOfPerson(
  ctx: QueryCtx,
  user: Doc<'users'>,
  now: number,
): Promise<Id<'calendarEvents'>[]> {
  const found = new Set<Id<'calendarEvents'>>()
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', user._id))
    .collect()
  for (const membership of memberships) {
    const group = await ctx.db.get(membership.groupId)
    if (!group) continue
    const today = isoDateIn(eventTimeZone(group))(now)
    const calendars = await ctx.db
      .query('calendars')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    for (const calendar of calendars) {
      const [upcoming, series] = await Promise.all([
        ctx.db
          .query('calendarEvents')
          .withIndex('by_calendar_date', (q) =>
            q.eq('calendarId', calendar._id).gte('date', today),
          )
          .take(MAX_EVENTS_PER_CALENDAR),
        ctx.db
          .query('calendarEvents')
          .withIndex('by_calendar_repeat', (q) =>
            q.eq('calendarId', calendar._id).gte('repeat.unit', 'day'),
          )
          .take(MAX_EVENTS_PER_CALENDAR),
      ])
      for (const event of [...upcoming, ...series])
        if (event.assigneeIds?.includes(user._id)) found.add(event._id)
    }
  }
  const rows = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_user', (q) => q.eq('userId', user._id))
    .collect()
  for (const row of rows) found.add(row.eventId)
  const queued = await ctx.db
    .query('scheduledNotifications')
    .withIndex('by_user_and_key', (q) =>
      q.eq('userId', user._id).gte('dedupeKey', 'event:').lt('dedupeKey', 'event;'),
    )
    .collect()
  for (const row of queued)
    if (row.payload.target.type === 'event') found.add(row.payload.target.id)
  return [...found]
}

/** Events read per calendar when a default changes. */
const MAX_EVENTS_PER_CALENDAR = 500
