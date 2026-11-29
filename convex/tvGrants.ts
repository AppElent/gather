/**
 * The Gather TVs signed in to your account, and signing one out (APP-1006,
 * ADR-0053). Shown under Devices on the phone and the web. Signing out deletes
 * the row, so the TV's token stops working at once (`getGatedIdentity`) and its
 * next swap is refused (`tvAuth.mint`).
 */
import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { getCurrentUser, requireCurrentUser } from './lib/sharing'
import { MAX_TVS } from './lib/tvAuth'

/** Your signed-in TVs, newest first, without anything secret. */
export const list = query({
  args: {},
  returns: v.array(
    v.object({
      grantId: v.id('tvGrants'),
      name: v.string(),
      createdAt: v.number(),
      lastSeenAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await rejectConnectedApps(ctx)
    const user = await getCurrentUser(ctx)
    if (!user) return []
    const rows = await ctx.db
      .query('tvGrants')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      // More than ten only after two accounts were merged.
      .take(MAX_TVS * 2)
    return rows
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((row) => ({
        grantId: row._id,
        name: row.name,
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
      }))
  },
})

/**
 * Sign a TV out. One that is already gone, and somebody else's, are one
 * answer, so an id says nothing.
 */
export const revoke = mutation({
  args: { grantId: v.id('tvGrants') },
  returns: v.null(),
  handler: async (ctx, { grantId }) => {
    await rejectConnectedApps(ctx)
    const user = await requireCurrentUser(ctx)
    const grant = await ctx.db.get(grantId)
    if (grant?.userId === user._id) await ctx.db.delete(grantId)
    return null
  },
})
