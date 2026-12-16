import type { Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'

/** One active Sample household. A reset destroys the previous run. */
export const SAMPLE_LABEL = 'sample'

export async function isSampleGroup(ctx: QueryCtx, groupId: Id<'groups'>) {
  const run = await ctx.db
    .query('seedRuns')
    .withIndex('by_label', (q) => q.eq('label', SAMPLE_LABEL))
    .first()
  return run?.documentIds.includes(groupId) ?? false
}
