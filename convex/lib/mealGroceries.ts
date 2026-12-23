/**
 * A planned meal's groceries on the Group's lists (APP-2021). `groceryLines.add`
 * records on each item how much each meal asked for, and for which dish
 * (`tasks.mealShares`); taking the meal off the plan, or swapping its dish,
 * asks the person which of those groceries go too. Only what they confirm
 * comes off.
 */

import {
  addGroceryAmounts,
  type GroceryMealRemoval,
  type GroceryMealShare,
  groceryKey,
  isGroceryQuantity,
  isShareOf,
  mealDish,
  mealRemovalChange,
  mealSharesNote,
  roundGroceryQuantity,
  withoutMeal,
} from '@gather/core/groceries'
import { ConvexError, type Infer, v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { isGroceryList } from './groceryCategories'
import {
  groceryAisleValidator,
  groceryMealShareValidator,
  groceryUnitValidator,
} from './groceryFields'

/** At most this many items are offered, or taken off at once. */
export const MEAL_GROCERIES_MAX = 100

/** A put-back reads at most this many recent dinner links at once (APP-2025). */
const RECENT_LINKS = 1000
/** The most of a Group's dinner links read at once when a list becomes a grocery list. */
const GROUP_LINKS = 8000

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

/** Whether the person wrote the item's note: one its meals wrote follows them. */
export function hasOwnNote(task: Doc<'tasks'>): boolean {
  return !!task.notes && task.notes !== mealSharesNote(task.mealShares)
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
export async function newGroceryUndo(ctx: MutationCtx, group: Doc<'groups'>, task: Doc<'tasks'>) {
  const made = await madeOf(ctx, group, task)
  return await ctx.db.insert('groceryUndos', {
    groupId: group._id,
    taskId: task._id,
    listId: task.listId,
    ...(made && task.category === made.category ? { aisleAt: made.aisleAt ?? 0 } : {}),
    ...(made && keepsMadeNote(task, made) ? { noteAt: made.noteAt ?? 0 } : {}),
  })
}

/**
 * Records on each Undo of a take-off the shares other open items of the
 * same name on its list hold now that it is done (APP-2026), reading each
 * list once. Its Undo leaves out a share one of them holds that is not here.
 */
export async function noteBesideShares(ctx: MutationCtx, taken: readonly Taken[]) {
  const open = new Map<string, Doc<'tasks'>[]>()
  for (const item of taken) {
    if (item.undoId === undefined || item.listId === undefined) continue
    let rows = open.get(item.listId)
    if (!rows) {
      const listId = item.listId
      rows = await ctx.db
        .query('tasks')
        .withIndex('by_list_and_done', (q) => q.eq('listId', listId).eq('done', false))
        .collect()
      open.set(listId, rows)
    }
    const key = groceryKey(item.kind === 'removed' ? item.title : item.after.title)
    if (!key) continue
    const shares = rows
      .filter((row) => row._id !== item.taskId && groceryKey(row.title) === key)
      .flatMap((row) => row.mealShares ?? [])
    await ctx.db.patch(item.undoId, { beside: { key, shares } })
  }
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

/** Reads of dinner rows and their links for `currentSharesOf`, each once. */
export function shareReads(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  /**
   * Read the Group's dinner links in one go, for many items at once: up to
   * GROUP_LINKS of them; past that, each dinner's on its own.
   */
  allLinks = false,
): ShareReads {
  let byFrom: Promise<Map<string, Doc<'plannedDinnerRestores'>[]> | null> | undefined
  const grouped = () => {
    byFrom ??= ctx.db
      .query('plannedDinnerRestores')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .take(GROUP_LINKS + 1)
      .then((rows) => {
        if (rows.length > GROUP_LINKS) return null
        const map = new Map<string, Doc<'plannedDinnerRestores'>[]>()
        for (const row of rows) map.set(row.from, [...(map.get(row.from) ?? []), row])
        return map
      })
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
  return {
    dinner: (id) => once(dinners, id, () => ctx.db.get(id)),
    linksFrom: (id) =>
      once(links, id, async () => {
        const map = allLinks ? await grouped() : null
        if (map) return map.get(id) ?? []
        return ctx.db
          .query('plannedDinnerRestores')
          .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', id))
          .collect()
      }),
  }
}

/**
 * Shares as they belong now (APP-2025), for an item that comes onto a
 * grocery list: a share of a dinner Undo put back while it was elsewhere
 * names that dinner, as one moved with it would, and a set-aside share
 * whose dinner holds its dish again is wanted again (APP-2024). Null when
 * nothing changes.
 */
export async function currentSharesOf(
  ctx: QueryCtx,
  group: Doc<'groups'>,
  task: Doc<'tasks'>,
  /** Dinner rows and their links, read once each across many items. */
  read: ShareReads = shareReads(ctx, group),
): Promise<Pick<Doc<'tasks'>, 'mealShares' | 'retiredShares' | 'notes'> | null> {
  if (!task.mealShares?.length && !task.retiredShares?.length) return null
  const now = async (share: GroceryMealShare) =>
    (await currentShare(ctx, group, share, read.dinner, read.linksFrom)) ?? share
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
): Promise<GroceryMealShare | null> {
  type Step = { mealId: Id<'plannedDinners'>; dish?: string; at: number }
  const as = (step: Step) => ({
    ...share,
    mealId: step.mealId,
    ...(step.dish !== undefined ? { dish: step.dish } : {}),
  })
  const queue: Step[] = [
    { mealId: share.mealId as Id<'plannedDinners'>, dish: share.dish, at: 0 },
  ]
  const seen = new Set<string>()
  let last = queue[0]
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const step = queue.shift()!
    if (seen.has(step.mealId)) continue
    seen.add(step.mealId)
    const meal = await dinner(step.mealId)
    if (meal) return meal.groupId === group._id ? as(step) : null
    const links = await linksFrom(step.mealId as Id<'plannedDinners'>)
    if (links.length === 0 && step.at >= last.at) last = step
    for (const link of links)
      queue.push({
        mealId: link.to,
        dish:
          link.fromDish !== undefined && step.dish === link.fromDish ? link.toDish : step.dish,
        at: link._creationTime,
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
/** A share an item on the list holds, with `at`: the item, and its place there. */
type HeldShare = GroceryMealShare & { at: string }

/** The shares `task` holds, each told apart from any other row's or place's. */
function heldOn(task: Doc<'tasks'>): HeldShare[] {
  return (task.mealShares ?? []).map((share, place) => ({ ...share, at: `${task._id}#${place}` }))
}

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
): Promise<{
  task: Doc<'tasks'> | null
  /** The shares its line holds, each with `at`: its row and place there. */
  held: HeldShare[]
  passed: Id<'tasks'>[]
  /** The rows of its line on `listId`. */
  line: Id<'tasks'>[]
}> {
  const queue = [taskId]
  const passed: Id<'tasks'>[] = []
  const held: HeldShare[] = []
  const line: Id<'tasks'>[] = []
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
    if (here) {
      held.push(...heldOn(task))
      line.push(at)
    }
    const links = await ctx.db
      .query('groceryRestores')
      .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', at))
      .collect()
    for (const link of links)
      if (at !== taskId || since === undefined || link._creationTime > since) queue.push(link.to)
  }
  return { task: found, held, passed, line }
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
  const queue = [{ mealId: from, dish }]
  const seen = new Set<string>()
  while (queue.length > 0 && seen.size < RESTORE_HOPS) {
    const at = queue.shift()!
    if (seen.has(at.mealId)) continue
    seen.add(at.mealId)
    if (await ctx.db.get(at.mealId)) continue
    line.push(at)
    const links = await ctx.db
      .query('plannedDinnerRestores')
      .withIndex('by_group_from', (q) => q.eq('groupId', group._id).eq('from', at.mealId))
      .collect()
    for (const link of links)
      queue.push({
        mealId: link.to,
        dish: link.fromDish !== undefined && at.dish === link.fromDish ? link.toDish : at.dish,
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
          .take(RECENT_LINKS + 1)
      : null
  const byFrom = new Map<string, Doc<'plannedDinnerRestores'>[]>()
  for (const link of recent ?? []) byFrom.set(link.from, [...(byFrom.get(link.from) ?? []), link])
  const linksFrom =
    recent && recent.length <= RECENT_LINKS
      ? async (id: Id<'plannedDinners'>) => byFrom.get(id) ?? []
      : undefined
  const resolved = new Map<string, Promise<GroceryMealShare | null>>()
  const resolve = async (share: GroceryMealShare) => {
    const key = `${share.mealId}|${share.dish ?? ''}`
    let found = resolved.get(key)
    if (!found) {
      const { quantity, unit, label, ...meal } = share
      found = currentShare(ctx, group, meal, dinner, linksFrom)
      resolved.set(key, found)
    }
    const now = await found
    return now ? { ...share, mealId: now.mealId, ...(now.dish !== undefined ? { dish: now.dish } : {}) } : null
  }
  /** Shares as any write stores them, naming their meals as they are now. */
  const checkedShares = async (shares: readonly GroceryMealShare[] | undefined) => {
    const found: Shares = []
    for (const share of shares ?? []) {
      const part = amount(share.quantity)
      if (part === false) continue
      const now = await resolve(share)
      if (!now) continue
      found.push({
        ...now,
        mealId: now.mealId as Id<'plannedDinners'>,
        ...(part !== undefined ? { quantity: part } : {}),
      })
    }
    return found
  }
  /**
   * The open items on each list this Undo puts back onto, as they were
   * before it put anything back (APP-2026): read once, so an item it makes
   * or adds to is not one added beside it.
   */
  const openBefore = new Map<string, Doc<'tasks'>[]>()
  for (const listId of new Set(taken.map((item) => item.listId))) {
    if (!listId || !lists.has(listId)) continue
    openBefore.set(
      listId,
      await ctx.db
        .query('tasks')
        .withIndex('by_list_and_done', (q) => q.eq('listId', listId).eq('done', false))
        .collect(),
    )
  }
  /** One meal and one dish, as `newShares` matches them. */
  const sameMeal = (a: GroceryMealShare, b: GroceryMealShare) =>
    a.mealId === b.mealId && (a.dish === undefined || b.dish === undefined || a.dish === b.dish)
  const measured = (share: GroceryMealShare) =>
    share.quantity !== undefined || share.unit !== undefined
  /**
   * Two shares for one meal and dish that are one need: both without an
   * amount, or with amounts that add up. A tin and grams are two needs, and
   * so are a share without an amount and one with, even of one dinner.
   */
  const sameNeed = (a: GroceryMealShare, b: GroceryMealShare) =>
    sameMeal(a, b) &&
    measured(a) === measured(b) &&
    (!measured(a) || addGroceryAmounts(a, b) !== null || addGroceryAmounts(b, a) !== null)
  /**
   * Pairs each of `b` with one of `a` that `match` takes, each used once:
   * what of `a` is left, what of `b` found none, and the pairs.
   */
  const pairUp = <A extends GroceryMealShare, B extends GroceryMealShare>(
    a: readonly A[],
    b: readonly B[],
    match: (x: A, y: B) => boolean,
  ) => {
    const left = [...a]
    const unmatched: B[] = []
    const pairs: Array<[A, B]> = []
    for (const share of b) {
      const at = left.findIndex((each) => match(each, share))
      if (at < 0) unmatched.push(share)
      else pairs.push([left.splice(at, 1)[0], share])
    }
    return { left, unmatched, pairs }
  }
  const named = <T extends GroceryMealShare>(list: readonly T[]) =>
    Promise.all(list.map(async (share) => ((await resolve(share)) as T | null) ?? share))
  /**
   * The shares on the list an earlier snapshot of this put-back already
   * counted as back, each by its row and place (APP-2026): each counts once.
   */
  const used = new Set<string>()
  /**
   * Which of `shares` are back already, each covered by one share the list
   * holds, used once across the whole put-back (APP-2026):
   * - one a row of the item's own line holds (`lineHeld`, as `currentItem`
   *   answers it), of the same meal and dish, both with an amount or both
   *   without: what is back already;
   * - else one another open item of the same name on `listId` holds now that
   *   it did not hold once the take-off was done, nor got back from an Undo
   *   since (`recorded`), as the week menu adds one for a dinner whose share
   *   was off the list. That item is not the one taken from, so nothing is
   *   put back onto it, but the list has that dinner's part again. It covers
   *   a share of the same need only. An Undo from before records nothing:
   *   none of these.
   * `use` records what covered them once the put-back goes ahead.
   */
  const coveredOf = async (
    listId: Id<'taskLists'>,
    title: string,
    line: readonly Id<'tasks'>[],
    lineHeld: readonly HeldShare[],
    recorded: Doc<'groceryUndos'>['beside'],
    shares: Shares,
  ): Promise<{ covered: Shares; use: () => void }> => {
    const key = groceryKey(title)
    const free = <T extends HeldShare>(list: readonly T[]) => list.filter((share) => !used.has(share.at))
    const onLine = await named(free(lineHeld))
    const byLine = pairUp(
      onLine,
      shares,
      (a, b) => sameMeal(a, b) && measured(a) === measured(b),
    )
    const covered: Shares = byLine.pairs.map(([, share]) => share)
    const took: string[] = byLine.pairs.map(([held]) => held.at)
    const rest = byLine.unmatched
    const done = { covered, use: () => took.forEach((at) => used.add(at)) }
    if (!key || recorded?.key !== key || rest.length === 0) return done
    const now = (openBefore.get(listId) ?? [])
      .filter((row) => !line.includes(row._id) && groceryKey(row.title) === key)
      .flatMap(heldOn)
    // A share still as it was cancels out unread. Only one of a meal still
    // to come back can cover anything; only those, and recorded ones that
    // could be them, are looked up.
    const exact = pairUp(
      now,
      recorded.shares,
      (a, b) => a.mealId === b.mealId && a.dish === b.dish && a.unit === b.unit,
    )
    const meals = new Set(rest.map((share) => share.mealId as string))
    // A share names its meal as it was when written: one of a meal still
    // planned is that meal, so only one of a meal to come back, or of one
    // an Undo put back since, can be one of them. With the links since read
    // at once, those are the meals they lead from.
    const mayBe = async (share: GroceryMealShare) =>
      meals.has(share.mealId) ||
      (linksFrom
        ? byFrom.has(share.mealId)
        : !(await dinner(share.mealId as Id<'plannedDinners'>)))
    const candidates: HeldShare[] = []
    for (const share of exact.left) if (await mayBe(share)) candidates.push(share)
    const newer = (await named(candidates)).filter((share) => meals.has(share.mealId))
    if (newer.length === 0) return done
    const dishes = new Set(newer.map((share) => share.dish))
    const older: GroceryMealShare[] = []
    for (const share of exact.unmatched)
      if ((share.dish === undefined || dishes.has(share.dish)) && (await mayBe(share)))
        older.push(share)
    const added = pairUp(newer, await named(older), sameNeed).left
    const beside = pairUp(free(added), rest, sameNeed)
    for (const [held, share] of beside.pairs) {
      covered.push(share)
      took.push(held.at)
    }
    return done
  }
  /**
   * The shares not `covered`, and the part of `added` that goes with them:
   * a covered share is back already, and so is its part of the amount. The
   * part is reckoned in the snapshot's unit: 1000 g back of a kilo taken is
   * all of it.
   */
  const notHeld = (
    covered: readonly GroceryMealShare[],
    shares: Shares,
    added: { quantity?: number; unit?: Doc<'tasks'>['unit'] },
  ) => {
    const missing = shares.filter((share) => !covered.includes(share))
    let quantity = added.quantity
    if (quantity !== undefined && missing.length < shares.length) {
      let back: { quantity?: number; unit?: Doc<'tasks'>['unit'] } = { quantity: 0, unit: added.unit }
      for (const share of shares)
        if (!missing.includes(share)) back = addGroceryAmounts(back, share) ?? back
      quantity = roundGroceryQuantity(Math.max(0, quantity - (back.quantity ?? 0)))
    }
    return { missing, quantity }
  }
  /**
   * The shares this put-back puts on each list's items, by name (APP-2026):
   * another Undo of that name on that list counts them as there before it,
   * not added for their dinners again.
   */
  const placed = new Map<string, { listId: Id<'taskLists'>; key: string; shares: Shares }>()
  const place = (listId: Id<'taskLists'>, title: string, shares: Shares) => {
    const key = groceryKey(title)
    if (!key) return
    const slot = `${listId}|${key}`
    const at = placed.get(slot) ?? { listId, key, shares: [] }
    at.shares.push(...shares)
    placed.set(slot, at)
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
    },
    shares: Shares,
    /** Shares set aside on what was taken that stay set aside (APP-2024). */
    retired: Shares = [],
  ) => {
    const title = item.title.trim()
    const quantity = amount(item.quantity)
    if (!lists.has(item.listId) || !title || quantity === false || !Number.isFinite(item.order))
      return false
    const fields = {
      quantity,
      unit: item.unit,
      notes: item.notes,
      category: item.category,
      mealShares: shares.length > 0 ? shares : undefined,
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
      ...(retired.length > 0 ? { retiredShares: retired } : {}),
    })
    if (shares.length > 0) place(item.listId, title, shares)
    const made = { category: item.category, notes: item.notes, ...item.times }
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
    return true
  }
  /**
   * `shares`, and the amount `added` that went with them, added back to
   * `task`. A share it has again is back already, and so is its part of
   * the amount.
   */
  const addTo = async (
    task: Doc<'tasks'>,
    /** Which of `shares` are back already (`coveredOf`). */
    covered: readonly GroceryMealShare[],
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
    },
  ) => {
    // A share of a meal Undo put back while the item was off its list names
    // that meal now, as a share moved with it would.
    const now = async (list: readonly GroceryMealShare[]) =>
      Promise.all(list.map(async (share) => (await resolve(share)) ?? share))
    const own = (await now(task.mealShares ?? [])) as Shares
    const { missing, quantity } = notHeld(covered, shares, added)
    if (missing.length === 0) return false
    // No amount taken (an item without one) adds none back. One that no
    // longer adds up (the person changed its unit since) leaves the item as
    // they made it: no share without its amount.
    const restores = quantity !== undefined && quantity > 0
    const sum = restores ? addGroceryAmounts(task, { quantity, unit: added.unit }) : null
    if (restores && !sum) return false
    const mealShares = [...own, ...missing] as Shares
    const aside = [
      ...(task.retiredShares ?? []),
      ...retired.filter(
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
      taken?.cleared === true
    const times = taken?.times
    const newerAisle = !!made && !!times && times.aisleAt >= (made.aisleAt ?? 0)
    const newerNote = !!made && !!times && times.noteAt >= (made.noteAt ?? 0)
    const lastAisle = newerAisle && task.category === made?.category
    const lastNote = newerNote && !!made && keepsMadeNote(task, made)
    // The row's last note: the person's, cleared, or the meals'.
    const lastOwn =
      lastNote && (taken?.notes ?? '') !== (mealSharesNote(taken?.mealShares) ?? '')
    const notes = lastNote
      ? lastOwn
        ? taken?.notes
        : mealSharesNote(mealShares)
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
    place(task.listId, task.title, missing)
    await ctx.db.patch(task._id, {
      ...(lastAisle ? { category } : {}),
      ...(sum ? { quantity: sum.quantity, unit: sum.unit } : {}),
      mealShares,
      notes,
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
  const setAside = async (live: Shares, given: readonly GroceryMealShare[] | undefined) => {
    const revived: Shares = []
    const retired: Shares = []
    if (live.length === 0) return { revived, retired }
    for (const share of await checkedShares(given)) {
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
    let recorded: Doc<'groceryUndos'>['beside']
    if (item.undoId !== undefined) {
      const undo = await ctx.db.get(item.undoId)
      if (!undo || undo.groupId !== group._id) continue
      times = setTimes(undo)
      since = undo._creationTime
      passOver = undo.passOver ?? []
      recorded = undo.beside
      await ctx.db.delete(undo._id)
    }
    if (item.kind === 'removed') {
      const live = await checkedShares(item.mealShares)
      const { revived, retired } = await setAside(live, item.retiredShares)
      const shares = [...live, ...revived]
      const { task: target, held, passed, line } = item.taskId
        ? await currentItem(ctx, group, lists, item.taskId, item.listId, since, undefined, passOver)
        : { task: null, held: [], passed: [], line: [] }
      if (target) {
        const quantity = amount(item.quantity)
        if (!sameItem(target, item.title) || quantity === false) continue
        const added = { quantity, unit: item.unit }
        const latest = { times, category: item.category, notes: item.notes, mealShares: item.mealShares }
        const known = await coveredOf(item.listId, item.title, line, held, recorded, shares)
        known.use()
        if (
          await addTo(
            target,
            known.covered,
            shares,
            added,
            item.mealMade,
            personalNote(item),
            retired,
            latest,
          )
        )
          back++
        continue
      }
      // A share another item of its name holds stays there, its part of the
      // amount too: the rest comes back on its own (APP-2026).
      const quantity = amount(item.quantity)
      if (quantity === false) continue
      const beside = await coveredOf(item.listId, item.title, line, [], recorded, shares)
      const { missing, quantity: rest } = notHeld(beside.covered, shares, {
        quantity,
        unit: item.unit,
      })
      beside.use()
      if (shares.length > 0 && missing.length === 0) continue
      // A note the meals wrote names a share that is wanted again too, and
      // none that stayed on the other item.
      // A note the person cleared stays cleared.
      const notes =
        !personalNote(item) &&
        (revived.length > 0 || (missing.length < shares.length && !!item.notes))
          ? mealSharesNote(missing)
          : item.notes
      // What is left of the amount may be none: a share without one still
      // comes back, on an item without one.
      const none = rest === 0 && quantity !== 0
      const amountLeft = none ? { quantity: undefined, unit: undefined } : { quantity: rest }
      if (await create(passed, { ...item, ...amountLeft, notes, times }, missing, retired)) back++
      continue
    }
    const before = amount(item.before.quantity)
    const after = amount(item.after.quantity)
    if (before === false || after === false) continue
    const shares = await checkedShares(takenShares(item.before, item.after))
    if (shares.length === 0) continue
    const quantity =
      before === undefined && after === undefined
        ? undefined
        : roundGroceryQuantity((before ?? 1) - (after ?? 1))
    if (quantity !== undefined && !(quantity >= 0)) continue
    // A snapshot from before lists were recorded cannot tell the item's
    // list from another's: it puts nothing back.
    if (item.listId === undefined || item.order === undefined) continue
    const { task: target, held, passed, line } = await currentItem(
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
      const known = await coveredOf(item.listId, item.after.title, line, held, recorded, shares)
      known.use()
      if (
        await addTo(
          target,
          known.covered,
          shares,
          added,
          item.before.mealMade,
          // The row it was taken from kept its note: one the person changed
          // since is theirs, cleared too.
          target._id === item.taskId ? undefined : personalNote(item.before),
          [],
          {
            times,
            category: item.category,
            notes: item.before.notes,
            mealShares: item.before.mealShares,
            cleared: target._id === item.taskId && !target.notes && !!personalNote(item.after),
          },
        )
      )
        back++
      continue
    }
    // Another dinner's prompt took the rest, and its Undo has not put the
    // item back yet: what this one took comes back on its own, and that
    // Undo adds to it. Less a share another item of its name holds.
    const beside = await coveredOf(item.listId, item.after.title, line, [], recorded, shares)
    const { missing, quantity: rest } = notHeld(beside.covered, shares, {
      quantity,
      unit: item.before.unit,
    })
    beside.use()
    if (missing.length === 0) continue
    const none = rest === 0 && quantity !== 0
    const created = await create(
      passed,
      {
        listId: item.listId,
        title: item.after.title,
        order: item.order,
        category: item.category,
        quantity: none ? undefined : rest,
        unit: none ? undefined : item.before.unit,
        // A note the person cleared stays cleared.
        notes: personalNote(item.before) ?? (item.before.notes ? mealSharesNote(missing) : undefined),
        times,
        // Only what the meals took: theirs, whatever the item it came off was.
        mealMade: true,
      },
      missing,
    )
    if (created) back++
  }
  // Shares this put-back put on items of a name are there before any other
  // Undo of that name on that list: none of them added for a dinner again.
  for (const listId of new Set([...placed.values()].map((at) => at.listId)))
    for (const undo of await ctx.db
      .query('groceryUndos')
      .withIndex('by_list', (q) => q.eq('listId', listId))
      .collect()) {
      const at = undo.beside && placed.get(`${listId}|${undo.beside.key}`)
      if (!undo.beside || !at || undo.groupId !== group._id) continue
      await ctx.db.patch(undo._id, {
        beside: { key: undo.beside.key, shares: [...undo.beside.shares, ...at.shares] },
      })
    }
  return back
}
