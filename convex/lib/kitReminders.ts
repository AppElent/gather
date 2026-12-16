import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { alreadyQueued, kitReviewTime } from './kitDelivery'
import { cancelJob, cancelScheduled, schedule } from './notifications'

// A normal household fits in one transaction. Rebuilds can touch B × M
// schedules, so bound both dimensions, including when a job resumes.
const PAGE = 12

function memberPrefix(groupId: Id<'groups'>, membershipId: Id<'memberships'>) {
  return `kit:${groupId}:${membershipId}:`
}

async function syncMembers(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  batch: Doc<'kitBatches'>,
  members: Doc<'memberships'>[],
) {
  const when = kitReviewTime(group, batch)
  for (const member of members) {
    const key = memberPrefix(group._id, member._id) + batch._id
    const pending = await ctx.db
      .query('scheduledNotifications')
      .withIndex('by_user_and_key', (q) =>
        q.eq('userId', member.userId).eq('dedupeKey', key),
      )
      .first()
    if (
      member.kitReminders &&
      when &&
      !(await alreadyQueued(ctx, {
        groupId: group._id,
        membershipId: member._id,
        batchId: batch._id,
        labelDay: when.labelDay,
      }))
    ) {
      // A partial withdrawal keeps the exact same job, even at its firing time.
      if (
        pending?.at === when.at &&
        pending.payload.kind === 'kitReview' &&
        pending.payload.labelDay === when.labelDay
      )
        continue
      if (when.at > Date.now()) {
        await schedule(
          ctx,
          member.userId,
          when.at,
          {
            kind: 'kitReview',
            groupId: group._id,
            membershipId: member._id,
            labelDay: when.labelDay,
            target: { type: 'kitBatch', id: batch._id },
          },
          key,
        )
        continue
      }
    }
    if (pending) await cancelScheduled(ctx, member.userId, key)
  }
}

export async function syncKitBatch(
  ctx: MutationCtx,
  batchId: Id<'kitBatches'>,
  cursor?: string | null,
): Promise<void> {
  const batch = await ctx.db.get(batchId)
  if (!batch) return
  const group = await ctx.db.get(batch.groupId)
  if (!group) return
  const members = ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
  if (cursor === undefined) {
    const rows = await members.take(PAGE + 1)
    if (rows.length <= PAGE) return syncMembers(ctx, group, batch, rows)
    // Convex only permits one paginated query per transaction.
    await ctx.scheduler.runAfter(0, internal.kitJobs.refreshBatch, {
      batchId,
      cursor: null,
    })
    return
  }
  const page = await members.paginate({ cursor, numItems: PAGE })
  await syncMembers(ctx, group, batch, page.page)
  if (!page.isDone)
    await ctx.scheduler.runAfter(0, internal.kitJobs.refreshBatch, {
      batchId,
      cursor: page.continueCursor,
    })
}

export async function syncKitGroup(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  cursor?: string | null,
): Promise<void> {
  const batches = ctx.db
    .query('kitBatches')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
  if (cursor === undefined) {
    const rows = await batches.take(PAGE + 1)
    if (rows.length > PAGE) {
      await ctx.scheduler.runAfter(0, internal.kitJobs.refreshGroup, {
        groupId,
        cursor: null,
      })
      return
    }
    for (const row of rows) await syncKitBatch(ctx, row._id)
    return
  }
  if (!(await ctx.db.get(groupId))) return
  const page = await batches.paginate({ cursor, numItems: PAGE })
  for (const row of page.page) await syncKitBatch(ctx, row._id)
  if (!page.isDone)
    await ctx.scheduler.runAfter(0, internal.kitJobs.refreshGroup, {
      groupId,
      cursor: page.continueCursor,
    })
}

/** Call before unlinking the Member. Further pages can run without the row.
 * A later rejoin has a different membership id and cannot lose its jobs. */
export async function clearKitMember(
  ctx: MutationCtx,
  membershipId: Id<'memberships'>,
) {
  const member = await ctx.db.get(membershipId)
  if (member)
    await clearKitJobs(ctx, member.groupId, membershipId, member.userId)
}

export async function clearKitJobs(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  membershipId: Id<'memberships'>,
  userId: Id<'users'>,
): Promise<void> {
  const prefix = memberPrefix(groupId, membershipId)
  const rows = await ctx.db
    .query('scheduledNotifications')
    .withIndex('by_user_and_key', (q) =>
      q
        .eq('userId', userId)
        .gte('dedupeKey', prefix)
        .lt('dedupeKey', prefix + '\uffff'),
    )
    .take(100)
  for (const row of rows) {
    await cancelJob(ctx, row.jobId)
    await ctx.db.delete(row._id)
  }
  if (rows.length === 100)
    await ctx.scheduler.runAfter(0, internal.kitJobs.clearMember, {
      groupId,
      membershipId,
      userId,
    })
}
