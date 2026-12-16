import { todayIn } from '@gather/core/civil-date'
import { kitReviewDay } from '@gather/core/emergency-kit'
import { en, nl } from '@gather/core/messages'
import { notificationPath } from '@gather/core/notifications'
import { clockMoment } from '@gather/core/task-reminders'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { MAX_DEVICES } from './notificationFields'
import type { NotificationPayload, PushMessage } from './notifications'
import { isSampleGroup } from './seed/sampleRun'

/** The household must choose a zone before its Members can share a reminder time. */
export function kitReviewTime(group: Doc<'groups'>, batch: Doc<'kitBatches'>) {
  if (
    !group.timeZone ||
    !batch.labelDay ||
    batch.quantityMilli <= 0 ||
    (batch.dateKind !== 'bestBefore' && batch.dateKind !== 'useBy')
  )
    return null
  const day = kitReviewDay(batch.labelDay, group.kitLeadDays ?? 7)
  return {
    day,
    labelDay: batch.labelDay,
    at: clockMoment({ date: day, time: '09:00', timeZone: group.timeZone }),
  }
}

type Notice = Omit<Doc<'kitNotices'>, '_id' | '_creationTime' | 'queuedAt'>

export async function alreadyQueued(ctx: QueryCtx, notice: Notice) {
  return await ctx.db
    .query('kitNotices')
    .withIndex('by_delivery', (q) =>
      q
        .eq('groupId', notice.groupId)
        .eq('membershipId', notice.membershipId)
        .eq('batchId', notice.batchId)
        .eq('labelDay', notice.labelDay),
    )
    .first()
}

/** Re-read the batch at dispatch. A settings change can have further pages
 * waiting to run even when the previous generation is still current. */
export async function kitDelivery(
  ctx: MutationCtx,
  userId: Id<'users'>,
  payload: Extract<NotificationPayload, { kind: 'kitReview' }>,
  scheduledAt: number | undefined,
): Promise<number> {
  const { groupId, membershipId, labelDay, target } = payload
  // queueDelivery already checked the exact membership, opt-in and Group mute.
  const [group, batch] = await Promise.all([
    ctx.db.get(groupId),
    ctx.db.get(target.id),
  ])
  if (
    !group ||
    !batch ||
    batch.groupId !== groupId ||
    batch.labelDay !== labelDay
  )
    return 0
  const when = kitReviewTime(group, batch)
  const now = Date.now()
  if (
    !when ||
    when.at !== scheduledAt ||
    when.at > now ||
    when.day !== todayIn(group.timeZone, now)
  )
    return 0
  const notice = { groupId, membershipId, batchId: batch._id, labelDay }
  if (
    (await ctx.db.get(batch.itemId))?.groupId !== groupId ||
    (await alreadyQueued(ctx, notice)) ||
    (await isSampleGroup(ctx, groupId))
  )
    return 0
  // Registration caps this list at MAX_DEVICES per user.
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .order('desc')
    .take(MAX_DEVICES)
  if (!devices.length) return 0
  const url = notificationPath(group.slug, target)
  const messages: PushMessage[] = devices.map((device) => ({
    to: device.token,
    ...{ en, nl }[device.locale].notifications.kitReview,
    sound: 'default',
    data: { url },
  }))
  // The intent and receipt commit together. This does not claim delivery by the OS.
  await ctx.scheduler.runAfter(0, internal.notifications.sendPush, { messages })
  await ctx.db.insert('kitNotices', { ...notice, queuedAt: now })
  return messages.length
}
