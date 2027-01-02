/**
 * A planned meal's groceries on the Group's lists (APP-2021). `groceryLines.add`
 * records on each item how much each meal asked for, and for which dish
 * (`tasks.mealShares`); taking the meal off the plan, or swapping its dish,
 * asks the person which of those groceries go too. Only what they confirm
 * comes off.
 */

import { isIsoDate } from '@gather/core/civil-date'
import {
  addGroceryAmounts,
  type GroceryMealRemoval,
  type GroceryMealShare,
  isGroceryQuantity,
  isShareOf,
  mealDish,
  mealRemovalChange,
  mealSharesNote,
  newShares,
  roundGroceryQuantity,
  withoutMeal,
} from '@gather/core/groceries'
import { isReminderClock } from '@gather/core/task-reminders'
import { ConvexError, type Infer, v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { isGroceryList } from './groceryCategories'
import {
  groceryAisleValidator,
  groceryMealShareValidator,
  groceryUnitValidator,
} from './groceryFields'
import { getMembership } from './groupAccess'
import { taskPriorityValidator } from './taskFields'
import { syncSend, type TaskReminder } from './taskReminders'

/** At most this many items are offered, or taken off at once. */
export const MEAL_GROCERIES_MAX = 100

/**
 * The most dinner links read in one query: those since the first Undo a
 * put-back holds (APP-2025), or one page of a Group's when a list becomes a
 * grocery list. Each would otherwise cost a query per dinner, and a put-back
 * of 100 items with a dozen dinners each can name over a thousand (APP-2036).
 */
const LINKS_AT_ONCE = 8000
/**
 * The most of a Group's dinner links a list becoming a grocery list reads
 * in bulk (APP-2036): a few queries in place of one or two per dinner, which
 * for 100 items of 21 dinners each pass Convex's 4096. Small rows, so well
 * within its 32,000 documents and 16 MiB read, beside the dinners and items.
 * Undo makes a link or two each time: decades of a household's.
 */
const GROUP_LINKS = 20000

/** The Group's grocery lists Gather writes to. */
export async function groceryLists(ctx: QueryCtx, group: Doc<'groups'>) {
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  return lists.filter(
    (list) => list.provider === 'local' && isGroceryList(group, list),
  )
}

/** Items on the Group's grocery lists: the open ones, or checked ones too. */
async function groceries(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  which: 'open' | 'all',
) {
  const found: Doc<'tasks'>[] = []
  for (const list of await groceryLists(ctx, group))
    found.push(
      ...(await ctx.db
        .query('tasks')
        .withIndex('by_list_and_done', (q) =>
          which === 'open'
            ? q.eq('listId', list._id).eq('done', false)
            : q.eq('listId', list._id),
        )
        .collect()),
    )
  return found
}

/**
 * Which shares are of a meal that departed (APP-2023): one off the plan, or
 * holding another dish now. Such a share wants nothing any more. Meals are
 * read once each.
 */
export function departedShares(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  /** How to read a dinner row: one read shared with the caller's. */
  dinner: (id: Id<'plannedDinners'>) => Promise<Doc<'plannedDinners'> | null> = (id) =>
    ctx.db.get(id),
) {
  const dishes = new Map<string, Promise<string | null>>()
  const dishOf = (mealId: Id<'plannedDinners'>) => {
    let found = dishes.get(mealId)
    if (!found) {
      found = dinner(mealId).then((meal) => (meal && meal.groupId === group._id ? mealDish(meal) : null))
      dishes.set(mealId, found)
    }
    return found
  }
  return async (task: Doc<'tasks'>) => {
    const gone = new Set<GroceryMealShare>()
    for (const share of task.mealShares ?? []) {
      const dish = await dishOf(share.mealId)
      if (dish === null || (share.dish !== undefined && share.dish !== dish)) gone.add(share)
    }
    return (share: GroceryMealShare) => gone.has(share)
  }
}

/** An item as the core grocery helpers read it. */
function listItem(task: Doc<'tasks'>) {
  return {
    id: task._id,
    title: task.title,
    done: task.done,
    quantity: task.quantity,
    unit: task.unit,
    meals: task.mealShares,
  }
}

/**
 * Whether the person wrote the item's note, or cleared it (APP-2034): one its
 * meals wrote follows them.
 */
export function hasOwnNote(task: Doc<'tasks'>): boolean {
  return task.noteByHand === true || (!!task.notes && task.notes !== mealSharesNote(task.mealShares))
}

/**
 * What taking meal `mealId`'s share off `task` does, for the dish it held,
 * with what the person would see change; null when it has no share there,
 * or nothing would visibly change. A checked item was bought and a repeating
 * one comes back anyway: both are left alone. Shares of departed meals
 * (`departedShares`) count for nothing and come off with it.
 */
export function removalOf(
  task: Doc<'tasks'>,
  mealId: Id<'plannedDinners'>,
  dish: string,
  departed?: (share: GroceryMealShare) => boolean,
) {
  if (task.done || task.repeat) return null
  const removal = withoutMeal(listItem(task), mealId, dish, task.mealMade === true, departed)
  if (!removal) return null
  const change = mealRemovalChange(task, removal)
  return change ? { removal, change } : null
}

/** The open grocery items meal `mealId` put on the list while it held `dish`. */
export async function mealGroceries(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
  dish: string,
) {
  const found: Array<{
    task: Doc<'tasks'>
    removal: GroceryMealRemoval
    change: NonNullable<ReturnType<typeof removalOf>>['change']
  }> = []
  const departedOn = departedShares(ctx, group)
  for (const task of await groceries(ctx, group, 'open')) {
    if (found.length >= MEAL_GROCERIES_MAX) break
    if (!task.mealShares?.some((share) => share.mealId === mealId)) continue
    const removal = removalOf(task, mealId, dish, await departedOn(task))
    if (removal) found.push({ task, ...removal })
  }
  return found
}

/**
 * Undo of taking a meal off the plan puts it back as a new row: the shares
 * the old row left on its items now name the new one, so taking it off
 * again still offers its groceries. Checked items move too: unchecked later,
 * they are the meal's again.
 */
export async function moveMealShares(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  from: Id<'plannedDinners'>,
  to: Id<'plannedDinners'>,
  /** The old row's dish, and the new row's: shares of that dish take the new one. */
  dish?: { from: string; to: string },
) {
  await moveSharesOf(ctx, group, [{ mealId: from, dish: dish?.from }], to, dish?.to)
}

/**
 * `moveMealShares` for several old rows at once (APP-2025), in one pass over
 * the groceries: a share of any of them names `to`, and one of the dish its
 * old row held takes `dish`. Set-aside shares move too (APP-2024): the new
 * row's Undo revives them.
 */
export async function moveSharesOf(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  from: ReadonlyArray<{ mealId: Id<'plannedDinners'>; dish?: string }>,
  to: Id<'plannedDinners'>,
  dish: string | undefined,
) {
  if (from.length === 0) return
  const old = new Map<string, string | undefined>(from.map((row) => [row.mealId, row.dish]))
  const moved = (shares: NonNullable<Doc<'tasks'>['mealShares']>) =>
    shares.map((share) => {
      if (!old.has(share.mealId)) return share
      const was = old.get(share.mealId)
      return {
        ...share,
        mealId: to,
        ...(was !== undefined && dish !== undefined && share.dish === was ? { dish } : {}),
      }
    })
  const names = (shares: Doc<'tasks'>['mealShares']) => shares?.some((share) => old.has(share.mealId))
  for (const task of await groceries(ctx, group, 'all')) {
    if (!names(task.mealShares) && !names(task.retiredShares)) continue
    await ctx.db.patch(task._id, {
      ...(task.mealShares ? { mealShares: moved(task.mealShares) } : {}),
      ...(task.retiredShares ? { retiredShares: moved(task.retiredShares) } : {}),
    })
  }
}

/**
 * Meal `mealId` no longer holds `dish` (taken off the plan, or swapped): its
 * share leaves `mealShares` on every open item without an amount where other
 * meals still want it, so nothing the person sees changes, and a note the
 * meals wrote names only them (APP-2024). Such items are never offered, so
 * nothing else would take the share off. It moves to `retiredShares`, where
 * the meal's Undo finds it (`reviveShares`): kept on the item, it survives
 * the item being taken off and put back. Items with an amount, checked ones
 * and repeating ones are left as they are (`removalOf`).
 */
export async function retireHiddenShares(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
  dish: string,
): Promise<void> {
  await retireHiddenSharesOf(ctx, group, [{ mealId, dish }])
}

/**
 * `retireHiddenShares` for several meals at once (APP-2025), in one read of
 * the open groceries: each item is read once, however many meals went.
 */
async function retireHiddenSharesOf(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  meals: ReadonlyArray<{ mealId: Id<'plannedDinners'>; dish: string }>,
  read: ShareReads = shareReads(ctx, group),
): Promise<void> {
  if (meals.length === 0) return
  const departedOn = departedShares(ctx, group, read.dinner)
  for (const stored of await groceries(ctx, group, 'open')) {
    if (stored.repeat || stored.quantity !== undefined || stored.unit !== undefined) continue
    let task = stored
    for (const { mealId, dish } of meals) {
      const share = task.mealShares?.find((each) => isShareOf(each, mealId, dish))
      if (!share || task.mealShares?.some((each) => each.quantity !== undefined || each.unit !== undefined))
        continue
      const removal = withoutMeal(
        listItem(task),
        mealId,
        dish,
        task.mealMade === true,
        await departedOn(task),
      )
      if (
        removal?.kind !== 'keep' ||
        removal.meals.length === 0 ||
        mealRemovalChange(task, removal) !== null
      )
        continue
      // Only this meal's share: another departed meal's share is for its own Undo.
      const shares = (task.mealShares ?? []).filter((each) => each !== share)
      task = {
        ...task,
        mealShares: shares,
        // With the dish it was for, so only that dish revives it.
        retiredShares: [...(task.retiredShares ?? []), { ...share, dish: share.dish ?? dish }],
        ...(hasOwnNote(task) ? {} : { notes: mealSharesNote(shares) }),
      }
    }
    if (task !== stored)
      await ctx.db.patch(task._id, {
        mealShares: task.mealShares,
        retiredShares: task.retiredShares,
        notes: task.notes,
      })
  }
}

/**
 * Meal `mealId` holds `dish` again (an Undo, or a swap back): its shares of
 * that dish that `retireHiddenShares` set aside go back in `mealShares`, and
 * a note the meals wrote names it again (APP-2024). Checked items too: a
 * meal's groceries stay its own once bought, as `moveMealShares` keeps them.
 */
export async function reviveShares(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
  dish: string,
): Promise<void> {
  for (const task of await groceries(ctx, group, 'all')) {
    const back = task.retiredShares?.filter((share) => share.mealId === mealId && share.dish === dish)
    if (!back?.length) continue
    const rest = task.retiredShares?.filter((share) => !back.includes(share)) ?? []
    const shares = [
      ...(task.mealShares ?? []),
      ...back.filter(
        (share) => !task.mealShares?.some((each) => each.mealId === share.mealId && each.dish === share.dish),
      ),
    ]
    await ctx.db.patch(task._id, {
      mealShares: shares,
      retiredShares: rest.length > 0 ? rest : undefined,
      ...(hasOwnNote(task) ? {} : { notes: mealSharesNote(shares) }),
    })
  }
}

/** An amount as any write stores it, or false when it is not one. */
function storedAmount(quantity: number | undefined) {
  if (quantity === undefined) return undefined
  const rounded = roundGroceryQuantity(quantity)
  return isGroceryQuantity(rounded) ? rounded : false
}

const itemFields = {
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
  notes: v.optional(v.string()),
  mealShares: v.optional(v.array(groceryMealShareValidator)),
  mealMade: v.optional(v.boolean()),
}
const itemObject = v.object(itemFields)

/**
 * A removed item's due date and priority (APP-2131); a grocery item has no
 * due time. Its reminder stays on the server, on its `groceryUndos` row.
 */
const taskDetailFields = {
  dueDate: v.optional(v.string()),
  priority: v.optional(taskPriorityValidator),
}
const taskDetailObject = v.object(taskDetailFields)
type TaskDetails = Infer<typeof taskDetailObject>

/** An item's task details `takeOff` keeps for its Undo, with only the fields it has. */
export function taskDetails(task: Doc<'tasks'>): TaskDetails {
  return {
    ...(task.dueDate !== undefined ? { dueDate: task.dueDate } : {}),
    ...(task.priority !== undefined ? { priority: task.priority } : {}),
  }
}
type ItemFields = Infer<typeof itemObject>

/**
 * What `mealGroceries.takeOff` took off (APP-2023), for its Undo: an item it
 * deleted, or one it made smaller with the state it left it in.
 */
export const takenValidator = v.union(
  v.object({
    kind: v.literal('removed'),
    /** The Undo it is (APP-2025): putting it back uses it up. Absent on snapshots from before. */
    undoId: v.optional(v.id('groceryUndos')),
    /** The row it was (APP-2025): a later Undo of the same item finds the one put back. */
    taskId: v.optional(v.id('tasks')),
    listId: v.id('taskLists'),
    title: v.string(),
    order: v.number(),
    category: v.optional(groceryAisleValidator),
    ...itemFields,
    /** Shares set aside on it (APP-2024): they come back with it. */
    retiredShares: v.optional(v.array(groceryMealShareValidator)),
    /**
     * Its due date and priority (APP-2131), from a task list it was on: they
     * come back with it. Absent on snapshots from before, which bring it back
     * without.
     */
    ...taskDetailFields,
  }),
  v.object({
    kind: v.literal('reduced'),
    undoId: v.optional(v.id('groceryUndos')),
    taskId: v.id('tasks'),
    /** As `takeOff` left it: what it took is `before` less this. */
    after: v.object({ title: v.string(), ...itemFields }),
    before: itemObject,
    /**
     * Where it was (APP-2025): should another dinner's prompt have taken the
     * rest off meanwhile, what this one took comes back as an item there.
     * Absent on snapshots from before.
     */
    listId: v.optional(v.id('taskLists')),
    order: v.optional(v.number()),
    category: v.optional(groceryAisleValidator),
  }),
)

export type Taken = Infer<typeof takenValidator>

/** The parts of an item `takeOff` changes, with only the fields it has. */
export function itemState(task: Doc<'tasks'>) {
  return {
    ...(task.quantity !== undefined ? { quantity: task.quantity } : {}),
    ...(task.unit !== undefined ? { unit: task.unit } : {}),
    ...(task.notes !== undefined ? { notes: task.notes } : {}),
    ...(task.mealShares !== undefined ? { mealShares: task.mealShares } : {}),
    ...(task.mealMade !== undefined ? { mealMade: task.mealMade } : {}),
  }
}

/** A value as JSON with object keys sorted and undefined fields left out. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part)
            .filter(([, field]) => field !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : part,
  )
}


/** How many links one lookup follows at most: far more than Undo ever makes. */
const RESTORE_HOPS = 1000

/**
 * How old an item's Undo links and unused Undos grow before they may go
 * (APP-2025): far older than any Undo is held. They go a few at a time as
 * new ones are made. A dinner's links stay: shares name its rows for as
 * long as an item keeps them.
 */
const RESTORE_LINK_DAYS = 7

/**
 * Records that Undo put planned meal `from` back as `to` (APP-2025), so a
 * snapshot, or a share on an item that was elsewhere, that still names
 * `from` finds `to`.
 */
export async function linkRestoredMeal(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  from: Id<'plannedDinners'>,
  to: Id<'plannedDinners'>,
  dish: { from?: string; to: string },
) {
  await ctx.db.insert('plannedDinnerRestores', {
    groupId: group._id,
    from,
    to,
    ...(dish.from !== undefined ? { fromDish: dish.from } : {}),
    toDish: dish.to,
  })
}

/**
 * Records that Undo gave planned meal `mealId` another dish in place
 * (APP-2027): a swap undone after the old dish's Recipe went. A share of
 * `from` on an item that was off the lists then, or in an Undo's snapshot,
 * takes `to` when it comes back, as one on the lists did.
 */
export async function linkUndoneDish(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
  dish: { from: string; to: string },
) {
  await linkRestoredMeal(ctx, group, mealId, mealId, dish)
}

/**
 * Planned meal `mealId` goes, holding `dish` (APP-2027). When Undo changed
 * its dish in place before, the dish it held as it went is recorded, as a
 * link to itself from and to that dish, since a swap since then is nowhere
 * recorded: a restore of an older row that led here (`goneMealLine`) moves
 * the shares of the dish it really held. Changes nothing for its shares.
 */
export async function recordRemovedDish(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
  dish: string,
) {
  const links = await ctx.db
    .query('plannedDinnerRestores')
    .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', mealId))
    .collect()
  if (!links.some((link) => link.to === link.from)) return
  await linkRestoredMeal(ctx, group, mealId, mealId, { from: dish, to: dish })
}

/** The dish a row held as it went, when `recordRemovedDish` recorded it. */
function removedDish(links: readonly Doc<'plannedDinnerRestores'>[]) {
  const records = links
    .filter((link) => link.to === link.from && link.fromDish === link.toDish)
    .sort((a, b) => b._creationTime - a._creationTime)
  return records[0]?.toDish
}

/**
 * The dish a share of `dish` names after the dish changes Undo made to its
 * own row (`linkUndoneDish`) since `since`, in the order they were made: a
 * change before the share was written did not reach it. With no time known
 * nothing changes: a share of that dish could be older or newer than any of
 * them.
 */
function dishAfterUndos(
  links: readonly Doc<'plannedDinnerRestores'>[],
  dish: string | undefined,
  since: number | undefined,
) {
  if (since === undefined) return dish
  let now = dish
  const own = links
    .filter((link) => link.to === link.from && link._creationTime > since)
    .sort((a, b) => a._creationTime - b._creationTime)
  for (const link of own) if (link.fromDish !== undefined && now === link.fromDish) now = link.toDish
  return now
}

async function pruneLinks(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  table: 'groceryRestores' | 'groceryUndos',
) {
  const cutoff = Date.now() - RESTORE_LINK_DAYS * 24 * 60 * 60 * 1000
  const old = await ctx.db
    .query(table)
    .withIndex('by_group', (q) => q.eq('groupId', group._id).lt('_creationTime', cutoff))
    .take(16)
  for (const link of old) await ctx.db.delete(link._id)
}

/**
 * A new Undo of taking groceries off item `taskId` (APP-2025), for the
 * snapshot `takeOff` answers: putting it back uses it up.
 */
export async function newGroceryUndo(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  task: Doc<'tasks'>,
  /** For an item it deletes: its reminder, which its Undo queues again (APP-2131). */
  { keepReminder = false }: { keepReminder?: boolean } = {},
) {
  const made = await madeOf(ctx, group, task)
  return await ctx.db.insert('groceryUndos', {
    groupId: group._id,
    taskId: task._id,
    listId: task.listId,
    ...(made && task.category === made.category ? { aisleAt: made.aisleAt ?? 0 } : {}),
    ...(made && keepsMadeNote(task, made) ? { noteAt: made.noteAt ?? 0 } : {}),
    ...(task.noteByHand ? { noteByHand: true } : {}),
    ...(task.noteByHandAt !== undefined ? { noteByHandAt: task.noteByHandAt } : {}),
    ...(keepReminder && task.reminder ? { reminder: task.reminder } : {}),
  })
}

/** When the item an Undo is of had its aisle and note set (APP-2025). */
function setTimes(undo: Doc<'groceryUndos'>) {
  return {
    aisleAt: undo.aisleAt ?? undo._creationTime,
    noteAt: undo.noteAt ?? undo._creationTime,
  }
}

type Made = NonNullable<Doc<'groceryRestores'>['made']>

/** The aisle and note Undo gave `task`, when a put-back made it: the same on each of its links. */
async function madeOf(ctx: QueryCtx, group: Doc<'groups'>, task: Doc<'tasks'>) {
  const links = await ctx.db
    .query('groceryRestores')
    .withIndex('by_group_to', (q) => q.eq('groupId', group._id).eq('to', task._id))
    .collect()
  return links.find((link) => link.made)?.made
}

/** `task` still has the note Undo gave it, or the meals' note since. */
function keepsMadeNote(task: Doc<'tasks'>, made: Made) {
  // No note where the meals would write none is not theirs: it was cleared.
  return (task.notes ?? '') === (made.notes ?? '') || (!!task.notes && task.notes === mealSharesNote(task.mealShares))
}

/**
 * The person wrote or cleared item `taskId`'s note by hand (APP-2034): the
 * note a put-back gave it counts as set now, so no Undo of taking groceries
 * off from before brings an older note over it, also when the text they
 * typed is the meals' own.
 */
export async function noteEditedByHand(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  taskId: Id<'tasks'>,
) {
  const noteAt = Date.now()
  for (const link of await ctx.db
    .query('groceryRestores')
    .withIndex('by_group_to', (q) => q.eq('groupId', groupId).eq('to', taskId))
    .collect())
    if (link.made) await ctx.db.patch(link._id, { made: { ...link.made, noteAt } })
}

/**
 * Taking groceries off wrote the note of item `taskId` its meals wrote anew
 * (APP-2034): the note a put-back gave it follows, so a later Undo still
 * reads it as the meals', not as one the person changed.
 */
export async function followMadeNote(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  taskId: Id<'tasks'>,
  notes: string | undefined,
  /** Written now, as a meal adding to it writes it: newer than any pending Undo's. */
  now = false,
) {
  for (const link of await ctx.db
    .query('groceryRestores')
    .withIndex('by_group_to', (q) => q.eq('groupId', group._id).eq('to', taskId))
    .collect())
    if (link.made)
      await ctx.db.patch(link._id, { made: { ...link.made, notes, ...(now ? { noteAt: Date.now() } : {}) } })
}

/**
 * Whether an Undo of taking groceries off may still add to item `taskId`:
 * one of it is pending, or a put-back made it, so a pending one of a row
 * before it can land on it.
 */
export async function mayGetGroceriesBack(ctx: QueryCtx, groupId: Id<'groups'>, taskId: Id<'tasks'>) {
  const undo = await ctx.db
    .query('groceryUndos')
    .withIndex('by_task', (q) => q.eq('taskId', taskId))
    .first()
  if (undo) return true
  const link = await ctx.db
    .query('groceryRestores')
    .withIndex('by_group_to', (q) => q.eq('groupId', groupId).eq('to', taskId))
    .first()
  return link !== null
}

/** Prunes Undos of taking groceries off a week old, a few at a time. */
export async function pruneGroceryUndos(ctx: MutationCtx, group: Doc<'groups'>) {
  await pruneLinks(ctx, group, 'groceryUndos')
}

/**
 * Item `taskId` on `listId` was edited by hand (APP-2025): it is the
 * person's now, so no Undo of taking groceries off it, or off a row it came
 * back in place of on that list, puts anything back on it. Such an Undo
 * that lands on another row stays usable but passes over this one, as one
 * of another list does, should the item move there.
 */
export async function forgetGroceryUndos(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  taskId: Id<'tasks'>,
  listId: Id<'taskLists'>,
) {
  const group = await ctx.db.get(groupId)
  if (!group) return
  // Its own list too, while it is not a grocery list: its Undos are for
  // when it is one again.
  const lists = new Set<string>([
    listId,
    ...(await groceryLists(ctx, group)).map((list) => list._id),
  ])
  // This item, or none open but this one checked: unchecked, it is where
  // the Undo lands.
  const landsOn = async (at: Id<'tasks'>, undo: Doc<'groceryUndos'>) => {
    const since = undo._creationTime
    const skip = undo.passOver ?? []
    const open = (await currentItem(ctx, group, lists, at, listId, since, undefined, skip)).task
    if (open) return open._id === taskId
    return (
      (await currentItem(ctx, group, lists, at, listId, since, taskId, skip)).task?._id === taskId
    )
  }
  const queue: Id<'tasks'>[] = [taskId]
  const seen = new Set<string>()
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const at = queue.shift()!
    if (seen.has(at)) continue
    seen.add(at)
    for (const undo of await ctx.db
      .query('groceryUndos')
      .withIndex('by_task', (q) => q.eq('taskId', at))
      .collect())
      if (undo.groupId !== groupId) continue
      // Of a row before it: only an Undo that puts back on this item, not
      // one an item beside it takes, or one that makes its own.
      else if (
        undo.listId === listId &&
        !undo.passOver?.includes(taskId) &&
        (at === taskId || (await landsOn(at, undo)))
      )
        await ctx.db.delete(undo._id)
      // That one stays usable, and never lands on this item: also one of
      // another list, should the item move there.
      else if (!undo.passOver?.includes(taskId))
        await ctx.db.patch(undo._id, { passOver: [...(undo.passOver ?? []), taskId] })
    const links = await ctx.db
      .query('groceryRestores')
      .withIndex('by_group_to', (q) => q.eq('groupId', groupId).eq('to', at))
      .collect()
    queue.push(...links.map((link) => link.from))
  }
}

/**
 * After `currentSharesOf` (APP-2025): a share of a dinner that holds
 * another dish by now (a swap, or its Undo, while the item was elsewhere),
 * or that was removed by now, is set aside as the swap or the removal
 * would have set it aside (APP-2024).
 */
export async function retireSwappedShares(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  /** The items as they are now. */
  tasks: ReadonlyArray<Pick<Doc<'tasks'>, 'mealShares'>>,
  /** Dinner rows read once, shared with `currentSharesOf`'s. */
  read: ShareReads = shareReads(ctx, group),
) {
  const swapped = new Map<string, { mealId: Id<'plannedDinners'>; dish: string }>()
  for (const task of tasks) {
    for (const share of task.mealShares ?? []) {
      if (share.dish === undefined) continue
      const mealId = share.mealId as Id<'plannedDinners'>
      const meal = await read.dinner(mealId)
      // Removed while it was elsewhere too, as its removal would have.
      if (!meal || (meal.groupId === group._id && mealDish(meal) !== share.dish))
        swapped.set(`${share.mealId}|${share.dish}`, { mealId, dish: share.dish })
    }
  }
  await retireHiddenSharesOf(ctx, group, [...swapped.values()], read)
}

type ShareReads = {
  dinner: (id: Id<'plannedDinners'>) => Promise<Doc<'plannedDinners'> | null>
  linksFrom: (id: Id<'plannedDinners'>) => Promise<Doc<'plannedDinnerRestores'>[]>
}

/**
 * Past this many dinners named on items coming onto a grocery list at once,
 * `shareReads` reads the Group's links in bulk (APP-2036). Fewer read their
 * own, a few queries each, so a long list naming few dinners reads no more
 * than it must.
 */
const BULK_DINNERS = 500

/** Whether `tasks` name enough dinners between them for `shareReads` to read in bulk. */
export function namesManyDinners(tasks: ReadonlyArray<Pick<Doc<'tasks'>, 'mealShares' | 'retiredShares'>>) {
  const named = new Set<string>()
  for (const task of tasks)
    for (const share of [...(task.mealShares ?? []), ...(task.retiredShares ?? [])]) {
      named.add(share.mealId)
      if (named.size > BULK_DINNERS) return true
    }
  return false
}

/** Reads of dinner rows and their links for `currentSharesOf`, each once. */
export function shareReads(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  /**
   * For items naming many dinners (`namesManyDinners`, APP-2036): read the
   * Group's dinner links, up to GROUP_LINKS, in a few queries, and no row
   * Undo replaced. Past that, each dinner's links are read on their own.
   */
  bulk = false,
): ShareReads {
  let byFrom: Promise<Map<string, Doc<'plannedDinnerRestores'>[]> | null> | undefined
  const grouped = () => {
    byFrom ??= (async () => {
      const map = new Map<string, Doc<'plannedDinnerRestores'>[]>()
      let read = 0
      let after: number | undefined
      for (;;) {
        // No more than one row past GROUP_LINKS: enough to know there are too many.
        const size = Math.min(LINKS_AT_ONCE, GROUP_LINKS + 1 - read)
        const page = await ctx.db
          .query('plannedDinnerRestores')
          .withIndex('by_group', (q) =>
            after === undefined ? q.eq('groupId', group._id) : q.eq('groupId', group._id).gt('_creationTime', after),
          )
          .take(size)
        read += page.length
        if (read > GROUP_LINKS) return null
        for (const row of page) map.set(row.from, [...(map.get(row.from) ?? []), row])
        if (page.length < size) return map
        after = page[page.length - 1]._creationTime
      }
    })()
    return byFrom
  }
  const dinners = new Map<string, Promise<Doc<'plannedDinners'> | null>>()
  const links = new Map<string, Promise<Doc<'plannedDinnerRestores'>[]>>()
  const once = <T>(memo: Map<string, Promise<T>>, id: string, read: () => Promise<T>) => {
    let found = memo.get(id)
    if (!found) {
      found = read()
      memo.set(id, found)
    }
    return found
  }
  const linksFrom = (id: Id<'plannedDinners'>) =>
    once(links, id, async () => {
      const map = bulk ? await grouped() : null
      if (map) return map.get(id) ?? []
      return ctx.db
        .query('plannedDinnerRestores')
        .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', id))
        .collect()
    })
  return {
    dinner: (id) =>
      once(dinners, id, async () => {
        // Undo put it back as another row: it was the Group's and is gone,
        // as a restore leaves only the row it replaces. No read for it: its
        // links are read anyway, to follow them.
        if (bulk && (await linksFrom(id)).some((link) => link.to !== link.from)) return null
        return ctx.db.get(id)
      }),
    linksFrom,
  }
}

/**
 * Shares as they belong now (APP-2025), for an item that comes onto a
 * grocery list: a share of a dinner Undo put back while it was elsewhere
 * names that dinner, as one moved with it would, and a set-aside share
 * whose dinner holds its dish again is wanted again (APP-2024). A dish Undo
 * gave a dinner in place since the item left the lists reaches its share
 * too (APP-2045). Null when nothing changes.
 */
export async function currentSharesOf(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  task: Doc<'tasks'>,
  /** Dinner rows and their links, read once each across many items. */
  read: ShareReads = shareReads(ctx, group),
  /** When it left the grocery lists (`leftGroceriesOf`), if known. */
  since?: number,
): Promise<Pick<Doc<'tasks'>, 'mealShares' | 'retiredShares' | 'notes'> | null> {
  if (!task.mealShares?.length && !task.retiredShares?.length) return null
  const now = async (share: GroceryMealShare) =>
    (await currentShare(ctx, group, share, read.dinner, read.linksFrom, since)) ?? share
  const same = (a: GroceryMealShare, b: GroceryMealShare) => a.mealId === b.mealId && a.dish === b.dish
  const live: GroceryMealShare[] = []
  for (const share of task.mealShares ?? []) live.push(await now(share))
  const aside: GroceryMealShare[] = []
  for (const share of task.retiredShares ?? []) {
    const moved = await now(share)
    if (live.some((each) => same(each, moved)) || aside.some((each) => same(each, moved))) continue
    const meal = await read.dinner(moved.mealId as Id<'plannedDinners'>)
    if (meal && meal.groupId === group._id && mealDish(meal) === moved.dish) live.push(moved)
    else aside.push(moved)
  }
  const changed =
    canonical(live) !== canonical(task.mealShares ?? []) ||
    canonical(aside) !== canonical(task.retiredShares ?? [])
  if (!changed) return null
  return {
    mealShares: live.length > 0 ? (live as Doc<'tasks'>['mealShares']) : undefined,
    retiredShares: aside.length > 0 ? (aside as Doc<'tasks'>['retiredShares']) : undefined,
    notes: hasOwnNote(task) ? task.notes : mealSharesNote(live),
  }
}

/**
 * Where an item's shares stand as it leaves the grocery lists now
 * (APP-2045): the Group's newest dinner link. A dish change Undo makes
 * after is a link newer than it, whatever the clock says; none older is.
 */
export async function leaveBoundary(ctx: QueryCtx, group: Doc<'groups'>) {
  const last = await ctx.db
    .query('plannedDinnerRestores')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .order('desc')
    .first()
  return last?._creationTime ?? 0
}

/**
 * When `task`, on list `list`, left the grocery lists (APP-2045): its own
 * record while it is on the list it moved onto and that list has not left
 * the lists again since, else the list's, from when it stopped being one
 * with the item on it. Unknown on a grocery list, and for what left before
 * either was kept.
 */
export function leftGroceriesOf(
  group: Doc<'groups'>,
  task: Doc<'tasks'>,
  list: Doc<'taskLists'> | null,
) {
  if (!list || isGroceryList(group, list)) return undefined
  const own = task.leftGroceries
  if (own && own.listId === list._id && own.listAt === list.leftGroceriesAt) return own.at ?? undefined
  return list.leftGroceriesAt
}

/**
 * The leave record `task` takes as it moves from list `from` onto `to`, no
 * grocery list (APP-2045): its shares are as they name them as it leaves
 * the grocery lists, so a dish Undo gives their dinner in place while it is
 * elsewhere reaches them as it comes back (`currentSharesOf`). From one
 * such list to another it keeps when it left them, unknown included: never
 * the time `to` left them, which may be after.
 */
export async function leaveOf(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  task: Doc<'tasks'>,
  from: Doc<'taskLists'> | null,
  to: Doc<'taskLists'>,
  /** Reads the boundary once for a parent and its subtasks. */
  boundary: () => Promise<number> = () => leaveBoundary(ctx, group),
): Promise<Pick<Doc<'tasks'>, 'leftGroceries'>> {
  if (!task.mealShares?.length && !task.retiredShares?.length) return {}
  const at = from && isGroceryList(group, from) ? await boundary() : (leftGroceriesOf(group, task, from) ?? null)
  return {
    leftGroceries: {
      at,
      listId: to._id,
      ...(to.leftGroceriesAt !== undefined ? { listAt: to.leftGroceriesAt } : {}),
    },
  }
}

/**
 * List `listId` stops being a grocery list (APP-2045): the Group names
 * another, or none, and it is no list of kind `groceries`. Its items leave
 * the grocery lists with it: the list records when, read for each item as
 * it moves or the list comes back (`leftGroceriesOf`), so a list of any
 * size costs one write. A record an item on it kept from before no longer
 * holds: the list's time changed.
 */
export async function listLeftGroceries(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  listId: Id<'taskLists'>,
) {
  const list = await ctx.db.get(listId)
  if (!list || list.groupId !== group._id || list.kind === 'groceries') return
  await ctx.db.patch(list._id, { leftGroceriesAt: await leaveBoundary(ctx, group) })
}

/**
 * `share` as it belongs now (APP-2025): to its meal while that is planned,
 * else to the row Undo put it back as, through as many Undos as it took. A
 * share of the dish the old row held takes the dish the new one holds. With
 * no row planned, it names the last row it reached, so that row's own Undo
 * moves it. Null when its meal is another Group's.
 */
async function currentShare(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  share: GroceryMealShare,
  /** How to read a dinner row: a put-back reads each once. */
  dinner: (id: Id<'plannedDinners'>) => Promise<Doc<'plannedDinners'> | null> = (id) =>
    ctx.db.get(id),
  /** How to read the links from a dinner row: a put-back reads them at once. */
  linksFrom: (id: Id<'plannedDinners'>) => Promise<Doc<'plannedDinnerRestores'>[]> = (id) =>
    ctx.db
      .query('plannedDinnerRestores')
      .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', id))
      .collect(),
  /**
   * When the share was as it names it: an Undo's snapshot's time, or when
   * its item left the grocery lists (APP-2045). Unknown for an item that
   * left them before that was recorded: its row's dish changes in place
   * then do not reach it.
   */
  since?: number,
): Promise<GroceryMealShare | null> {
  /** `since`: when the share was as it names it, for its row's dish changes. */
  type Step = { mealId: Id<'plannedDinners'>; dish?: string; at: number; since?: number }
  const as = (step: Step) => ({
    ...share,
    mealId: step.mealId,
    ...(step.dish !== undefined ? { dish: step.dish } : {}),
  })
  const queue: Step[] = [
    { mealId: share.mealId as Id<'plannedDinners'>, dish: share.dish, at: 0, since },
  ]
  const seen = new Set<string>()
  let last = queue[0]
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const step = queue.shift()!
    if (seen.has(step.mealId)) continue
    seen.add(step.mealId)
    const meal = await dinner(step.mealId)
    if (meal && meal.groupId !== group._id) return null
    const all = await linksFrom(step.mealId as Id<'plannedDinners'>)
    // A dish Undo gave the row in place, after the share was written (APP-2027).
    step.dish = dishAfterUndos(all, step.dish, step.since)
    if (meal) return as(step)
    const restores = all.filter((link) => link.to !== link.from)
    // With its time known, the share went where the row's first restore since
    // took it, as one on the list moved: a later replay's shortcut to a newer
    // row skips what happened to it on the way (APP-2027).
    const after =
      step.since === undefined
        ? restores
        : restores
            .filter((link) => link._creationTime > step.since!)
            .sort((a, b) => a._creationTime - b._creationTime)
            .slice(0, 1)
    if (after.length === 0 && step.at >= last.at) last = step
    for (const link of after)
      queue.push({
        mealId: link.to,
        dish:
          link.fromDish !== undefined && step.dish === link.fromDish ? link.toDish : step.dish,
        at: link._creationTime,
        since: link._creationTime,
      })
  }
  return as(last)
}

/**
 * The grocery item `taskId` is now on `listId` (APP-2025): the item itself,
 * else the one an Undo put back in its place, through as many as it took.
 * A row of its line on another list, or no grocery list at all, is not it:
 * the person moved it, and it is theirs there. Answers the first row that
 * is, the shares every such row holds (what is back already), and the rows
 * passed, gone or moved, so an item put back in their place is linked from
 * each. A link the row taken from got before it was taken from (`since`)
 * leads to an item put back beside it, not in its place: not followed.
 */
async function currentItem(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  lists: ReadonlySet<string>,
  taskId: Id<'tasks'>,
  listId: Id<'taskLists'>,
  since?: number,
  /** A row that is it even checked: one edited by hand, unchecked later. */
  edited?: Id<'tasks'>,
  /** Rows the person edited while the Undo landed elsewhere: never it. */
  passOver: ReadonlyArray<string> = [],
): Promise<{ task: Doc<'tasks'> | null; held: GroceryMealShare[]; passed: Id<'tasks'>[] }> {
  const queue = [taskId]
  const passed: Id<'tasks'>[] = []
  const held: GroceryMealShare[] = []
  let found: Doc<'tasks'> | null = null
  const seen = new Set<string>()
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const at = queue.shift()!
    if (seen.has(at)) continue
    seen.add(at)
    const task = await ctx.db.get(at)
    // Another Group's row is none of this one's: not followed, not linked.
    if (task && !lists.has(task.listId) && (await ctx.db.get(task.listId))?.groupId !== group._id)
      continue
    const here = task !== null && lists.has(task.listId) && task.listId === listId
    // A row another Undo put back and the person checked off was bought:
    // what it holds is back, and an item put back in its place goes next
    // to it. The row taken from, checked, is still it.
    // A checked row beside it was bought: not linked from.
    if (here && !passOver.includes(at) && (!task.done || at === taskId || at === edited))
      found ??= task
    else if (!here || passOver.includes(at)) passed.push(at)
    if (here) held.push(...(task.mealShares ?? []))
    const links = await ctx.db
      .query('groceryRestores')
      .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', at))
      .collect()
    for (const link of links)
      if (at !== taskId || since === undefined || link._creationTime > since) queue.push(link.to)
  }
  return { task: found, held, passed }
}

/**
 * The rows planned meal `from` passed through, gone ones only, each with the
 * dish a share of `dish` names there (APP-2025): a restore takes over the
 * shares of every one of them, however old the Undo it was.
 */
export async function goneMealLine(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  from: Id<'plannedDinners'>,
  dish: string | undefined,
) {
  const line: Array<{ mealId: Id<'plannedDinners'>; dish?: string }> = []
  // `since`: when a row was put back (APP-2027).
  const queue: Array<{ mealId: Id<'plannedDinners'>; dish?: string; since?: number }> = [
    { mealId: from, dish },
  ]
  const seen = new Set<string>()
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const at = queue.shift()!
    if (seen.has(at.mealId)) continue
    seen.add(at.mealId)
    if (await ctx.db.get(at.mealId)) continue
    const all = await ctx.db
      .query('plannedDinnerRestores')
      .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', at.mealId))
      .collect()
    // The dish it held as it went: `from`'s is given; a later row's was
    // recorded when Undo had changed it in place, else is the one it came
    // back with.
    const held = at.since === undefined ? at.dish : (removedDish(all) ?? dishAfterUndos(all, at.dish, at.since))
    line.push({ mealId: at.mealId, dish: held })
    for (const link of all.filter((each) => each.to !== each.from))
      queue.push({
        mealId: link.to,
        dish: link.fromDish !== undefined && held === link.fromDish ? link.toDish : held,
        since: link._creationTime,
      })
  }
  return line
}

/** The shares `before` had and `after` no longer has: what `takeOff` took. */
function takenShares(before: ItemFields, after: ItemFields) {
  const kept = new Set((after.mealShares ?? []).map(canonical))
  return (before.mealShares ?? []).filter((share) => !kept.has(canonical(share)))
}

type Shares = NonNullable<ItemFields['mealShares']>

/**
 * `shares` without the labels a note the person wrote or cleared at `at`
 * took the place of (APP-2034): all but those a meal wrote since. A share
 * keeps when it was added (`labeledAt`), so a label its meal brings later
 * is still new.
 */
export function unlabeled<T extends { label?: string; labeledAt?: number }>(
  shares: readonly T[],
  at = Number.POSITIVE_INFINITY,
): T[] {
  return shares.map((share) => {
    if (share.labeledAt !== undefined && share.labeledAt >= at) return share
    const { label: _, ...rest } = share
    return rest as T
  })
}

/** The item's note when the person wrote it, not its meals. */
function personalNote(fields: ItemFields) {
  return fields.notes && fields.notes !== mealSharesNote(fields.mealShares) ? fields.notes : undefined
}

/**
 * Puts back what `takeOff` took (APP-2023): the shares it took off and the
 * amount that went with them are added back to the item, or to the one an
 * Undo put back in its place, so Undos of dinners that shared an item give
 * the same list in any order (APP-2025). With no such item left, what was
 * taken comes back as a new item on its list. A share already back is not
 * added twice, so a second Undo of the same changes nothing. A share of a
 * meal Undo put back names that meal; one of a meal still gone stays, for
 * its own Undo to move. A snapshot comes from the client, so it is held to
 * the rules any write is: only the Group's grocery lists, amounts that are
 * amounts, and no share of another Group's meal. A checked item was bought
 * and is left alone, and so is one renamed since. Answers how many came back.
 */
export async function putBackGroceries(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  userId: Id<'users'>,
  taken: readonly Taken[],
): Promise<number> {
  if (taken.length > MEAL_GROCERIES_MAX) throw new ConvexError('Too many groceries at once')
  const lists = new Set<string>((await groceryLists(ctx, group)).map((list) => list._id))
  const amount = storedAmount
  /** A dinner row, once per put-back of many items. */
  const dinners = new Map<string, Promise<Doc<'plannedDinners'> | null>>()
  const dinner = (id: Id<'plannedDinners'>) => {
    let found = dinners.get(id)
    if (!found) {
      found = ctx.db.get(id)
      dinners.set(id, found)
    }
    return found
  }
  /** `currentShare`, once per meal and dish in a put-back of many items. */
  // A dinner's links made since the first of these Undos, read at once: a
  // share each names is one its dinner had then, or a restore before it
  // moved it on, so only links since can lead anywhere. Too many to read
  // at once, each is read when asked for.
  const since = taken.every((item) => item.undoId !== undefined)
    ? Math.min(
        ...(await Promise.all(taken.map((item) => ctx.db.get(item.undoId!)))).map(
          (undo) => undo?._creationTime ?? Number.POSITIVE_INFINITY,
        ),
      )
    : undefined
  const recent =
    since !== undefined && Number.isFinite(since)
      ? await ctx.db
          .query('plannedDinnerRestores')
          .withIndex('by_group', (q) => q.eq('groupId', group._id).gte('_creationTime', since))
          .take(LINKS_AT_ONCE + 1)
      : null
  const byFrom = new Map<string, Doc<'plannedDinnerRestores'>[]>()
  for (const link of recent ?? []) byFrom.set(link.from, [...(byFrom.get(link.from) ?? []), link])
  // Too many to read at once, each dinner's are read once, for every item
  // and snapshot time that asks.
  const fromEach = new Map<string, Promise<Doc<'plannedDinnerRestores'>[]>>()
  const linksFrom =
    recent && recent.length <= LINKS_AT_ONCE
      ? async (id: Id<'plannedDinners'>) => byFrom.get(id) ?? []
      : (id: Id<'plannedDinners'>) => {
          let found = fromEach.get(id)
          if (!found) {
            found = ctx.db
              .query('plannedDinnerRestores')
              .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', id))
              .collect()
            fromEach.set(id, found)
          }
          return found
        }
  const resolved = new Map<string, Promise<GroceryMealShare | null>>()
  /** `written`: when the share was as it names it (`currentShare`'s `since`). */
  const resolve = async (share: GroceryMealShare, written: number | undefined) => {
    const key = `${share.mealId}|${share.dish ?? ''}|${written ?? ''}`
    let found = resolved.get(key)
    if (!found) {
      const { quantity, unit, label, ...meal } = share
      found = currentShare(ctx, group, meal, dinner, linksFrom, written)
      resolved.set(key, found)
    }
    const now = await found
    return now ? { ...share, mealId: now.mealId, ...(now.dish !== undefined ? { dish: now.dish } : {}) } : null
  }
  /** Shares as any write stores them, naming their meals as they are now. */
  const checkedShares = async (
    shares: readonly GroceryMealShare[] | undefined,
    /** When the snapshot was taken: unknown for one from before Undos were recorded. */
    written: number | undefined,
  ) => {
    const found: Shares = []
    for (const share of shares ?? []) {
      const part = amount(share.quantity)
      if (part === false) continue
      const now = await resolve(share, written)
      if (!now) continue
      found.push({
        ...now,
        mealId: now.mealId as Id<'plannedDinners'>,
        ...(part !== undefined ? { quantity: part } : {}),
      })
    }
    return found
  }
  /** A new item with what was taken, linked from the row it replaces. */
  const create = async (
    /** The rows of its line it takes the place of: gone, or moved off its list. */
    from: readonly Id<'tasks'>[],
    item: {
      listId: Id<'taskLists'>
      title: string
      order: number
      category?: Doc<'tasks'>['category']
      quantity?: number
      unit?: Doc<'tasks'>['unit']
      notes?: string
      mealMade?: boolean
      /** When the row taken from had its aisle and note set: its Undo's. */
      times?: { aisleAt: number; noteAt: number }
      /** The row taken from had a note the person wrote or cleared (APP-2034). */
      noteByHand?: boolean
      /** When the person last wrote or cleared it, if they did. */
      handAt?: number
    },
    shares: Shares,
    /** Shares set aside on what was taken that stay set aside (APP-2024). */
    retired: Shares = [],
  ) => {
    const title = item.title.trim()
    const quantity = amount(item.quantity)
    if (!lists.has(item.listId) || !title || quantity === false || !Number.isFinite(item.order))
      return false
    const handAt = item.handAt
    const fields = {
      quantity,
      unit: item.unit,
      notes: item.notes || undefined,
      category: item.category,
      // Written or cleared by hand with these shares on it: not their labels.
      mealShares: shares.length > 0 ? (handAt !== undefined ? unlabeled(shares, handAt) : shares) : undefined,
      // Made for meals only while one is on it.
      mealMade: shares.length > 0 ? item.mealMade : undefined,
    }
    const id = await ctx.db.insert('tasks', {
      listId: item.listId,
      title,
      order: item.order,
      done: false,
      createdBy: userId,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
      ...(retired.length > 0 ? { retiredShares: handAt !== undefined ? unlabeled(retired, handAt) : retired } : {}),
      ...(item.noteByHand && shares.length > 0 ? { noteByHand: true } : {}),
      ...(handAt !== undefined ? { noteByHandAt: handAt } : {}),
    })
    const made = { category: item.category, notes: fields.notes, ...item.times }
    for (const row of from)
      await ctx.db.insert('groceryRestores', { groupId: group._id, from: row, to: id, made })
    // A link to a gone row this one replaces points here instead, so a line
    // an item came back in many times is still a step or two long. Not one
    // to a row that also leads to a row the person moved: that row is still
    // the item's, and the line keeps reaching it.
    for (const row of from) {
      if (await ctx.db.get(row)) continue
      const onward = await ctx.db
        .query('groceryRestores')
        .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', row))
        .collect()
      if (onward.some((link) => link.to !== id)) continue
      for (const link of await ctx.db
        .query('groceryRestores')
        .withIndex('by_group_to', (q) => q.eq('groupId', group._id).eq('to', row))
        .collect())
        await ctx.db.patch(link._id, { to: id, made: undefined })
    }
    if (from.length > 0) await pruneLinks(ctx, group, 'groceryRestores')
    return id
  }
  /**
   * A removed item's task details (APP-2131) back on the row it returns to,
   * each only where that row has none: one the person set since is theirs.
   * The snapshot comes from the app, so only a real date comes back from it;
   * the reminder comes from the Undo's own row, and only while it goes to a
   * Member. One still ahead is queued again, one whose moment passed
   * meanwhile is kept but not sent.
   */
  const restoreDetails = async (
    taskId: Id<'tasks'>,
    details: TaskDetails,
    kept: TaskReminder | undefined,
  ) => {
    const task = await ctx.db.get(taskId)
    if (!task) return
    const reminder =
      kept && isReminderClock(kept) && (await getMembership(ctx, group._id, kept.userId)) ? kept : undefined
    const patch = {
      ...(task.dueDate === undefined && details.dueDate !== undefined && isIsoDate(details.dueDate)
        ? { dueDate: details.dueDate }
        : {}),
      ...(task.priority === undefined && details.priority !== undefined ? { priority: details.priority } : {}),
      ...(task.reminder === undefined && reminder ? { reminder } : {}),
    }
    if (Object.keys(patch).length === 0) return
    await ctx.db.patch(task._id, patch)
    if (patch.reminder) await syncSend(ctx, { ...task, ...patch }, group._id, undefined)
  }
  /**
   * `shares`, and the amount `added` that went with them, added back to
   * `task`. A share it has again is back already, and so is its part of
   * the amount.
   */
  const addTo = async (
    task: Doc<'tasks'>,
    /** The shares every row of the item's line on its list holds. */
    held: readonly GroceryMealShare[],
    shares: Shares,
    added: { quantity?: number; unit?: Doc<'tasks'>['unit'] },
    mealMade: boolean | undefined,
    /** A note the person wrote on the item as it was taken. */
    personal: string | undefined,
    /** Shares set aside on what was taken that stay set aside (APP-2024). */
    retired: Shares = [],
    /**
     * The aisle and note of the row taken from, and when they were set: newer
     * than those a put-back gave `task`, each replaces one the person left.
     */
    taken?: {
      times?: { aisleAt: number; noteAt: number }
      category?: Doc<'tasks'>['category']
      notes?: string
      mealShares?: readonly GroceryMealShare[]
      /** The row taken from had a note of the person's, and they cleared it since. */
      cleared?: boolean
      /** The row taken from had, as it was taken, a note the person wrote or cleared (APP-2034). */
      noteByHand?: boolean
      /** `task` is the row taken from: what its note became since is newer. */
      sameRow?: boolean
      /** When the person last wrote or cleared its note, if they did (APP-2034). */
      handAt?: number
    },
  ) => {
    // A share of a meal Undo put back while the item was off its list names
    // that meal now, as a share moved with it would.
    const now = async (list: readonly GroceryMealShare[]) =>
      // On a grocery list, a dish change in place already reached them.
      Promise.all(list.map(async (share) => (await resolve(share, Number.POSITIVE_INFINITY)) ?? share))
    const own = (await now(task.mealShares ?? [])) as Shares
    const missing = newShares(await now(held), shares)
    if (missing.length === 0) return false
    let quantity = added.quantity
    if (quantity !== undefined && missing.length < shares.length) {
      // In the snapshot's unit: 1000 g back of a kilo taken is all of it.
      let back: { quantity?: number; unit?: Doc<'tasks'>['unit'] } = { quantity: 0, unit: added.unit }
      for (const share of shares)
        if (!missing.includes(share)) back = addGroceryAmounts(back, share) ?? back
      quantity = roundGroceryQuantity(Math.max(0, quantity - (back.quantity ?? 0)))
    }
    // No amount taken (an item without one) adds none back. One that no
    // longer adds up (the person changed its unit since) leaves the item as
    // they made it: no share without its amount.
    const restores = quantity !== undefined && quantity > 0
    const sum = restores ? addGroceryAmounts(task, { quantity, unit: added.unit }) : null
    if (restores && !sum) return false
    let mealShares = [...own, ...missing] as Shares
    const byHand = taken?.noteByHand === true
    // A share an Undo puts back comes without a label a note the person
    // wrote or cleared since took the place of: on the row it was taken
    // from, or on this one.
    const handAt = taken?.handAt
    const rowHandAt = task.noteByHandAt
    const muteAt =
      handAt === undefined ? rowHandAt : rowHandAt === undefined ? handAt : Math.max(handAt, rowHandAt)
    const aside = [
      ...(task.retiredShares ?? []),
      ...(muteAt !== undefined ? unlabeled(retired, muteAt) : retired).filter(
        (share) =>
          !mealShares.some((each) => each.mealId === share.mealId && each.dish === share.dish) &&
          !task.retiredShares?.some((each) => each.mealId === share.mealId && each.dish === share.dish),
      ),
    ]
    // A note the meals wrote follows them; one the person wrote stays, and
    // one they wrote on what was taken comes back with it.
    // Empty where its meals would write one, the person cleared it.
    // Put back from a snapshot (made): the later of its snapshot and this
    // one has the row's last aisle, and note, unless the person changed it.
    const made = await madeOf(ctx, group, task)
    // Not the one Undo gave it, the person changed it.
    const ownNote =
      (task.notes ?? '') !== (mealSharesNote(task.mealShares) ?? '') ||
      (!!made && !keepsMadeNote(task, made)) ||
      taken?.cleared === true ||
      task.noteByHand === true
    const times = taken?.times
    const newerAisle = !!made && !!times && times.aisleAt >= (made.aisleAt ?? 0)
    const newerNote = !!made && !!times && times.noteAt >= (made.noteAt ?? 0)
    const lastAisle = newerAisle && task.category === made?.category
    const lastNote = newerNote && !!made && keepsMadeNote(task, made)
    // The row's last note: the person's, cleared, or the meals'. Empty, or
    // reading as the meals' own, only its Undo knows the person wrote it.
    const lastByHand = lastNote && taken?.noteByHand === true
    const lastOwn =
      lastNote && (lastByHand || (taken?.notes ?? '') !== (mealSharesNote(taken?.mealShares) ?? ''))
    // Written or cleared by hand while its shares were on the row, the note
    // no longer carries their labels, so they never write it again. The last
    // note: every share on the row was there. An older one: its own shares.
    // No label from before the person's last note, on the row taken from or
    // this one, on any share the item holds now.
    if (muteAt !== undefined) mealShares = unlabeled(mealShares, muteAt) as Shares
    // Text the person wrote on what was taken outlasts a note meals wrote
    // since, not one they wrote or cleared on the item later.
    const handText =
      !lastNote &&
      byHand &&
      !!taken?.notes &&
      !task.noteByHand &&
      !taken?.sameRow &&
      !(rowHandAt !== undefined && (times?.noteAt ?? 0) <= rowHandAt)
    // Cleared by hand, the note holds only labels meals wrote since.
    const notes = lastNote
      ? lastOwn
        ? (taken?.notes || undefined) ?? (lastByHand ? mealSharesNote(mealShares) : undefined)
        : mealSharesNote(mealShares)
      : handText
        ? taken?.notes
        : ownNote
          ? task.notes
          : // An older snapshot's note is not the row's last.
            ((made && !newerNote ? undefined : personal) ?? mealSharesNote(mealShares))
    const category = lastAisle ? taken?.category : task.category
    // Each of its aisle and note this snapshot gave it is as Undo made it,
    // as of then; one the person changed stays theirs.
    if (made && times && (lastAisle || lastNote)) {
      const now = {
        category: lastAisle ? category : made.category,
        notes: lastNote ? notes : made.notes,
        aisleAt: lastAisle ? times.aisleAt : made.aisleAt,
        noteAt: lastNote ? times.noteAt : made.noteAt,
      }
      for (const link of await ctx.db
        .query('groceryRestores')
        .withIndex('by_group_to', (q) => q.eq('groupId', group._id).eq('to', task._id))
        .collect())
        if (link.made) await ctx.db.patch(link._id, { made: now })
    }
    await ctx.db.patch(task._id, {
      ...(lastAisle ? { category } : {}),
      ...(sum ? { quantity: sum.quantity, unit: sum.unit } : {}),
      mealShares,
      notes,
      // The row's last note decides whether it is one the person cleared.
      // Cleared by hand, then labeled by a meal since: the meals' note.
      ...(muteAt !== undefined && muteAt !== rowHandAt ? { noteByHandAt: muteAt } : {}),
      ...(lastNote
        ? { noteByHand: lastByHand && (taken?.notes || !notes) ? true : undefined }
        : handText
          ? { noteByHand: true }
          : {}),
      // An item no meal was left on is the person's: the meals' again when
      // it was theirs before.
      ...(own.length === 0 && mealMade ? { mealMade } : {}),
      ...(aside.length > (task.retiredShares?.length ?? 0) ? { retiredShares: aside } : {}),
    })
    return true
  }
  /**
   * Shares set aside on a deleted item (APP-2024), as they belong now: one
   * whose dinner holds its dish again by now (its Undo ran while the item
   * was gone) is wanted again, the rest stay set aside. Only on an item
   * that comes back with a share of its own.
   */
  const setAside = async (
    live: Shares,
    given: readonly GroceryMealShare[] | undefined,
    written: number | undefined,
  ) => {
    const revived: Shares = []
    const retired: Shares = []
    if (live.length === 0) return { revived, retired }
    for (const share of await checkedShares(given, written)) {
      const same = (each: GroceryMealShare) => each.mealId === share.mealId && each.dish === share.dish
      if (live.some(same) || revived.some(same) || retired.some(same)) continue
      const meal = await dinner(share.mealId)
      if (meal && mealDish(meal) === share.dish) revived.push(share)
      else retired.push(share)
    }
    return { revived, retired }
  }
  /**
   * Still the item that was taken from: open and called the same. Checked,
   * it was bought; renamed, it is the person's now.
   */
  const sameItem = (task: Doc<'tasks'>, title: string) => !task.done && task.title === title.trim()
  let back = 0
  for (const item of taken) {
    // An Undo puts back once: sent again, or after the item was edited by
    // hand, it puts nothing back.
    let times: { aisleAt: number; noteAt: number } | undefined
    let since: number | undefined
    let passOver: Id<'tasks'>[] = []
    let noteByHand = false
    let handAt: number | undefined
    let kept: TaskReminder | undefined
    if (item.undoId !== undefined) {
      const undo = await ctx.db.get(item.undoId)
      if (!undo || undo.groupId !== group._id) continue
      noteByHand = undo.noteByHand === true
      times = setTimes(undo)
      handAt = undo.noteByHandAt ?? (noteByHand ? times.noteAt : undefined)
      since = undo._creationTime
      passOver = undo.passOver ?? []
      // Only for the item this Undo was made for: never another item's reminder.
      kept = undo.taskId === item.taskId && undo.listId === item.listId ? undo.reminder : undefined
      await ctx.db.delete(undo._id)
    }
    if (item.kind === 'removed') {
      const live = await checkedShares(item.mealShares, since)
      const { revived, retired } = await setAside(live, item.retiredShares, since)
      const shares = [...live, ...revived]
      const { task: target, held, passed } = item.taskId
        ? await currentItem(ctx, group, lists, item.taskId, item.listId, since, undefined, passOver)
        : { task: null, held: [], passed: [] }
      if (target) {
        const quantity = amount(item.quantity)
        if (!sameItem(target, item.title) || quantity === false) continue
        const added = { quantity, unit: item.unit }
        const latest = {
          times,
          category: item.category,
          notes: item.notes,
          mealShares: item.mealShares,
          noteByHand,
          handAt,
        }
        if (
          await addTo(
            target,
            held,
            shares,
            added,
            item.mealMade,
            noteByHand ? item.notes || undefined : personalNote(item),
            retired,
            latest,
          )
        ) {
          await restoreDetails(target._id, item, kept)
          back++
        }
        continue
      }
      // A note the meals wrote names a share that is wanted again too.
      const notes =
        revived.length > 0 && !noteByHand && !personalNote(item) ? mealSharesNote(shares) : item.notes
      const created = await create(passed, { ...item, notes, times, noteByHand, handAt }, shares, retired)
      if (created) {
        await restoreDetails(created, item, kept)
        back++
      }
      continue
    }
    const before = amount(item.before.quantity)
    const after = amount(item.after.quantity)
    if (before === false || after === false) continue
    const shares = await checkedShares(takenShares(item.before, item.after), since)
    if (shares.length === 0) continue
    const quantity =
      before === undefined && after === undefined
        ? undefined
        : roundGroceryQuantity((before ?? 1) - (after ?? 1))
    if (quantity !== undefined && !(quantity >= 0)) continue
    // A snapshot from before lists were recorded cannot tell the item's
    // list from another's: it puts nothing back.
    if (item.listId === undefined || item.order === undefined) continue
    const { task: target, held, passed } = await currentItem(
      ctx,
      group,
      lists,
      item.taskId,
      item.listId,
      since,
      undefined,
      passOver,
    )
    if (target) {
      if (!sameItem(target, item.after.title)) continue
      const added = { quantity, unit: item.before.unit }
      if (
        await addTo(
          target,
          held,
          shares,
          added,
          item.before.mealMade,
          // The row it was taken from kept its note: one the person changed
          // since is theirs, cleared too.
          target._id === item.taskId
            ? undefined
            : noteByHand
              ? item.before.notes || undefined
              : personalNote(item.before),
          [],
          {
            times,
            category: item.category,
            notes: item.before.notes,
            mealShares: item.before.mealShares,
            cleared: target._id === item.taskId && !target.notes && !!personalNote(item.after),
            noteByHand,
            sameRow: target._id === item.taskId,
            handAt,
          },
        )
      )
        back++
      continue
    }
    // Another dinner's prompt took the rest, and its Undo has not put the
    // item back yet: what this one took comes back on its own, and that
    // Undo adds to it.
    const created = await create(
      passed,
      {
        listId: item.listId,
        title: item.after.title,
        order: item.order,
        category: item.category,
        quantity,
        unit: item.before.unit,
        notes: noteByHand ? item.before.notes : (personalNote(item.before) ?? mealSharesNote(shares)),
        times,
        noteByHand,
        handAt,
        // Only what the meals took: theirs, whatever the item it came off was.
        mealMade: true,
      },
      shares,
    )
    if (created) back++
  }
  return back
}
