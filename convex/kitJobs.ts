import { v } from 'convex/values'
import { internalMutation } from './_generated/server'
import { clearKitJobs, syncKitBatch, syncKitGroup } from './lib/kitReminders'

const cursor = v.union(v.string(), v.null())

export const refreshBatch = internalMutation({
  args: { batchId: v.id('kitBatches'), cursor },
  returns: v.null(),
  handler: async (ctx, args) => {
    await syncKitBatch(ctx, args.batchId, args.cursor)
    return null
  },
})

export const refreshGroup = internalMutation({
  args: { groupId: v.id('groups'), cursor },
  returns: v.null(),
  handler: async (ctx, args) => {
    await syncKitGroup(ctx, args.groupId, args.cursor)
    return null
  },
})

export const clearMember = internalMutation({
  args: {
    groupId: v.id('groups'),
    membershipId: v.id('memberships'),
    userId: v.id('users'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await clearKitJobs(ctx, args.groupId, args.membershipId, args.userId)
    return null
  },
})
