/**
 * One grocery change the phone made without signal (APP-1255, ADR-0057): its
 * outbox replays them in order once Convex is back, one call per change.
 * Modelled on the Watch's `watchChanges.apply`, through the same code the
 * connected mutations use (`tasks.changeTask` for `toggleDone`,
 * `tasks.putBackOnto` for `putBack`, `tasks.prepareTask` for `add`), with the
 * same ownership and access checks.
 *
 * Each change is its own transaction, so one that is refused leaves the rest
 * of the outbox alone, and it is applied once per change id: a phone that lost
 * the answer sends it again. The receipt is an `idempotencyKeys` row in the
 * same transaction, under `phone:`, apart from the Watch's `watch:` keys. A
 * receipt whose row has since been deleted still counts, as for the Watch.
 * The receipt carries a digest of the change and its Group (APP-2128): the
 * same id sent with another change is refused as `key-reused`, never answered
 * as applied.
 *
 * A check or uncheck of an item the phone added or put back without signal
 * names it by its row id, `offline:<change id>` (APP-2128): it is queued after
 * that add, and resolved here through the add's (or put back's) receipt.
 *
 * A change that cannot apply is answered, not thrown, so the phone can say
 * which one was dropped ("1 change not applied: melk was removed") and go on
 * with the next. Only a caller Convex does not know throws: the phone keeps
 * the outbox until it is signed in again.
 */
import { groceryAddFields } from '@gather/core/groceries'
import { ConvexError, type Infer, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { type MutationCtx, mutation } from './_generated/server'
import { getGatedIdentity } from './lib/connectedApps'
import { isGroceryList } from './lib/groceryCategories'
import { getMembership } from './lib/groupAccess'
import { getCurrentUser } from './lib/sharing'
import { stableDigest } from './lib/stableDigest'
import { changeTask, prepareTask, putBackOnto } from './tasks'

/** Longer change ids are refused: a phone makes UUIDs. */
export const MAX_CHANGE_ID_LENGTH = 100
/** A typed line longer than this is cut, as no real grocery line is. */
export const MAX_ADD_LENGTH = 500

export const groceryChangeValidator = v.union(
  v.object({
    kind: v.literal('check'),
    taskId: v.string(),
    /** "Complete all": its open subtasks with it, as `toggleDone` does. */
    withSubtasks: v.optional(v.literal(true)),
    /**
     * A repeating item's due date when it was checked: an occurrence someone
     * completed meanwhile is not completed again (`tasks.update`'s own).
     */
    occurrence: v.optional(v.union(v.string(), v.null())),
  }),
  v.object({ kind: v.literal('uncheck'), taskId: v.string() }),
  v.object({
    kind: v.literal('putBack'),
    /** The checked item put back, on this list or another grocery list. */
    taskId: v.string(),
    listId: v.string(),
  }),
  /** A line as typed; it gets its amount and aisle here, as `tasks.add` does. */
  v.object({ kind: v.literal('add'), listId: v.string(), text: v.string() }),
)
export type GroceryChange = Infer<typeof groceryChangeValidator>

/**
 * Why a change was not applied: the item is gone (another Member deleted it,
 * or it is in no list of this Group), the list is gone or no longer a grocery
 * list Gather can write to, the caller left the Group, or the id was already
 * used for another change.
 */
export const groceryChangeDrop = v.union(
  v.literal('removed'),
  v.literal('list-gone'),
  v.literal('not-a-member'),
  v.literal('key-reused'),
)
export type GroceryChangeDrop = Infer<typeof groceryChangeDrop>

const result = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), dropped: groceryChangeDrop }),
)
type Result = Infer<typeof result>
const dropped = (reason: GroceryChangeDrop): Result => ({
  ok: false,
  dropped: reason,
})

/** A local grocery list of the Group, or null: elsewhere and nowhere are one. */
async function groceryListOf(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  listId: string,
): Promise<Doc<'taskLists'> | null> {
  const id = ctx.db.normalizeId('taskLists', listId)
  const list = id && (await ctx.db.get(id))
  if (!list || list.groupId !== group._id) return null
  if (!isGroceryList(group, list) || list.provider !== 'local') return null
  return list
}

/** An item of the Group with its list, or null as above. */
async function itemOf(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  taskId: string,
): Promise<{ task: Doc<'tasks'>; list: Doc<'taskLists'> } | null> {
  const id = ctx.db.normalizeId('tasks', taskId)
  const task = id && (await ctx.db.get(id))
  const list = task && (await ctx.db.get(task.listId))
  if (!task || !list || list.groupId !== group._id) return null
  return { task, list }
}

/** The phone's id for a row it drew for a waiting add or put back. */
export const OFFLINE_ID_PREFIX = 'offline:'

/**
 * The receipt of change `changeId` of `kind`, whatever change it recorded:
 * its key is `phone:grocery.<kind>:<changeId>#<digest>`.
 */
async function receiptOf(
  ctx: MutationCtx,
  userId: Id<'users'>,
  kind: GroceryChange['kind'],
  changeId: string,
) {
  const prefix = `phone:grocery.${kind}:${changeId}#`
  return await ctx.db
    .query('idempotencyKeys')
    .withIndex('by_user_and_key', (q) =>
      // '$' follows '#': every key that starts with the prefix.
      q.eq('userId', userId).gte('key', prefix).lt('key', `${prefix.slice(0, -1)}$`),
    )
    // `first`, not `unique`: merging duplicate accounts may leave two rows.
    .first()
}

/**
 * The task a waiting add or put back became, from its receipt: null when it
 * has not been applied (it was dropped) or its row was not one.
 */
async function addedTask(ctx: MutationCtx, userId: Id<'users'>, rowId: string) {
  const changeId = rowId.slice(OFFLINE_ID_PREFIX.length)
  const receipt =
    (await receiptOf(ctx, userId, 'add', changeId)) ??
    (await receiptOf(ctx, userId, 'putBack', changeId))
  return receipt?.docId ?? null
}

/** Thrown, not answered: the phone keeps the change for its own account. */
export const WRONG_ACCOUNT = 'Wrong account'

export const apply = mutation({
  args: {
    /** The Group by id: a rename changes its slug while changes wait. */
    groupId: v.string(),
    /**
     * The Clerk account the change was made under. Another account signed in
     * on the same phone (in the same Group, even) never applies it.
     */
    account: v.string(),
    changeId: v.string(),
    change: groceryChangeValidator,
    /** The phone's day when the change was made, for a repeating item. */
    today: v.optional(v.string()),
  },
  returns: result,
  handler: async (ctx, { groupId, account, changeId, change, today }) => {
    // No '#': it ends the id in the receipt's key.
    if (changeId.length === 0 || changeId.length > MAX_CHANGE_ID_LENGTH || changeId.includes('#'))
      throw new ConvexError('Invalid change id')
    const user = await getCurrentUser(ctx)
    if (!user) throw new ConvexError('Not signed in')
    const identity = await getGatedIdentity(ctx)
    if (identity?.subject !== account) throw new ConvexError(WRONG_ACCOUNT)
    const id = ctx.db.normalizeId('groups', groupId)
    const group = id && (await ctx.db.get(id))
    // Gone, or left: the same answer, as for a slug that does not resolve.
    if (!group || !(await getMembership(ctx, group._id, user._id)))
      return dropped('not-a-member')

    const digest = stableDigest({ groupId, change })
    const receipt = await receiptOf(ctx, user._id, change.kind, changeId)
    if (receipt) {
      // The same id with another change: never answered as applied.
      if (!receipt.key.endsWith(`#${digest}`)) return dropped('key-reused')
      return { ok: true as const }
    }
    const receiptKey = `phone:grocery.${change.kind}:${changeId}#${digest}`
    const applied = async (taskId: Id<'tasks'>): Promise<Result> => {
      await ctx.db.insert('idempotencyKeys', {
        userId: user._id,
        key: receiptKey,
        table: 'tasks',
        docId: taskId,
      })
      return { ok: true }
    }

    if (change.kind === 'add') {
      const list = await groceryListOf(ctx, group, change.listId)
      if (!list) return dropped('list-gone')
      const text = change.text.trim().slice(0, MAX_ADD_LENGTH)
      if (!text) throw new ConvexError('Empty item')
      const insert = await prepareTask(
        ctx,
        { user, group, list },
        { listId: list._id, ...groceryAddFields(text) },
      )
      return await applied(await insert())
    }

    // A waiting add checked off offline: the item its add became.
    const taskId = change.taskId.startsWith(OFFLINE_ID_PREFIX)
      ? await addedTask(ctx, user._id, change.taskId)
      : change.taskId
    const found = taskId ? await itemOf(ctx, group, taskId) : null
    if (!found) return dropped('removed')

    if (change.kind === 'putBack') {
      if (!(await groceryListOf(ctx, group, found.list._id))) return dropped('list-gone')
      const list = await groceryListOf(ctx, group, change.listId)
      if (!list) return dropped('list-gone')
      return await applied(await putBackOnto(ctx, list._id, user._id, found.task))
    }

    const { task } = found
    const list = await groceryListOf(ctx, group, found.list._id)
    if (!list) return dropped('list-gone')
    const done = change.kind === 'check'
    // A repeating item's check names the date it was checked for: once the
    // item has moved on (another Member bought it meanwhile) it completes
    // nothing, and restocks no staple either.
    const stale =
      change.kind === 'check' &&
      change.occurrence !== undefined &&
      task.repeat !== undefined &&
      (change.occurrence ?? undefined) !== task.dueDate
    // A check, not a toggle: the item already as asked (another Member did
    // the same meanwhile) is left alone.
    if (task.done !== done && !stale) {
      await changeTask(
        ctx,
        { user, group, list, task },
        {
          taskId: task._id,
          done,
          ...(today ? { today } : {}),
          ...(change.kind === 'check' && change.withSubtasks
            ? { withSubtasks: true }
            : {}),
          ...(change.kind === 'check' && change.occurrence !== undefined
            ? { occurrence: change.occurrence }
            : {}),
        },
      )
    }
    return await applied(task._id)
  },
})
