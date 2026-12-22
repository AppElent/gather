/**
 * A planned meal's groceries follow the meal (APP-1990). `groceryLines.add`
 * records on each item how much each meal of the week menu asked for
 * (`tasks.mealShares`); taking a meal off the plan, or swapping it for
 * another, takes that share off every open item on the Group's grocery
 * lists, and the item itself when nothing else wanted it. Checked items are
 * bought and stay as they are. Undo puts the shares back.
 */

import {
  addGroceryAmounts,
  isGroceryQuantity,
  mealSharesNote,
  roundGroceryQuantity,
  withoutMeal,
} from '@gather/core/groceries'
import { type Infer, v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { isGroceryList } from './groceryCategories'
import {
  groceryAisleValidator,
  groceryMealShareValidator,
  groceryUnitValidator,
} from './groceryFields'

/** What taking a meal off the plan took off one grocery item, for Undo. */
export const takenGroceryValidator = v.object({
  taskId: v.id('tasks'),
  listId: v.id('taskLists'),
  title: v.string(),
  category: v.optional(groceryAisleValidator),
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
  label: v.optional(v.string()),
})
export type TakenGrocery = Infer<typeof takenGroceryValidator>

/** At most what one Undo puts back: a week's lines, with room. */
export const TAKEN_GROCERIES_MAX = 100

type MealShare = Infer<typeof groceryMealShareValidator>

/** The Group's grocery lists Gather writes to. */
async function groceryLists(ctx: MutationCtx, group: Doc<'groups'>) {
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  return lists.filter(
    (list) => list.provider === 'local' && isGroceryList(group, list),
  )
}

/** A note the meals wrote follows them; one the person wrote stays. */
function notesAfter(task: Doc<'tasks'>, mealShares: MealShare[]) {
  if (task.notes && task.notes !== mealSharesNote(task.mealShares))
    return task.notes
  return mealSharesNote(mealShares)
}

/**
 * Takes `mealId`'s share off every open item on the Group's grocery lists,
 * and answers what it took, for `putMealGroceriesBack`.
 */
export async function takeMealGroceries(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  mealId: Id<'plannedDinners'>,
): Promise<TakenGrocery[]> {
  const taken: TakenGrocery[] = []
  for (const list of await groceryLists(ctx, group)) {
    const open = await ctx.db
      .query('tasks')
      .withIndex('by_list_and_done', (q) =>
        q.eq('listId', list._id).eq('done', false),
      )
      .collect()
    for (const task of open) {
      if (!task.mealShares?.some((share) => share.mealId === mealId)) continue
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
      )
      if (!removal) continue
      const share = removal.share
      taken.push({
        taskId: task._id,
        listId: list._id,
        title: task.title,
        ...(task.category ? { category: task.category } : {}),
        ...(share.quantity !== undefined ? { quantity: share.quantity } : {}),
        ...(share.unit !== undefined ? { unit: share.unit } : {}),
        ...(share.label ? { label: share.label } : {}),
      })
      if (removal.kind === 'delete') {
        await ctx.db.delete(task._id)
        continue
      }
      const mealShares = removal.meals as MealShare[]
      await ctx.db.patch(task._id, {
        quantity: removal.amount.quantity,
        unit: removal.amount.unit,
        mealShares: mealShares.length > 0 ? mealShares : undefined,
        notes: notesAfter(task, mealShares),
      })
    }
  }
  return taken.slice(0, TAKEN_GROCERIES_MAX)
}

/**
 * Undo for `takeMealGroceries`, for the meal as it is back on the plan
 * (`mealId`, a new row): each share goes back on its item while that item is
 * still open, or comes back as a new item when it went. A list that is no
 * longer one of the Group's grocery lists is skipped, and so is an item that
 * was checked meanwhile: it was bought.
 */
export async function putMealGroceriesBack(
  ctx: MutationCtx,
  group: Doc<'groups'>,
  userId: Id<'users'>,
  mealId: Id<'plannedDinners'>,
  taken: readonly TakenGrocery[],
): Promise<void> {
  const lists = new Map(
    (await groceryLists(ctx, group)).map((list) => [list._id, list]),
  )
  for (const grocery of taken.slice(0, TAKEN_GROCERIES_MAX)) {
    if (!lists.has(grocery.listId)) continue
    const title = grocery.title.trim().slice(0, 500)
    if (!title) continue
    const share: MealShare = {
      mealId,
      ...(grocery.label ? { label: grocery.label.slice(0, 120) } : {}),
      ...(grocery.quantity !== undefined && isGroceryQuantity(grocery.quantity)
        ? { quantity: roundGroceryQuantity(grocery.quantity) }
        : {}),
      ...(grocery.unit !== undefined ? { unit: grocery.unit } : {}),
    }
    const measured = share.quantity !== undefined || share.unit !== undefined
    const task = await ctx.db.get(grocery.taskId)
    if (task && task.listId === grocery.listId) {
      if (task.done) continue
      const mealShares = [
        ...(task.mealShares ?? []).filter((each) => each.mealId !== mealId),
        share,
      ]
      const amount = measured ? addGroceryAmounts(task, share) : null
      await ctx.db.patch(task._id, {
        ...(amount ? { quantity: amount.quantity, unit: amount.unit } : {}),
        mealShares,
        notes: notesAfter(task, mealShares),
      })
      continue
    }
    const last = await ctx.db
      .query('tasks')
      .withIndex('by_list_and_order', (q) => q.eq('listId', grocery.listId))
      .order('desc')
      .first()
    await ctx.db.insert('tasks', {
      listId: grocery.listId,
      title,
      done: false,
      createdBy: userId,
      order: last ? last.order + 1 : 0,
      ...(grocery.category ? { category: grocery.category } : {}),
      ...(share.quantity !== undefined ? { quantity: share.quantity } : {}),
      ...(share.unit !== undefined ? { unit: share.unit } : {}),
      mealShares: [share],
      ...(share.label ? { notes: share.label } : {}),
    })
  }
}
