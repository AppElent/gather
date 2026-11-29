/**
 * Shared costs, on the rare occasion somebody keeps one.
 *
 * The calculator itself stores nothing: it is the only disposable one left in
 * the Module (ADR-0025), and closing the screen is meant to lose it. What lives
 * here is the exception — a result a Member explicitly saved so the household
 * could revisit it.
 *
 * A saved split is **immutable**. There is no update mutation, and there will
 * not be one: `duplicate` is how a Member changes one, which is what keeps a
 * comparison holding the assumptions that produced it.
 *
 * The results are stored frozen rather than recomputed on read, and the
 * Members are stored by name as well as by id. A scenario has to keep reading
 * correctly after somebody leaves the Group, and one that recalculated would
 * quietly stop being the thing that was saved.
 *
 * Retiring (APP-328, ADR-0048): every saved split is also a closed pot
 * (`savedSplitPot`, `maintenance:migrateSplitScenarios`), and `save` makes
 * that pot at once. These functions stay for the web's calculator and for
 * installed phones until the OTA without `SplitScreen`; then the table goes
 * (docs/migrations/README.md).
 */

import { v } from 'convex/values'

import { mutation, query } from './_generated/server'
import {
  requireName,
  splitScenarioFields,
} from './lib/finance'
import { requireGroupBySlug } from './lib/groupAccess'
import { requireBalanced, savedSplitPot } from './lib/savedSplitPot'

export const list = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const scenarios = await ctx.db
      .query('splitScenarios')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    return scenarios.sort((a, b) => b.createdAt - a.createdAt)
  },
})

export const save = mutation({
  args: { groupSlug: v.string(), ...splitScenarioFields },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    requireBalanced(args)
    const { groupSlug, ...scenario } = args
    const id = await ctx.db.insert('splitScenarios', {
      ...scenario,
      name: requireName(args.name),
      groupId: group._id,
      createdByUserId: user._id,
      createdAt: Date.now(),
    })
    // Saved splits are closed pots now (APP-328): the web and installed
    // phones still save here, so each new one becomes its pot straight away.
    const saved = await ctx.db.get(id)
    if (saved) await savedSplitPot(ctx, saved)
    return id
  },
})
