/**
 * When Avondoverzicht and Eten vanavond go out (APP-1261).
 *
 * Each kind a Member turned on in a Group has one send waiting at a time: a
 * `scheduledNotifications` row under `dailyPushKey(kind, groupId, sendDay)`.
 * When it fires, `fireScheduled` plans the next day's (`planNextDay`), so the
 * chain carries on by itself; the daily cron (`dailyPushes.plan`) only
 * repairs a Member whose chain broke.
 *
 * ## At most one a day
 *
 * A row is deleted when it fires, so "today's has gone" is read from the
 * chain: a waiting row for *tomorrow* means today's already fired. A change
 * of time therefore only moves today's send while today's is still waiting
 * (or none is), and turning a kind off withdraws today's waiting send but
 * leaves tomorrow's in place, where it sends nothing while the kind is off
 * (`mayDeliver`) and keeps marking today as done.
 *
 * Whether to send is decided again when it sends (`queueDelivery`): the
 * Membership, the kind still on, the Group not muted, the day not empty.
 */
import { addDays, todayIn } from '@gather/core/civil-date'
import {
  DAILY_PUSH_FALLBACK_ZONE,
  DAILY_PUSH_KINDS,
  type DailyPushKind,
  dailyPushAboutDay,
  dailyPushKey,
  dailyPushMoment,
} from '@gather/core/daily-pushes'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import {
  cancelScheduled,
  type NotificationPayload,
  schedule,
} from './notifications'

/** The zone a Group's daily pushes keep: its own, else Amsterdam. */
export function dailyPushZone(group: Pick<Doc<'groups'>, 'timeZone'>): string {
  return group.timeZone ?? DAILY_PUSH_FALLBACK_ZONE
}

/** What a send on `sendDay` names: the day it is about. */
export function dailyPushPayload(
  kind: DailyPushKind,
  groupId: Id<'groups'>,
  sendDay: string,
): NotificationPayload {
  const day = dailyPushAboutDay(kind, sendDay)
  return {
    kind,
    groupId,
    target:
      kind === 'eveningBriefing'
        ? { type: 'calendarDay', day }
        : { type: 'dinner', day },
  }
}

async function isWaiting(
  ctx: QueryCtx,
  userId: Id<'users'>,
  key: string,
): Promise<boolean> {
  const row = await ctx.db
    .query('scheduledNotifications')
    .withIndex('by_user_and_key', (q) =>
      q.eq('userId', userId).eq('dedupeKey', key),
    )
    .first()
  return row !== null
}

/** Queue the send of `sendDay` at the Member's time, replacing one waiting. */
async function scheduleDay(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
  group: Doc<'groups'>,
  kind: DailyPushKind,
  sendDay: string,
  minutes: number,
) {
  await schedule(
    ctx,
    membership.userId,
    dailyPushMoment(sendDay, minutes, dailyPushZone(group)),
    dailyPushPayload(kind, group._id, sendDay),
    dailyPushKey(kind, group._id, sendDay),
  )
}

/**
 * Bring a Member's waiting send of `kind` in line with their setting, after
 * they turned it on or off or moved its time. Today's send moves only while
 * it has not gone; when the new time is already past today, the next is
 * tomorrow's.
 */
export async function syncDailyPush(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
  group: Doc<'groups'>,
  kind: DailyPushKind,
  now = Date.now(),
): Promise<void> {
  const setting = membership[kind]
  const today = todayIn(dailyPushZone(group), now)
  const tomorrow = addDays(today, 1)
  const todayKey = dailyPushKey(kind, group._id, today)
  const tomorrowKey = dailyPushKey(kind, group._id, tomorrow)
  const [todayWaiting, tomorrowWaiting] = await Promise.all([
    isWaiting(ctx, membership.userId, todayKey),
    isWaiting(ctx, membership.userId, tomorrowKey),
  ])

  if (!setting?.enabled) {
    // Tomorrow's, if any, stays as the mark that today's has gone; it sends
    // nothing while the kind is off.
    if (todayWaiting)
      await cancelScheduled(ctx, membership.userId, todayKey)
    return
  }
  if (tomorrowWaiting && !todayWaiting) {
    // Today's has gone: the change starts tomorrow.
    await scheduleDay(ctx, membership, group, kind, tomorrow, setting.minutes)
    return
  }
  const at = dailyPushMoment(today, setting.minutes, dailyPushZone(group))
  if (at > now) {
    await scheduleDay(ctx, membership, group, kind, today, setting.minutes)
    // Today's firing plans tomorrow's again.
    if (tomorrowWaiting)
      await cancelScheduled(ctx, membership.userId, tomorrowKey)
    return
  }
  if (todayWaiting) await cancelScheduled(ctx, membership.userId, todayKey)
  await scheduleDay(ctx, membership, group, kind, tomorrow, setting.minutes)
}

/**
 * After a send of `kind` fired for `sendDay`: plan the day after, while the
 * Member still has it on. Off, or no longer a Member, and the chain ends.
 */
export async function planNextDay(
  ctx: MutationCtx,
  userId: Id<'users'>,
  groupId: Id<'groups'>,
  kind: DailyPushKind,
  sendDay: string,
): Promise<void> {
  const group = await ctx.db.get(groupId)
  if (!group) return
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  const membership = memberships.find((m) => m.groupId === groupId)
  const setting = membership?.[kind]
  if (!membership || !setting?.enabled) return
  await scheduleDay(
    ctx,
    membership,
    group,
    kind,
    addDays(sendDay, 1),
    setting.minutes,
  )
}

/**
 * The cron's repair: a Member with a kind on and nothing waiting for today
 * or tomorrow gets tomorrow's. Never today's, which may already have gone.
 * Returns how many sends it planned.
 */
export async function ensurePlanned(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
  group: Doc<'groups'>,
  now = Date.now(),
): Promise<number> {
  let planned = 0
  const today = todayIn(dailyPushZone(group), now)
  const tomorrow = addDays(today, 1)
  for (const kind of DAILY_PUSH_KINDS) {
    const setting = membership[kind]
    if (!setting?.enabled) continue
    const [todayWaiting, tomorrowWaiting] = await Promise.all([
      isWaiting(ctx, membership.userId, dailyPushKey(kind, group._id, today)),
      isWaiting(
        ctx,
        membership.userId,
        dailyPushKey(kind, group._id, tomorrow),
      ),
    ])
    if (todayWaiting || tomorrowWaiting) continue
    await scheduleDay(ctx, membership, group, kind, tomorrow, setting.minutes)
    planned += 1
  }
  return planned
}
