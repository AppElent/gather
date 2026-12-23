/**
 * A planned meal's groceries on the Group's lists (APP-2021). `groceryLines.add`
 * records on each item how much each meal asked for, and for which dish
 * (`tasks.mealShares`); taking the meal off the plan, or swapping its dish,
 * asks the person which of those groceries go too. Only what they confirm
 * comes off.
 */

import {
  type GroceryMealRemoval,
  type GroceryMealShare,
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
export function departedShares(ctx: QueryCtx, group: Doc<'groups'>) {
  const dishes = new Map<string, Promise<string | null>>()
  const dishOf = (mealId: Id<'plannedDinners'>) => {
    let found = dishes.get(mealId)
    if (!found) {
      found = ctx.db
        .get(mealId)
        .then((meal) => (meal && meal.groupId === group._id ? mealDish(meal) : null))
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
  const moved = (shares: NonNullable<Doc<'tasks'>['mealShares']>) =>
    shares.map((share) =>
      share.mealId !== from
        ? share
        : {
            ...share,
            mealId: to,
            ...(dish && share.dish === dish.from ? { dish: dish.to } : {}),
          },
    )
  for (const task of await groceries(ctx, group, 'all')) {
    const names = (shares: Doc<'tasks'>['mealShares']) => shares?.some((share) => share.mealId === from)
    if (!names(task.mealShares) && !names(task.retiredShares)) continue
    await ctx.db.patch(task._id, {
      ...(task.mealShares ? { mealShares: moved(task.mealShares) } : {}),
      // Set aside ones too (APP-2024): the new row's Undo revives them.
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
  const departedOn = departedShares(ctx, group)
  for (const task of await groceries(ctx, group, 'open')) {
    if (task.repeat || task.quantity !== undefined || task.unit !== undefined) continue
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
    await ctx.db.patch(task._id, {
      mealShares: shares,
      // With the dish it was for, so only that dish revives it.
      retiredShares: [...(task.retiredShares ?? []), { ...share, dish: share.dish ?? dish }],
      ...(hasOwnNote(task) ? {} : { notes: mealSharesNote(shares) }),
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

/** Whether a snapshot may name meal `mealId`: one of the Group's, or one that is gone. */
function mealNamer(ctx: QueryCtx, group: Doc<'groups'>) {
  const allowed = new Map<string, boolean>()
  return async (mealId: Id<'plannedDinners'>) => {
    let known = allowed.get(mealId)
    if (known === undefined) {
      const meal = await ctx.db.get(mealId)
      known = !meal || meal.groupId === group._id
      allowed.set(mealId, known)
    }
    return known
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
    taskId: v.id('tasks'),
    /** As `takeOff` left it: put back only while nobody changed it since. */
    after: v.object({ title: v.string(), ...itemFields }),
    before: itemObject,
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

/**
 * Puts back what `takeOff` took (APP-2023): an item it deleted comes back on
 * its list, and one it made smaller gets its amount, note and meals back
 * while it is exactly as `takeOff` left it. A snapshot comes from the
 * client, so it is held to the rules any write is: only the Group's grocery
 * lists, amounts that are amounts, and no share of another Group's meal. A
 * share of a meal that is gone stays: its own Undo may bring the meal back
 * and move the share to it. Answers how many came back.
 */
export async function putBackGroceries(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  userId: Id<'users'>,
  taken: readonly Taken[],
): Promise<number> {
  if (taken.length > MEAL_GROCERIES_MAX) throw new ConvexError('Too many groceries at once')
  const lists = new Set<string>((await groceryLists(ctx, group)).map((list) => list._id))
  const mayName = mealNamer(ctx, group)
  /** Shares as any write stores them, without another Group's meals. */
  const allowedShares = async (given: ItemFields['mealShares']) => {
    const shares: NonNullable<ItemFields['mealShares']> = []
    for (const share of given ?? []) {
      const part = storedAmount(share.quantity)
      if (part === false || !(await mayName(share.mealId))) continue
      shares.push(part === undefined ? share : { ...share, quantity: part })
    }
    return shares
  }
  const checked = async (fields: ItemFields) => {
    const quantity = storedAmount(fields.quantity)
    if (quantity === false) return null
    const shares = await allowedShares(fields.mealShares)
    return {
      quantity,
      unit: fields.unit,
      notes: fields.notes,
      mealShares: shares.length > 0 ? shares : undefined,
      // Made for meals only while one is on it.
      mealMade: shares.length > 0 ? fields.mealMade : undefined,
    }
  }
  let back = 0
  for (const item of taken) {
    if (item.kind === 'removed') {
      const title = item.title.trim()
      const fields = await checked(item)
      if (!lists.has(item.listId) || !title || !fields || !Number.isFinite(item.order)) continue
      // Set aside while the item was gone, a share whose meal holds its
      // dish again by now (its Undo ran first) is wanted again (APP-2024).
      const retired: NonNullable<ItemFields['mealShares']> = []
      const revived: NonNullable<ItemFields['mealShares']> = []
      for (const share of fields.mealShares ? await allowedShares(item.retiredShares) : []) {
        const meal = await ctx.db.get(share.mealId)
        const live = (fields.mealShares ?? []).some(
          (each) => each.mealId === share.mealId && each.dish === share.dish,
        )
        if (live) continue
        if (meal && meal.groupId === group._id && mealDish(meal) === share.dish) revived.push(share)
        else retired.push(share)
      }
      if (revived.length > 0) {
        const generated = fields.notes === undefined || fields.notes === mealSharesNote(fields.mealShares)
        fields.mealShares = [...(fields.mealShares ?? []), ...revived]
        if (generated) fields.notes = mealSharesNote(fields.mealShares)
      }
      await ctx.db.insert('tasks', {
        listId: item.listId,
        title,
        order: item.order,
        done: false,
        createdBy: userId,
        ...(item.category !== undefined ? { category: item.category } : {}),
        ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
        ...(retired.length > 0 ? { retiredShares: retired } : {}),
      })
      back++
      continue
    }
    const task = await ctx.db.get(item.taskId)
    if (
      !task ||
      task.done ||
      !lists.has(task.listId) ||
      canonical({ title: task.title, ...itemState(task) }) !== canonical(item.after)
    )
      continue
    const fields = await checked(item.before)
    if (!fields) continue
    await ctx.db.patch(task._id, fields)
    back++
  }
  return back
}
