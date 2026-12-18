/**
 * The scheduled half of destroying things.
 *
 * Jobs that cannot run inside the mutation that starts them, all for the same
 * reason: a Convex mutation is one bounded transaction, and none of these has
 * a bound a person's household is guaranteed to fit inside.
 *
 * None is callable from a client. Every entry point into them has already
 * resolved who is asking and refused whoever may not — nothing here re-checks,
 * because nothing here has anyone to check against by the time it runs.
 */

import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { internalMutation } from './_generated/server'
import { dropFeedKey } from './energyPrices'
import { disconnectSource } from './energySources'
import { writePauseMs } from './lib/energyWritePace'
import { getMembership } from './lib/groupAccess'
import {
  DETACH_PHASES,
  destroyGroup,
  detachFromGroup,
  detachStep,
  purgeChildrenPage,
  purgeGroupPage,
} from './lib/groupCascade'
import { cancelJob } from './lib/notifications'
import { drain, newPurgePage, pauseMs } from './lib/purgePage'
import { deleteStoredFile } from './lib/storedFiles'
import { revokeAfterCommit } from './lib/taskProviders/revoke'

/**
 * How many blobs one step releases.
 *
 * Releasing one reads at most one row still pointing at it. A row is at most
 * 1 MiB, so ten stay inside a transaction's 16 MiB whatever those rows hold.
 */
const FILES_PER_STEP = 10

export const releaseFiles = internalMutation({
  args: { storageIds: v.array(v.id('_storage')) },
  handler: async (ctx, args) => {
    const batch = args.storageIds.slice(0, FILES_PER_STEP)
    const rest = args.storageIds.slice(FILES_PER_STEP)
    for (const id of batch) await deleteStoredFile(ctx, id)
    if (rest.length) {
      await ctx.scheduler.runAfter(0, internal.cascade.releaseFiles, {
        storageIds: rest,
      })
    }
  },
})

/** Interval, reading and account price rows one step deletes. */
const ENERGY_ROWS_PER_STEP = 1000

/**
 * Delete a destroyed Group's hourly usage or typed readings, a page per step:
 * a year of hours for seven channels is some 61,000 rows, which no single
 * transaction holds (APP-495).
 */
export const purgeEnergyRows = internalMutation({
  args: {
    groupId: v.id('groups'),
    table: v.union(v.literal('energyIntervals'), v.literal('energyReadings')),
  },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query(args.table)
      .withIndex('by_group', (q) => q.eq('groupId', args.groupId))
      .take(ENERGY_ROWS_PER_STEP)
    for (const row of rows) await ctx.db.delete(row._id)
    if (rows.length === ENERGY_ROWS_PER_STEP) {
      await ctx.scheduler.runAfter(
        writePauseMs(rows.length),
        internal.cascade.purgeEnergyRows,
        args,
      )
    }
  },
})

/** Delete the rest of a destroyed Group's rows, a page per step (APP-842). */
export const purgeGroup = internalMutation({
  args: {
    groupId: v.id('groups'),
    storageIds: v.array(v.id('_storage')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await purgeGroupPage(ctx, args.groupId, args.storageIds)
    return null
  },
})

/**
 * Delete the rest of a deleted list's tasks, calendar's events, child's log or
 * Energy address's rows, a page per step (APP-878, APP-579).
 */
export const purgeChildren = internalMutation({
  args: {
    parent: v.union(
      v.object({ table: v.literal('taskLists'), id: v.id('taskLists') }),
      v.object({ table: v.literal('calendars'), id: v.id('calendars') }),
      v.object({ table: v.literal('babies'), id: v.id('babies') }),
      v.object({ table: v.literal('energySites'), id: v.id('energySites') }),
    ),
    storageIds: v.array(v.id('_storage')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await purgeChildrenPage(ctx, args.parent, args.storageIds)
    return null
  },
})

// Receipts belong to a membership, so a rejoin never stops this walk.
export const purgeKitNotices = internalMutation({
  args: { membershipId: v.id('memberships') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = newPurgePage()
    const empty = await drain(
      ctx,
      page,
      'kitNotices',
      ctx.db
        .query('kitNotices')
        .withIndex('by_member', (q) => q.eq('membershipId', args.membershipId)),
    )
    if (!empty) {
      await ctx.scheduler.runAfter(
        pauseMs(page),
        internal.cascade.purgeKitNotices,
        args,
      )
    }
    return null
  },
})

const detachMark = v.object({ at: v.number(), id: v.string() })

/**
 * Take a Member who left a Group, or deleted their account, out of the rest
 * of its rows, a page per step (APP-881). Their membership is already gone.
 *
 * Nothing is left to do when the Group is gone, because its rows go with it,
 * or when the person is a Member of it again: what names them then names a
 * Member. A step that failed is run again with its own arguments.
 */
export const detachMember = internalMutation({
  args: {
    userId: v.id('users'),
    groupId: v.id('groups'),
    cursor: v.object({
      phase: v.union(...DETACH_PHASES.map((phase) => v.literal(phase))),
      after: v.optional(detachMark),
      parentId: v.optional(v.string()),
      inner: v.optional(detachMark),
    }),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.groupId))) return null
    if (await getMembership(ctx, args.groupId, args.userId)) return null
    await detachStep(ctx, args.userId, args.groupId, args.cursor)
    return null
  },
})

/**
 * Nothing schedules this any more: it finishes the steps a Group deleted before
 * APP-842 was deployed still had queued (docs/migrations/README.md).
 */
export const purgeNotes = internalMutation({
  args: { groupId: v.id('groups') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await purgeGroupPage(ctx, args.groupId, [])
    return null
  },
})

/** Delete the account prices of a feed that is gone, a page per step. */
export const purgeAccountPrices = internalMutation({
  args: { feedId: v.id('energyPriceFeeds') },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query('energyPrices')
      .withIndex('by_feed_carrier_start', (q) => q.eq('feedId', args.feedId))
      .take(ENERGY_ROWS_PER_STEP)
    for (const row of rows) await ctx.db.delete(row._id)
    if (rows.length === ENERGY_ROWS_PER_STEP) {
      await ctx.scheduler.runAfter(
        writePauseMs(rows.length),
        internal.cascade.purgeAccountPrices,
        args,
      )
    }
  },
})

/**
 * Delete a person's account, one Group per step, then the person
 * (`finishAccount`). A step that failed is run again with its own arguments.
 *
 * The order is the whole design. Their Groups go first — one per invocation,
 * so no single household can be too large — and the `users` row goes *last*,
 * because `users.deletedAt` is the only thing stopping `ensureUser` from
 * handing the account back while the purge is still running.
 *
 * `groupIds` are the Groups they were the only member of when the purge
 * started. Somebody may have joined one since, so each is checked again in its
 * own step (APP-1143). A Group with other people in it is not theirs to
 * destroy: `finishAccount` takes them out of it, and what was added stays,
 * which is the promise `leaveGroup` already makes.
 */
export const purgeAccount = internalMutation({
  args: {
    userId: v.id('users'),
    groupIds: v.array(v.id('groups')),
  },
  handler: async (ctx, args) => {
    const [next, ...rest] = args.groupIds
    if (next) {
      const membership = await getMembership(ctx, next, args.userId)
      if (membership && (await othersStaying(ctx, membership)).length === 0)
        await destroyGroup(ctx, next)
      await ctx.scheduler.runAfter(0, internal.cascade.purgeAccount, {
        userId: args.userId,
        groupIds: rest,
      })
      return
    }

    await finishAccount(ctx, args.userId)
  },
})

/**
 * Everything of theirs that is not a Group's, and then the row itself, in
 * steps: a page of their own rows each (`purgePage.ts`), then one shared Group
 * each (APP-843). Every step looks from the start and only one that leaves
 * nothing deletes the `users` row, so after a failed step the next run goes on
 * from there.
 *
 * Watches, push phones, queued push notifications, the AI usage counter and
 * retry receipts belong to the person rather than to a Group and are reached
 * by index. What is left in the Groups they shared is deliberately
 * *not* deleted: `createdBy` and its siblings are attribution and never conferred
 * access, so a dangling one costs nothing and the household keeps what it was
 * given. The exceptions are handled here because they are not attribution: a
 * cost split naming somebody who is gone would go on allocating a share to
 * nobody, and a connection or price key they added opens their own account
 * elsewhere (`dropConnection`), in whichever Group it is.
 */
async function finishAccount(
  ctx: MutationCtx,
  userId: Id<'users'>,
) {
  const page = newPurgePage()
  // Their watches' and TVs' keys first (APP-653, APP-1006): credentials.
  const empty =
    (await drain(
      ctx,
      page,
      'watchDevices',
      ctx.db
        .query('watchDevices')
        .withIndex('by_user', (q) => q.eq('userId', userId)),
    )) &&
    (await drain(
      ctx,
      page,
      'tvGrants',
      ctx.db
        .query('tvGrants')
        .withIndex('by_user', (q) => q.eq('userId', userId)),
    )) &&
    (await drain(
      ctx,
      page,
      'pushDevices',
      ctx.db
        .query('pushDevices')
        .withIndex('by_user', (q) => q.eq('userId', userId)),
    )) &&
    (await drain(
      ctx,
      page,
      'scheduledNotifications',
      ctx.db
        .query('scheduledNotifications')
        .withIndex('by_user_and_key', (q) => q.eq('userId', userId)),
      async (send) => {
        await cancelJob(ctx, send.jobId)
        return true
      },
    )) &&
    // Their own reminders for events (APP-333); the sends went just above.
    (await drain(
      ctx,
      page,
      'calendarEventReminders',
      ctx.db
        .query('calendarEventReminders')
        .withIndex('by_user', (q) => q.eq('userId', userId)),
    )) &&
    (await drain(
      ctx,
      page,
      'aiUsage',
      ctx.db
        .query('aiUsage')
        .withIndex('by_user_and_day', (q) => q.eq('userId', userId)),
    )) &&
    (await drain(
      ctx,
      page,
      'idempotencyKeys',
      ctx.db
        .query('idempotencyKeys')
        .withIndex('by_user_and_key', (q) => q.eq('userId', userId)),
    ))
  if (!empty) {
    await ctx.scheduler.runAfter(
      pauseMs(page),
      internal.cascade.purgeAccount,
      { userId, groupIds: [] },
    )
    return
  }

  // Then their connections, in every Group, one a step (APP-1754, APP-1775).
  if (await dropConnection(ctx, userId)) {
    await ctx.scheduler.runAfter(0, internal.cascade.purgeAccount, {
      userId,
      groupIds: [],
    })
    return
  }

  // Whatever memberships are left were shared Groups when the purge began, or
  // solo ones somebody joined since (APP-1143) — the rest went with their
  // Group. Who else is in one is read again here, not taken from then
  // (APP-882): when everybody else in it is gone or being deleted too, or it
  // was made after the purge began (by a request already in flight; the
  // account is refused since), leaving it would strand a Group with no
  // Members, so it is destroyed instead. Whichever purge gets there first does
  // that; the others find the membership gone.
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .first()
  if (membership) {
    const staying = await othersStaying(ctx, membership)
    if (staying.length > 0) {
      await keepAnAdmin(ctx, membership, staying)
      await detachFromGroup(ctx, userId, membership.groupId)
      await ctx.db.delete(membership._id)
    } else {
      await destroyGroup(ctx, membership.groupId)
      // A Group already gone, or one whose memberships wait for a later page.
      if (await ctx.db.get(membership._id)) await ctx.db.delete(membership._id)
    }
    await ctx.scheduler.runAfter(0, internal.cascade.purgeAccount, {
      userId,
      groupIds: [],
    })
    return
  }

  await ctx.db.delete(userId)
}

/**
 * Drop one connection or price key this person added, as disconnecting it
 * would, and say whether there was one (APP-1754). Its credentials open their
 * own Todoist, Notion, energy or price account, so they do not outlive the
 * Gather account; what was read through it stays with the Group.
 *
 * Every Group, not only the ones they are still in (APP-1775): leaving keeps a
 * connection, because whoever leaves can still disconnect it, but once the
 * account is gone nobody can. One per step, because dropping an energy
 * source reads the scheduled jobs of the last hours to find its imports.
 * A price key saved before Gather recorded who saved it stays.
 */
export async function dropConnection(
  ctx: MutationCtx,
  userId: Id<'users'>,
): Promise<boolean> {
  const connection = await ctx.db
    .query('integrationConnections')
    .withIndex('by_connected_by', (q) => q.eq('connectedBy', userId))
    .first()
  if (connection) {
    await ctx.db.delete(connection._id)
    await revokeAfterCommit(ctx, connection.provider, connection.accessToken)
    return true
  }
  // A disconnected source keeps naming them, and typed readings have no
  // secret: both are passed over. A person connects a handful at most.
  for await (const source of ctx.db
    .query('energySources')
    .withIndex('by_connected_by', (q) => q.eq('connectedByUserId', userId))) {
    if (!source.secret) continue
    await disconnectSource(ctx, source)
    return true
  }
  const feed = await ctx.db
    .query('energyPriceFeeds')
    .withIndex('by_key_entered_by', (q) => q.eq('keyEnteredByUserId', userId))
    .first()
  if (!feed) return false
  await dropFeedKey(ctx, feed)
  return true
}

/**
 * The other Members staying in this Member's Group: memberships whose user is
 * neither gone nor being deleted, oldest first. The same count as
 * `groups.exitsFor`. None when the Group itself is gone.
 */
async function othersStaying(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
): Promise<Doc<'memberships'>[]> {
  if (!(await ctx.db.get(membership.groupId))) return []
  const members = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', membership.groupId))
    .collect()
  const staying: Doc<'memberships'>[] = []
  for (const other of members) {
    if (other._id === membership._id) continue
    const user = await ctx.db.get(other.userId)
    if (user && !user.deletedAt) staying.push(other)
  }
  return staying.sort((a, b) => a._creationTime - b._creationTime)
}

/**
 * Hand the admin role on when the person going is the Group's only admin
 * (APP-938). `leaveGroup` holds that door shut (`only-admin`), because nobody
 * left could rename, delete or administer the Group; deleting an account
 * cannot be refused for it, so the longest-standing Member staying becomes
 * admin instead. An admin who is being deleted too does not count, the same
 * as in `groups.exitsFor`.
 */
async function keepAnAdmin(
  ctx: MutationCtx,
  membership: Doc<'memberships'>,
  staying: Doc<'memberships'>[],
) {
  if (membership.role !== 'admin') return
  if (staying.some((other) => other.role === 'admin')) return
  const [longest] = staying
  if (longest) await ctx.db.patch(longest._id, { role: 'admin' })
}
