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
  mealDish,
  mealRemovalChange,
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
  const removal = withoutMeal(
    {
      id: task._id,
      title: task.title,
      done: task.done,
      quantity: task.quantity,
      unit: task.unit,
      meals: task.mealShares,
    },
    mealId,
    dish,
    task.mealMade === true,
    departed,
  )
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
  for (const task of await groceries(ctx, group, 'all')) {
    if (!task.mealShares?.some((share) => share.mealId === from)) continue
    await ctx.db.patch(task._id, {
      mealShares: task.mealShares.map((share) =>
        share.mealId !== from
          ? share
          : {
              ...share,
              mealId: to,
              ...(dish && share.dish === dish.from ? { dish: dish.to } : {}),
            },
      ),
    })
  }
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
  const allowed = new Map<string, boolean>()
  /** Not another Group's meal: one of ours, or one that is gone. */
  const mayName = async (mealId: Id<'plannedDinners'>) => {
    let known = allowed.get(mealId)
    if (known === undefined) {
      const meal = await ctx.db.get(mealId)
      known = !meal || meal.groupId === group._id
      allowed.set(mealId, known)
    }
    return known
  }
  type Share = NonNullable<ItemFields['mealShares']>[number]
  const restored = new Map<string, Id<'plannedDinners'>>()
  /**
   * A share's dinner as it is now: one that is gone may have come back by an
   * Undo, under a new id (`restoredFrom`), before these groceries did.
   */
  const now = async (share: Share): Promise<Share> => {
    let id = restored.get(share.mealId)
    if (id === undefined) {
      id = (await ctx.db.get(share.mealId))
        ? share.mealId
        : ((
            await ctx.db
              .query('plannedDinners')
              .withIndex('by_group_restored_from', (q) =>
                q.eq('groupId', group._id).eq('restoredFrom', share.mealId),
              )
              .first()
          )?._id ?? share.mealId)
      restored.set(share.mealId, id)
    }
    return id === share.mealId ? share : { ...share, mealId: id }
  }
  /** An item's state with its shares naming their dinners as they are now. */
  const current = async ({ mealShares, ...rest }: ItemFields & { title: string }) => ({
    ...rest,
    ...(mealShares ? { mealShares: await Promise.all(mealShares.map(now)) } : {}),
  })
  /** An amount as any write stores it, or false when it is not one. */
  const amount = (quantity: number | undefined) => {
    if (quantity === undefined) return undefined
    const rounded = roundGroceryQuantity(quantity)
    return isGroceryQuantity(rounded) ? rounded : false
  }
  const checked = async (fields: ItemFields) => {
    const quantity = amount(fields.quantity)
    if (quantity === false) return null
    const shares: NonNullable<ItemFields['mealShares']> = []
    for (const share of fields.mealShares ?? []) {
      const part = amount(share.quantity)
      if (part === false || !(await mayName(share.mealId))) continue
      const named = await now(share)
      shares.push(part === undefined ? named : { ...named, quantity: part })
    }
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
      await ctx.db.insert('tasks', {
        listId: item.listId,
        title,
        order: item.order,
        done: false,
        createdBy: userId,
        ...(item.category !== undefined ? { category: item.category } : {}),
        ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
      })
      back++
      continue
    }
    // Exactly as takeOff left it, or nothing comes back. Its row may be
    // gone and back by another Undo (it took the rest off): then the open
    // item in that state is the one.
    const after = canonical(await current(item.after))
    const matches = async (task: Doc<'tasks'>) =>
      !task.done &&
      lists.has(task.listId) &&
      canonical(await current({ title: task.title, ...itemState(task) })) === after
    let task = await ctx.db.get(item.taskId)
    if (!task)
      for (const each of await groceries(ctx, group, 'open'))
        if (each.title === item.after.title && (await matches(each))) {
          task = each
          break
        }
    if (!task || !(await matches(task))) continue
    const fields = await checked(item.before)
    if (!fields) continue
    await ctx.db.patch(task._id, fields)
    back++
  }
  return back
}
