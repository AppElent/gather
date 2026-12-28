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
import { addDays, compareIsoDates } from '@gather/core/civil-date'
import { v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { query } from './_generated/server'
import { findInGroup } from './lib/groupAccess'
import { completionDay } from './lib/taskRepeat'

/** More chores than any household list holds; the rest are not read. */
const CHORES_READ = 500

/**
 * A completer's day may sit a day either side of the Group's (`completionDay`),
 * so the newest-first walk reads this far past the period before it stops.
 */
const DAY_SLACK = 2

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
    const stopBefore = addDays(since, -DAY_SLACK)
    const chores = await ctx.db
      .query('tasks')
      .withIndex('by_list', (q) => q.eq('listId', args.listId))
      .take(CHORES_READ)
    const completedBy: Id<'users'>[] = []
    for (const chore of chores) {
      if (chore.parentTaskId) continue
      for await (const row of ctx.db
        .query('taskCompletions')
        .withIndex('by_task', (q) => q.eq('taskId', chore._id))
        .order('desc')) {
        if (compareIsoDates(row.completedOn, stopBefore) < 0) break
        if (row.groupId !== group._id) continue
        if (
          compareIsoDates(row.completedOn, since) >= 0 &&
          compareIsoDates(row.completedOn, until) <= 0
        )
          completedBy.push(row.completedBy)
      }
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
