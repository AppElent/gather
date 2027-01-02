/**
 * "Also remove 3 groceries?" (APP-2021): after a planned meal is taken off
 * the plan or swapped for another dish, the app asks which of the groceries
 * that dish put on the list go too. `offer` names them and what would change;
 * `takeOff` changes only the items the person kept ticked, and `putBack` is
 * its Undo (APP-2023).
 */

import { mealDish, mealSharesNote } from '@gather/core/groceries'
import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { groceryUnitValidator } from './lib/groceryFields'
import { requireGroupBySlug } from './lib/groupAccess'
import {
  followMadeNote,
  hasOwnNote,
  itemState,
  MEAL_GROCERIES_MAX,
  mealGroceries,
  newGroceryUndo,
  pruneGroceryUndos,
  putBackGroceries,
  type removalOf,
  type Taken,
  takenValidator,
  taskDetails,
} from './lib/mealGroceries'
import { deleteSubtasks } from './lib/subtasks'
import { cancelSend } from './lib/taskReminders'
import { purgeCompletionsOfTask } from './lib/taskRepeat'

const amount = {
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
}

const changeValidator = v.union(
  v.object({ kind: v.literal('remove') }),
  v.object({ kind: v.literal('less'), to: v.object(amount) }),
)

const offerValidator = v.object({
  taskId: v.id('tasks'),
  listId: v.id('taskLists'),
  title: v.string(),
  ...amount,
  change: changeValidator,
})

/** What the person confirmed for one item: where it was, how much, and what they saw change. */
const confirmedValidator = v.object({
  taskId: v.id('tasks'),
  listId: v.id('taskLists'),
  from: v.object(amount),
  change: changeValidator,
})

type Change = NonNullable<ReturnType<typeof removalOf>>['change']

/** A change as the offer sends it: only the fields it has. */
function shownChange(change: Change) {
  return change.kind === 'remove'
    ? { kind: 'remove' as const }
    : {
        kind: 'less' as const,
        to: {
          ...(change.to.quantity !== undefined ? { quantity: change.to.quantity } : {}),
          ...(change.to.unit !== undefined ? { unit: change.to.unit } : {}),
        },
      }
}

function sameChange(a: ReturnType<typeof shownChange>, b: ReturnType<typeof shownChange>) {
  if (a.kind !== b.kind) return false
  if (a.kind === 'remove' || b.kind === 'remove') return true
  return a.to.quantity === b.to.quantity && a.to.unit === b.to.unit
}

const mealArgs = {
  groupSlug: v.string(),
  /** The planned meal; it may be gone already. */
  mealId: v.id('plannedDinners'),
  /** The dish it held (`mealDish`): a swapped meal's old dish. */
  dish: v.string(),
}

/**
 * The open grocery items meal `mealId` put on the list while it held `dish`,
 * with what taking it off would do to each: go, or drop to a smaller amount.
 * Items nothing would visibly change on are left out.
 */
export const offer = query({
  args: mealArgs,
  returns: v.array(offerValidator),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const found = await mealGroceries(ctx, group, args.mealId, args.dish)
    return found.map(({ task, change }) => ({
      taskId: task._id,
      listId: task.listId,
      title: task.title,
      ...(task.quantity !== undefined ? { quantity: task.quantity } : {}),
      ...(task.unit !== undefined ? { unit: task.unit } : {}),
      change: shownChange(change),
    }))
  },
})

/**
 * Takes meal `mealId`'s groceries off the items the person confirmed, only
 * where that still does what they saw: an item checked, moved to another
 * list, or whose change differs now (another meal's share went meanwhile, so
 * "4 → 2" would now delete it) is left as it is and counted as `skipped`.
 * Answers how many went, shrank and were skipped. Only for the app's prompt,
 * so connected apps are refused (ADR-0046).
 */
export const takeOff = mutation({
  args: { ...mealArgs, items: v.array(confirmedValidator) },
  returns: v.object({
    removed: v.number(),
    reduced: v.number(),
    skipped: v.number(),
    /** What changed, as it was: `putBack` puts it back (APP-2023). */
    taken: v.array(takenValidator),
  }),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    if (args.items.length > MEAL_GROCERIES_MAX)
      throw new ConvexError('Too many groceries at once')
    const skipAll = { removed: 0, reduced: 0, skipped: args.items.length, taken: [] }
    const taken: Taken[] = []
    // The meal holds the offered dish again (an Undo meanwhile): its
    // groceries are wanted after all.
    const meal = await ctx.db.get(args.mealId)
    if (meal && meal.groupId === group._id && mealDish(meal) === args.dish) return skipAll
    const confirmed = new Map(args.items.map((item) => [item.taskId as string, item]))
    let removed = 0
    let reduced = 0
    for (const { task, removal, change } of await mealGroceries(
      ctx,
      group,
      args.mealId,
      args.dish,
    )) {
      const seen = confirmed.get(task._id)
      if (!seen) continue
      // Only what the person saw: the same list, the same amount, the same change.
      if (
        seen.listId !== task.listId ||
        seen.from.quantity !== task.quantity ||
        seen.from.unit !== task.unit ||
        !sameChange(seen.change, shownChange(change))
      )
        continue
      if (removal.kind === 'delete') {
        // As `tasks.remove` does, should the item have gained steps or a reminder.
        await deleteSubtasks(ctx, task._id)
        await cancelSend(ctx, task)
        await purgeCompletionsOfTask(ctx, task._id)
        await ctx.db.delete(task._id)
        taken.push({
          kind: 'removed',
          undoId: await newGroceryUndo(ctx, group, task, { keepReminder: true }),
          taskId: task._id,
          listId: task.listId,
          title: task.title,
          order: task.order,
          ...(task.category !== undefined ? { category: task.category } : {}),
          ...itemState(task),
          ...(task.retiredShares !== undefined ? { retiredShares: task.retiredShares } : {}),
          // Its Undo brings them back, with the reminder its Undo row keeps (APP-2131).
          ...taskDetails(task),
        })
        removed++
        continue
      }
      const meals = removal.meals as NonNullable<typeof task.mealShares>
      // A note the meals wrote follows them; one the person wrote stays.
      const ownNote = hasOwnNote(task)
      const patch = {
        quantity: removal.amount.quantity,
        unit: removal.amount.unit,
        mealShares: meals.length > 0 ? meals : undefined,
        // No meal left on it: whatever is left is the person's.
        ...(meals.length === 0 ? { mealMade: undefined } : {}),
        ...(ownNote ? {} : { notes: mealSharesNote(meals) }),
      }
      await ctx.db.patch(task._id, patch)
      const after = { ...task, ...patch }
      taken.push({
        kind: 'reduced',
        undoId: await newGroceryUndo(ctx, group, task),
        taskId: task._id,
        after: { title: task.title, ...itemState(after) },
        before: itemState(task),
        listId: task.listId,
        order: task.order,
        ...(task.category !== undefined ? { category: task.category } : {}),
      })
      // After its Undo read the note a put-back gave the item, as it was.
      if (!ownNote && patch.notes !== task.notes) await followMadeNote(ctx, group, task._id, patch.notes)
      reduced++
    }
    if (taken.length > 0) await pruneGroceryUndos(ctx, group)
    return { removed, reduced, skipped: args.items.length - removed - reduced, taken }
  },
})

/**
 * Undo for `takeOff` (APP-2023): the meals it took off an item, and the
 * amount that went with them, are added back, in any order with other Undos
 * (APP-2025); an item it took off comes back on its list. Lists that are no
 * longer the Group's grocery lists, and items checked or renamed since, are
 * left alone. Answers how many came back.
 * Only for the app's Undo, so connected apps are refused (ADR-0046).
 */
export const putBack = mutation({
  args: { groupSlug: v.string(), taken: v.array(takenValidator) },
  returns: v.number(),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    return await putBackGroceries(ctx, group, user._id, args.taken)
  },
})
