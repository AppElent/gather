/**
 * Who did what on a chores list (APP-2204): the occurrences of its repeating
 * chores each Member completed in the last four weeks, from the
 * `taskCompletions` rows completing writes. The count goes to whoever
 * completed it, not whose turn it was, so a Member who covered for another
 * is counted. A one-off chore records no completer and is not counted.
 */
import {
  isChoresList,
  SHARE_PERIOD_DAYS,
  tallyShares,
} from '@gather/core/chores'
import { addDays } from '@gather/core/civil-date'
import { v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { query } from './_generated/server'
import { findInGroup } from './lib/groupAccess'
import { completionDay } from './lib/taskRepeat'

/**
 * More completions than a household makes in a period; past it the counts
 * stop growing rather than the query failing.
 */
const COMPLETIONS_READ = 4000

export const shares = query({
  args: {
    groupSlug: v.string(),
    listId: v.id('taskLists'),
    // The caller's calendar day, as completing takes it; absent, the Group's.
    today: v.optional(v.string()),
  },
  returns: v.union(
    v.null(),
    v.object({
      since: v.string(),
      until: v.string(),
      total: v.number(),
      shares: v.array(
        v.object({
          userId: v.id('users'),
          // By name, never by id; somebody whose account is gone reads as null.
          name: v.union(v.string(), v.null()),
          count: v.number(),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    // A list that has gone, or is in another Group, has nothing to count:
    // null for both (ADR-0009), as `tasks.completions` answers empty.
    const found = await findInGroup(ctx, args.groupSlug, args.listId)
    if (!found || !isChoresList(found.doc)) return null
    const { group } = found
    const until = completionDay(args.today, group.timeZone)
    const since = addDays(until, -(SHARE_PERIOD_DAYS - 1))
    // The Group's completions in the period, by day: the cost follows what
    // was done, not how many tasks or how much history the list has.
    const rows = await ctx.db
      .query('taskCompletions')
      .withIndex('by_group_and_completed_on', (q) =>
        q
          .eq('groupId', group._id)
          .gte('completedOn', since)
          .lte('completedOn', until),
      )
      .take(COMPLETIONS_READ)
    // Counted on the list the chore is on now, as its history goes with it.
    const onList = new Map<Id<'tasks'>, boolean>()
    const completedBy: Id<'users'>[] = []
    for (const row of rows) {
      let counts = onList.get(row.taskId)
      if (counts === undefined) {
        const task = await ctx.db.get(row.taskId)
        counts = task?.listId === args.listId && !task.parentTaskId
        onList.set(row.taskId, counts)
      }
      if (counts) completedBy.push(row.completedBy)
    }
    const result = []
    for (const share of tallyShares(completedBy)) {
      const user = await ctx.db.get(share.userId)
      result.push({ ...share, name: user?.name ?? null })
    }
    // Equal counts read by name, so the order does not depend on who
    // happened to be newest.
    result.sort(
      (a, b) => b.count - a.count || (a.name ?? '').localeCompare(b.name ?? ''),
    )
    return { since, until, total: completedBy.length, shares: result }
  },
})
