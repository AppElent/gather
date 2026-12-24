/**
 * The one Member responsible for a task (APP-302).
 *
 * A task's `assigneeId` is a current Member of its list's Group, checked on
 * every write that sets it; leaving the Group clears it (`detachFromGroup`).
 * Giving a task to somebody else also leaves them a notice: the
 * `assignmentNotice` the app shows until they open the task, and a push
 * through `lib/notifications.ts`, which checks their switch and Group mute
 * when it sends and does nothing for a person with no phone registered.
 * Assigning yourself, or clearing, tells nobody.
 */
import { isChoresList, nextTurn } from '@gather/core/chores'
import { taskRefusal } from '@gather/core/refusals'
import { ConvexError } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getMembership } from './groupAccess'
import { notify } from './notifications'

/** Is this person a current, live Member of the Group? */
export async function isAssignableMember(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
): Promise<boolean> {
  const [user, membership] = await Promise.all([
    ctx.db.get(userId),
    getMembership(ctx, groupId, userId),
  ])
  return Boolean(user && !user.deletedAt && membership)
}

/** Refuse anyone who is not a current, live Member of the Group. */
export async function requireAssignableMember(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
): Promise<void> {
  if (!(await isAssignableMember(ctx, groupId, userId))) {
    throw new ConvexError(taskRefusal('assignee-not-member'))
  }
}

/**
 * Who takes the next turn at a rotating chore (APP-1089) once `completedBy`
 * completed an occurrence, and what that writes; null when the chore does
 * not rotate, or the turn stays where it is. The new assignee gets the
 * ordinary notice and push unless they completed it themselves.
 */
export async function turnChange(
  ctx: QueryCtx,
  {
    task,
    groupId,
    completedBy,
  }: {
    task: Doc<'tasks'>
    groupId: Id<'groups'>
    completedBy: Id<'users'>
  },
): Promise<AssigneeFields | null> {
  if (!task.rotation?.length) return null
  // Turns are a chores list's: a chore moved elsewhere keeps its assignee.
  const list = await ctx.db.get(task.listId)
  if (!list || !isChoresList(list)) return null
  const members = new Set<Id<'users'>>()
  for (const id of new Set(task.rotation))
    if (await isAssignableMember(ctx, groupId, id)) members.add(id)
  const next = nextTurn(
    task.rotation,
    { completedBy, assigneeId: task.assigneeId },
    (id) => members.has(id),
  )
  if (next === undefined || next === task.assigneeId) return null
  return {
    assigneeId: next,
    assignmentNotice:
      next === completedBy ? undefined : { by: completedBy, at: Date.now() },
  }
}

/**
 * A chore given to someone by hand (APP-1089): no turn a completion passed
 * before it is one an undo may take back any more, so undo, however many
 * times in a row, leaves the assignee alone from now on.
 */
export async function forgetTurn(ctx: MutationCtx, taskId: Id<'tasks'>) {
  const completions = await ctx.db
    .query('taskCompletions')
    .withIndex('by_task', (q) => q.eq('taskId', taskId))
    .collect()
  for (const completion of completions)
    if (completion.turn) await ctx.db.patch(completion._id, { turn: undefined })
}

/** The task fields a change of assignee writes. */
export type AssigneeFields = Pick<
  Doc<'tasks'>,
  'assigneeId' | 'assignmentNotice'
>

/**
 * What changing a task's assignee to `next` writes, after checking it.
 * `null` is nobody. The same assignee again changes nothing, so a retried
 * write or a form saved twice does not notify twice.
 */
export async function assigneeChange(
  ctx: QueryCtx,
  {
    groupId,
    actorId,
    current,
    next,
  }: {
    groupId: Id<'groups'>
    actorId: Id<'users'>
    current: Id<'users'> | undefined
    next: Id<'users'> | null
  },
): Promise<AssigneeFields | null> {
  if ((current ?? null) === next) return null
  if (next === null) return { assigneeId: undefined, assignmentNotice: undefined }
  await requireAssignableMember(ctx, groupId, next)
  return {
    assigneeId: next,
    assignmentNotice:
      next === actorId ? undefined : { by: actorId, at: Date.now() },
  }
}

/**
 * Push the notice for a change `assigneeChange` returned, once the task has
 * been written: the push reads the task as it is then.
 */
export async function notifyAssignee(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  taskId: Id<'tasks'>,
  fields: AssigneeFields | null,
): Promise<void> {
  if (!fields?.assigneeId || !fields.assignmentNotice) return
  await notify(ctx, [fields.assigneeId], {
    kind: 'taskAssignment',
    groupId,
    target: { type: 'task', id: taskId },
  })
}
