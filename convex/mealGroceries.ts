/**
 * "Also remove 3 groceries?" (APP-2021): after a planned meal is taken off
 * the plan or swapped for another dish, the app asks which of the groceries
 * that dish put on the list go too. `offer` names them and what would change;
 * `takeOff` changes only the items the person kept ticked.
 */

import { mealSharesNote } from '@gather/core/groceries'
import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { groceryUnitValidator } from './lib/groceryFields'
import { requireGroupBySlug } from './lib/groupAccess'
import { MEAL_GROCERIES_MAX, mealGroceries } from './lib/mealGroceries'
import { deleteSubtasks } from './lib/subtasks'
import { cancelSend } from './lib/taskReminders'
import { purgeCompletionsOfTask } from './lib/taskRepeat'

const amount = {
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
}

const offerValidator = v.object({
  taskId: v.id('tasks'),
  title: v.string(),
  ...amount,
  change: v.union(
    v.object({ kind: v.literal('remove') }),
    v.object({ kind: v.literal('less'), to: v.object(amount) }),
  ),
})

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
      title: task.title,
      ...(task.quantity !== undefined ? { quantity: task.quantity } : {}),
      ...(task.unit !== undefined ? { unit: task.unit } : {}),
      change:
        change.kind === 'remove'
          ? { kind: 'remove' as const }
          : {
              kind: 'less' as const,
              to: {
                ...(change.to.quantity !== undefined ? { quantity: change.to.quantity } : {}),
                ...(change.to.unit !== undefined ? { unit: change.to.unit } : {}),
              },
            },
    }))
  },
})

/**
 * Takes meal `mealId`'s groceries off the items in `taskIds`, as they are
 * now: an item checked, edited or moved off the Group's grocery lists since
 * the offer is left as it is. Answers how many went and how many shrank.
 * Only for the app's prompt, so connected apps are refused (ADR-0046).
 */
export const takeOff = mutation({
  args: { ...mealArgs, taskIds: v.array(v.id('tasks')) },
  returns: v.object({ removed: v.number(), reduced: v.number() }),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    if (args.taskIds.length > MEAL_GROCERIES_MAX)
      throw new ConvexError('Too many groceries at once')
    const wanted = new Set(args.taskIds)
    let removed = 0
    let reduced = 0
    for (const { task, removal } of await mealGroceries(
      ctx,
      group,
      args.mealId,
      args.dish,
    )) {
      if (!wanted.has(task._id)) continue
      if (removal.kind === 'delete') {
        // As `tasks.remove` does, should the item have gained steps or a reminder.
        await deleteSubtasks(ctx, task._id)
        await cancelSend(ctx, task)
        await purgeCompletionsOfTask(ctx, task._id)
        await ctx.db.delete(task._id)
        removed++
        continue
      }
      const meals = removal.meals as NonNullable<typeof task.mealShares>
      // A note the meals wrote follows them; one the person wrote stays.
      const ownNote = task.notes && task.notes !== mealSharesNote(task.mealShares)
      await ctx.db.patch(task._id, {
        quantity: removal.amount.quantity,
        unit: removal.amount.unit,
        mealShares: meals.length > 0 ? meals : undefined,
        // No meal left on it: whatever is left is the person's.
        ...(meals.length === 0 ? { mealMade: undefined } : {}),
        ...(ownNote ? {} : { notes: mealSharesNote(meals) }),
      })
      reduced++
    }
    return { removed, reduced }
  },
})
