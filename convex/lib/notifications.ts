/**
 * Push notifications, as the rest of the backend calls them (APP-298).
 *
 * Three helpers, each run inside the caller's own mutation so a notification
 * is queued in the same transaction as the change that caused it:
 *
 * - `notify(ctx, userIds, payload)` sends now.
 * - `schedule(ctx, userId, at, payload, dedupeKey)` sends at `at` through the
 *   Convex scheduler. Scheduling a key again replaces the earlier send.
 * - `cancelScheduled(ctx, userId, dedupeKey)` withdraws it.
 *
 * ## Checked when it sends
 *
 * Nothing about whether a person *wants* a notification is decided when it is
 * queued. When it goes out, `queueDelivery` reads the person's switches, their
 * membership of the payload's Group and its mute, and the record itself; any
 * of them saying no sends nothing. So a switch turned off, a Group muted or
 * left, or a task deleted after a reminder was set all silence it, without
 * the code that set the reminder having to know.
 *
 * ## One record, one send
 *
 * A scheduled send is one `scheduledNotifications` row per (person, key). A
 * new `schedule` for the key cancels the pending job and bumps the row's
 * `generation`; the job carries the generation it was scheduled with and sends
 * only when the row still has it. A job that had already started when it was
 * replaced therefore does nothing, and a cancelled key has no row to match.
 */

import { minutesToClock } from '@gather/core/civil-date'
import {
  DAILY_PUSH_KINDS,
  type DailyPushKind,
  dailyPushSendDay,
} from '@gather/core/daily-pushes'
import { isEnergyCheapestPush } from '@gather/core/energy'
import { energyCheapestPushMessage } from '@gather/core/energy-present'
import {
  effectiveReminder,
  eventReminderBody,
  eventReminderTitle,
} from '@gather/core/event-reminders'
import { fmt } from '@gather/core/i18n'
import { en, nl } from '@gather/core/messages'
import {
  assignmentBody,
  DEVICES_PATH,
  mayNotify,
  type NotificationKind,
  notificationPath,
  shortDay,
} from '@gather/core/notifications'
import { TASK_REMINDER_CATEGORY } from '@gather/core/task-reminders'
import { occurrenceOf as occurrenceOfTask } from '@gather/core/task-repeat'
import type { Infer } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { type NormalizedEvent, normalizedEvent, occurrenceOf } from './calendar'
import { dailyPushContent } from './dailyPushContent'
import { priceDay } from './energyPriceDay'
import { priceFeedOf } from './energyPriceRows'
import { primarySiteOf } from './energyUsage'
import { kitDelivery } from './kitDelivery'
import type { notificationPayloadValidator } from './notificationFields'

export type NotificationPayload = Infer<typeof notificationPayloadValidator>

/** Longest `dedupeKey` a caller may use; keys are ids and short prefixes. */
export const MAX_DEDUPE_KEY = 200

/** How many people one `notify` may reach: a Group-sized audience. */
export const MAX_RECIPIENTS = 100

/** One Expo push message, as `sendPush` posts it. */
export interface PushMessage {
  to: string
  title: string
  body: string
  // `occurrence`: a repeating task's reminder names the occurrence it is
  // about, so its Done button completes nothing once that was done (APP-2204).
  data: { url: string; occurrence?: string | null }
  sound: 'default'
  /** The iOS category, for a notification with actions (a task's Done). */
  categoryId?: string
}

const MESSAGES = { en, nl } as const

/**
 * The record behind a payload, when it still exists in the payload's Group:
 * its title and the Group it lives in. Null means there is nothing to tell.
 */
async function recordOf(
  ctx: QueryCtx,
  payload: NotificationPayload,
): Promise<DeliveryRecord | null> {
  let title: string
  let groupId: Id<'groups'>
  let task: Doc<'tasks'> | undefined
  let event: NormalizedEvent | undefined
  if (payload.target.type === 'task') {
    const found = await ctx.db.get(payload.target.id)
    if (!found) return null
    // A reminder for a task already done has nothing left to remind of.
    if (found.done && payload.kind === 'taskReminder') return null
    const list = await ctx.db.get(found.listId)
    if (!list) return null
    task = found
    title = found.title
    groupId = list.groupId
  } else if (payload.target.type === 'event') {
    const found = await ctx.db.get(payload.target.id)
    if (!found) return null
    const calendar = await ctx.db.get(found.calendarId)
    if (!calendar) return null
    // One occurrence of a repeating event (APP-333): as it is now, and
    // nothing when it was cancelled on its own.
    const occurrenceDate = payload.target.occurrenceDate
    const occurrence =
      found.repeat && occurrenceDate
        ? await occurrenceOf(ctx, found, calendar, occurrenceDate)
        : normalizedEvent(found, calendar)
    if (!occurrence) return null
    event = occurrence
    title = occurrence.title
    groupId = calendar.groupId
  } else {
    // Energy's push and the daily pushes have no record to name
    // (`energyDelivery`, `dailyDelivery`).
    return null
  }
  if (groupId !== payload.groupId) return null
  const group = await ctx.db.get(groupId)
  return group ? { title, group, task, event } : null
}

/** What a send reads about its record, when it sends. */
interface DeliveryRecord {
  title: string
  group: Doc<'groups'>
  task?: Doc<'tasks'>
  /** The event, or the one occurrence of it, a calendar push is about. */
  event?: NormalizedEvent
  /** How many minutes ahead an event reminder was set for, for this person. */
  reminderMinutes?: number
}

/**
 * Whether this person may be sent this payload now: their account is live,
 * they are a Member of its Group and have not muted it, and their switch for
 * its kind is on.
 */
export async function mayDeliver(
  ctx: QueryCtx,
  userId: Id<'users'>,
  payload: NotificationPayload,
): Promise<boolean> {
  const user = await ctx.db.get(userId)
  if (!user || user.deletedAt) return false
  if (payload.kind === 'kitReview') {
    const member = await ctx.db.get(payload.membershipId)
    return (
      member?.kitReminders === true &&
      member.userId === userId &&
      member.groupId === payload.groupId &&
      mayNotify(payload.kind, user.notificationSwitches, member.notificationsMuted)
    )
  }
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  const membership = memberships.find((m) => m.groupId === payload.groupId)
  if (!membership) return false
  // Off until the Member turns it on in this Group (APP-499).
  if (payload.kind === 'energyCheapestHours' && !membership.energyCheapestPush)
    return false
  // Off until the Member turns it on in this Group (APP-1261).
  if (isDailyPushKind(payload.kind) && !membership[payload.kind]?.enabled)
    return false
  return mayNotify(
    payload.kind,
    user.notificationSwitches,
    membership.notificationsMuted,
  )
}

/** Avondoverzicht or Eten vanavond (APP-1261). */
export function isDailyPushKind(kind: NotificationKind): kind is DailyPushKind {
  return (DAILY_PUSH_KINDS as readonly string[]).includes(kind)
}

function bodyOf(
  kind: Exclude<
    NotificationKind,
    'energyCheapestHours' | 'eveningBriefing' | 'dinnerNudge' | 'kitReview'
  >,
  locale: keyof typeof MESSAGES,
  groupName: string,
): string {
  return fmt(MESSAGES[locale].notifications.push[kind], { group: groupName })
}

/**
 * Title and body of one message. A task someone gave you says who and what
 * (APP-302): the Group's name over "{name} gave you a task: {title}, {date}".
 * Everything else is the record's title over its kind and Group.
 */
function messageOf(
  payload: NotificationPayload,
  locale: keyof typeof MESSAGES,
  record: DeliveryRecord,
  giverName: string | null,
): { title: string; body: string } {
  const words = MESSAGES[locale].notifications
  // An event coming up (APP-333): "Swimming lesson · in 15 min" over
  // "09:30 · Sports centre pool".
  if (
    payload.kind === 'eventReminder' &&
    record.event &&
    record.reminderMinutes !== undefined
  )
    return {
      title: eventReminderTitle(
        record.event.title,
        record.reminderMinutes,
        record.event.allDay,
        words.eventReminders.push,
      ),
      body: eventReminderBody(
        record.event,
        record.group.name,
        words.eventReminders.push,
      ),
    }
  // Somebody put you on an event: "Anne added you" over
  // "Parents' evening · Thu 3 Dec 19:30".
  if (payload.kind === 'eventAssignment' && record.event) {
    const name = giverName?.trim() || words.eventReminders.added.someone
    // A whole repeating series has no one day to name; its first may be
    // long past.
    const series =
      !!record.event.repeat &&
      !(payload.target.type === 'event' && payload.target.occurrenceDate)
    const day = series ? null : shortDay(record.event.date, words.short)
    const time =
      series ||
      record.event.allDay ||
      record.event.startMinutes === undefined
        ? null
        : minutesToClock(record.event.startMinutes)
    return {
      title: fmt(words.eventReminders.added.title, { name }),
      body: [record.event.title, [day, time].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(' · '),
    }
  }
  if (payload.kind === 'taskAssignment' && record.task) {
    return {
      title: record.group.name,
      body: assignmentBody(
        MESSAGES[locale].notifications,
        record.task,
        giverName,
      ),
    }
  }
  if (payload.kind === 'kitReview')
    throw new Error('notifications: kit pushes go through kitDelivery')
  if (payload.kind === 'energyCheapestHours')
    throw new Error('notifications: energy pushes go through energyDelivery')
  if (isDailyPushKind(payload.kind))
    throw new Error('notifications: daily pushes go through dailyDelivery')
  return {
    title: record.title,
    body: bodyOf(payload.kind, locale, record.group.name),
  }
}

/** Who caused a notification sent now, named in it (APP-333). */
export interface DeliveryOptions {
  by?: Id<'users'>
  /** Original time of the job, for rechecking a kit reminder's current plan. */
  scheduledAt?: number
}

/** A person's name, while their account is live. */
async function nameOf(ctx: QueryCtx, userId: Id<'users'>) {
  const user = await ctx.db.get(userId)
  return user && !user.deletedAt ? user.name : null
}

/** This person's reminder for the event, in minutes, as it is now. */
async function reminderMinutesOf(
  ctx: QueryCtx,
  userId: Id<'users'>,
  record: DeliveryRecord,
): Promise<number | null> {
  const event = record.event
  const user = await ctx.db.get(userId)
  if (!event || !user) return null
  const row = await ctx.db
    .query('calendarEventReminders')
    .withIndex('by_event_user', (q) =>
      q.eq('eventId', event.eventId).eq('userId', userId),
    )
    .first()
  // A default reminds only the people on it now: someone taken off since it
  // was queued (by leaving the Group, say) is not told.
  if (typeof row?.minutes !== 'number' && !event.assigneeIds.includes(userId))
    return null
  return effectiveReminder(event, row?.minutes, user.eventReminderDefault)
}

/** The name of whoever gave this task, while their account is live. */
async function giverOf(
  ctx: QueryCtx,
  task: Doc<'tasks'> | undefined,
): Promise<string | null> {
  if (!task?.assignmentNotice) return null
  const giver = await ctx.db.get(task.assignmentNotice.by)
  return giver && !giver.deletedAt ? giver.name : null
}

/**
 * Check everything and, if it all says yes, hand this person's messages to
 * `sendPush`. One message per registered phone, each in that phone's Language.
 */
export async function queueDelivery(
  ctx: MutationCtx,
  userId: Id<'users'>,
  payload: NotificationPayload,
  { by, scheduledAt }: DeliveryOptions = {},
): Promise<number> {
  if (!(await mayDeliver(ctx, userId, payload))) return 0
  if (payload.kind === 'kitReview')
    return await kitDelivery(ctx, userId, payload, scheduledAt)
  if (payload.target.type === 'energyPrices')
    return await energyDelivery(ctx, userId, payload, payload.target.day)
  if (isDailyPushKind(payload.kind))
    return await dailyDelivery(ctx, userId, payload, payload.kind)
  const record = await recordOf(ctx, payload)
  if (!record) return 0
  if (payload.kind === 'eventReminder') {
    const minutes = await reminderMinutesOf(ctx, userId, record)
    // Turned off since it was queued: nothing to tell.
    if (minutes === null) return 0
    record.reminderMinutes = minutes
  }
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  if (devices.length === 0) return 0
  // Only a task or an event has a record (`recordOf`).
  if (payload.target.type !== 'task' && payload.target.type !== 'event')
    return 0
  const url = notificationPath(record.group.slug, payload.target)
  const giverName = by ? await nameOf(ctx, by) : await giverOf(ctx, record.task)
  const messages: PushMessage[] = devices.map((device) => ({
    to: device.token,
    ...messageOf(payload, device.locale, record, giverName),
    data: {
      url,
      ...(payload.kind === 'taskReminder' && record.task?.repeat
        ? { occurrence: occurrenceOfTask(record.task) }
        : {}),
    },
    sound: 'default',
    ...(payload.kind === 'taskReminder'
      ? { categoryId: TASK_REMINDER_CATEGORY }
      : {}),
  }))
  await ctx.scheduler.runAfter(0, internal.notifications.sendPush, {
    messages,
  })
  return messages.length
}

/**
 * The cheapest-hours push (APP-499), read when it sends: the Group's address,
 * its prices on `day` as Prices shows them, and the Member's own block length.
 * Nothing goes out when the day's prices are not all in, or the Member turned
 * it off. A tap opens Prices on that day.
 */
async function energyDelivery(
  ctx: MutationCtx,
  userId: Id<'users'>,
  payload: NotificationPayload,
  day: string,
): Promise<number> {
  const group = await ctx.db.get(payload.groupId)
  if (!group) return 0
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  const membership = memberships.find((m) => m.groupId === group._id)
  const setting = membership?.energyCheapestPush
  if (!setting || !isEnergyCheapestPush(setting)) return 0
  const site = await primarySiteOf(ctx, group._id)
  if (!site) return 0
  const [feed, contracts] = await Promise.all([
    priceFeedOf(ctx, site._id),
    ctx.db
      .query('energyContracts')
      .withIndex('by_site_validFrom', (q) => q.eq('siteId', site._id))
      .collect(),
  ])
  const prices = await priceDay(ctx, feed, contracts, day)
  if (!prices) return 0
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  const url = notificationPath(group.slug, { type: 'energyPrices', day })
  const messages: PushMessage[] = []
  for (const device of devices) {
    const message = energyCheapestPushMessage(
      prices,
      setting,
      MESSAGES[device.locale].energy,
      device.locale,
    )
    if (message)
      messages.push({ to: device.token, ...message, data: { url }, sound: 'default' })
  }
  if (messages.length === 0) return 0
  await ctx.scheduler.runAfter(0, internal.notifications.sendPush, {
    messages,
  })
  return messages.length
}

/**
 * Avondoverzicht or Eten vanavond (APP-1261), read when it sends: the
 * Member's setting as it is now, and what the day holds. Nothing goes out
 * when the briefing's day is empty or the Member does not eat along tonight.
 * A tap opens Calendar on tomorrow, tonight's recipe, or the Meal planner on
 * today.
 */
async function dailyDelivery(
  ctx: MutationCtx,
  userId: Id<'users'>,
  payload: NotificationPayload,
  kind: DailyPushKind,
): Promise<number> {
  const target = payload.target
  if (target.type !== 'calendarDay' && target.type !== 'dinner') return 0
  // The kind and its target travel together; a mismatch is not ours.
  if ((kind === 'eveningBriefing') !== (target.type === 'calendarDay'))
    return 0
  const group = await ctx.db.get(payload.groupId)
  if (!group) return 0
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  const membership = memberships.find((m) => m.groupId === group._id)
  if (!membership?.[kind]?.enabled) return 0
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  if (devices.length === 0) return 0
  const content = await dailyPushContent(ctx, kind, group, membership, target.day)
  if (!content) return 0
  const url = notificationPath(group.slug, content.target)
  const messages: PushMessage[] = devices.map((device) => ({
    to: device.token,
    ...content.message(
      MESSAGES[device.locale].notifications.dailyPush,
      device.locale,
    ),
    data: { url },
    sound: 'default',
  }))
  await ctx.scheduler.runAfter(0, internal.notifications.sendPush, {
    messages,
  })
  return messages.length
}

/** The day a daily push goes out on, from the day its target names. */
export function dailySendDayOf(payload: NotificationPayload): string | null {
  if (!isDailyPushKind(payload.kind)) return null
  const target = payload.target
  if (target.type !== 'calendarDay' && target.type !== 'dinner') return null
  return dailyPushSendDay(payload.kind, target.day)
}

/**
 * Tell this person's phones a new Gather TV signed in to their account
 * (APP-1008). An account notice, not a Group's: no switch or Group mute
 * silences it, because a TV sign-in they did not make (ADR-0053 § Device-code
 * phishing) is what it is there to show. A tap opens Devices, where the TV
 * can be signed out. Each phone reads it in its own Language.
 */
export async function notifyTvSignedIn(
  ctx: MutationCtx,
  userId: Id<'users'>,
  tvName: string,
): Promise<number> {
  const user = await ctx.db.get(userId)
  if (!user || user.deletedAt) return 0
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  if (devices.length === 0) return 0
  const messages: PushMessage[] = devices.map((device) => {
    const words = MESSAGES[device.locale].notifications.tvSignedIn
    return {
      to: device.token,
      title: words.title,
      body: fmt(words.body, { name: tvName }),
      data: { url: DEVICES_PATH },
      sound: 'default',
    }
  })
  await ctx.scheduler.runAfter(0, internal.notifications.sendPush, {
    messages,
  })
  return messages.length
}

/** Send a payload to each of these people now, subject to `queueDelivery`. */
export async function notify(
  ctx: MutationCtx,
  userIds: readonly Id<'users'>[],
  payload: NotificationPayload,
  options: DeliveryOptions = {},
): Promise<void> {
  const unique = [...new Set(userIds)]
  if (unique.length > MAX_RECIPIENTS)
    throw new Error(`notify: at most ${MAX_RECIPIENTS} recipients`)
  for (const userId of unique)
    await queueDelivery(ctx, userId, payload, options)
}

function checkKey(dedupeKey: string) {
  if (!dedupeKey || dedupeKey.length > MAX_DEDUPE_KEY)
    throw new Error('notifications: dedupeKey must be 1–200 characters')
}

async function rowsFor(
  ctx: QueryCtx,
  userId: Id<'users'>,
  dedupeKey: string,
) {
  return await ctx.db
    .query('scheduledNotifications')
    .withIndex('by_user_and_key', (q) =>
      q.eq('userId', userId).eq('dedupeKey', dedupeKey),
    )
    .collect()
}

/** Cancel a row's job if it has not started; the generation covers the rest. */
export async function cancelJob(
  ctx: MutationCtx,
  jobId: Id<'_scheduled_functions'> | undefined,
) {
  if (!jobId) return
  const job = await ctx.db.system.get(jobId)
  if (job?.state.kind === 'pending') await ctx.scheduler.cancel(jobId)
}

/**
 * Send a payload to one person at `at` (ms since the epoch; a past time sends
 * now). The key names what the notification is about, for example
 * `task:<id>:reminder`: scheduling the same key again replaces the earlier
 * send rather than adding a second one.
 */
export async function schedule(
  ctx: MutationCtx,
  userId: Id<'users'>,
  at: number,
  payload: NotificationPayload,
  dedupeKey: string,
): Promise<void> {
  checkKey(dedupeKey)
  const [row, ...extra] = await rowsFor(ctx, userId, dedupeKey)
  // A second row for one key exists only after two accounts were merged
  // (`maintenance.mergeUserInto`); fold them back into one.
  for (const stale of extra) {
    await cancelJob(ctx, stale.jobId)
    await ctx.db.delete(stale._id)
  }

  if (row) {
    await cancelJob(ctx, row.jobId)
    const generation = row.generation + 1
    const jobId = await ctx.scheduler.runAt(
      at,
      internal.notifications.fireScheduled,
      { rowId: row._id, generation },
    )
    await ctx.db.patch(row._id, { at, payload, jobId, generation })
    return
  }

  const rowId = await ctx.db.insert('scheduledNotifications', {
    userId,
    dedupeKey,
    at,
    payload,
    // Set below, in this transaction: the job needs the row's id.
    generation: 0,
  })
  const jobId = await ctx.scheduler.runAt(
    at,
    internal.notifications.fireScheduled,
    { rowId, generation: 0 },
  )
  await ctx.db.patch(rowId, { jobId })
}

/** Withdraw a scheduled send. A key with nothing scheduled is not an error. */
export async function cancelScheduled(
  ctx: MutationCtx,
  userId: Id<'users'>,
  dedupeKey: string,
): Promise<void> {
  checkKey(dedupeKey)
  for (const row of await rowsFor(ctx, userId, dedupeKey)) {
    await cancelJob(ctx, row.jobId)
    await ctx.db.delete(row._id)
  }
}

/**
 * The scheduled job: send when the row is still the one it was scheduled for,
 * then forget the row.
 */
export async function fireScheduled(
  ctx: MutationCtx,
  rowId: Id<'scheduledNotifications'>,
  generation: number,
): Promise<number> {
  const row = await ctx.db.get(rowId)
  if (!row || row.generation !== generation) return 0
  for (const other of await rowsFor(ctx, row.userId, row.dedupeKey)) {
    if (other._id === row._id) continue
    await cancelJob(ctx, other.jobId)
    await ctx.db.delete(other._id)
  }
  await ctx.db.delete(row._id)
  return await queueDelivery(ctx, row.userId, row.payload, {
    scheduledAt: row.at,
  })
}
