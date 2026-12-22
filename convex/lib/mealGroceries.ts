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
  mealDish,
  mealRemovalChange,
  withoutMeal,
} from '@gather/core/groceries'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { isGroceryList } from './groceryCategories'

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

