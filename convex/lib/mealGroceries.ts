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
import { deleteSubtasks } from './subtasks'
import { cancelSend } from './taskReminders'
import { purgeCompletionsOfTask } from './taskRepeat'

/** What taking a meal off the plan took off one grocery item, for Undo. */
export const takenGroceryValidator = v.object({
  taskId: v.id('tasks'),
  listId: v.id('taskLists'),
  title: v.string(),
  category: v.optional(groceryAisleValidator),
  /** What came off the item's amount: Undo adds it back. */
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
  label: v.optional(v.string()),
  /** The meal's share, when it differs from what came off. */
  share: v.optional(
    v.object({
      quantity: v.optional(v.number()),
      unit: v.optional(groceryUnitValidator),
    }),
  ),
  /** The person's own note on an item that went. */
  notes: v.optional(v.string()),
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
 * and answers what it took, for `putMealGroceriesBack`. A repeating item
 * stays open after it is bought, so it is left alone; past
 * `TAKEN_GROCERIES_MAX` items the rest stay too, so Undo can put back
 * everything that came off.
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
      if (taken.length >= TAKEN_GROCERIES_MAX) return taken
      if (task.repeat) continue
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
      const off: { quantity?: number; unit?: MealShare['unit'] } =
        removal.kind === 'delete'
          ? amountOf(task)
          : amountTaken(task, removal.amount)
      const sameShare =
        (share.quantity ?? null) === (off.quantity ?? null) &&
        (share.unit ?? null) === (off.unit ?? null)
      const ownNote =
        task.notes && task.notes !== mealSharesNote(task.mealShares)
          ? task.notes
          : undefined
      taken.push({
        taskId: task._id,
        listId: list._id,
        title: task.title,
        ...(task.category ? { category: task.category } : {}),
        ...off,
        ...(share.label ? { label: share.label } : {}),
        ...(sameShare ? {} : { share: amountOf(share) }),
        ...(removal.kind === 'delete' && ownNote ? { notes: ownNote } : {}),
      })
      if (removal.kind === 'delete') {
        // As `tasks.remove` does, should the item have gained steps or a reminder.
        await deleteSubtasks(ctx, task._id)
        await cancelSend(ctx, task)
        await purgeCompletionsOfTask(ctx, task._id)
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
  return taken
}

function amountOf(amount: { quantity?: number; unit?: MealShare['unit'] }) {
  return {
    ...(amount.quantity !== undefined ? { quantity: amount.quantity } : {}),
    ...(amount.unit !== undefined ? { unit: amount.unit } : {}),
  }
}

/** How much a kept item lost, in its unit; nothing when it lost no amount. */
function amountTaken(
  task: Doc<'tasks'>,
  after: { quantity?: number; unit?: MealShare['unit'] },
) {
  const before = task.quantity ?? 1
  const left = after.quantity ?? 1
  const lost = roundGroceryQuantity(before - left)
  if (!(lost > 0) || after.unit !== task.unit) return {}
  return { quantity: lost, ...(task.unit !== undefined ? { unit: task.unit } : {}) }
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
    const off = checkedAmount(grocery)
    const share: MealShare = {
      mealId,
      ...(grocery.label ? { label: grocery.label.slice(0, 120) } : {}),
      ...(grocery.share ? checkedAmount(grocery.share) : off),
    }
    const measured = off.quantity !== undefined || off.unit !== undefined
    const task = await ctx.db.get(grocery.taskId)
    if (task && task.listId === grocery.listId) {
      if (task.done) continue
      const mealShares = [
        ...(task.mealShares ?? []).filter((each) => each.mealId !== mealId),
        share,
      ]
      const amount = measured ? addGroceryAmounts(task, off) : null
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
      ...off,
      mealShares: [share],
      ...(grocery.notes || share.label
        ? { notes: (grocery.notes ?? share.label ?? '').slice(0, NOTES_MAX) }
        : {}),
    })
  }
}

/** A note on a put-back item, at most what Undo carries. */
const NOTES_MAX = 2000

/** An amount from Undo's receipt, as an item may hold it. */
function checkedAmount(amount: { quantity?: number; unit?: MealShare['unit'] }) {
  return {
    ...(amount.quantity !== undefined && isGroceryQuantity(amount.quantity)
      ? { quantity: roundGroceryQuantity(amount.quantity) }
      : {}),
    ...(amount.unit !== undefined ? { unit: amount.unit } : {}),
  }
}
