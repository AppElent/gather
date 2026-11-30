/**
 * The keys recipe photo addresses are signed with (APP-1039,
 * `lib/photoAddresses.ts`). A cron adds one every `PHOTO_ADDRESS_KEY_HOURS`
 * and the oldest beyond `PHOTO_ADDRESS_KEYS_KEPT` goes, which is what makes an
 * address stop working.
 */
import { v } from 'convex/values'
import { internal } from './_generated/api'
import {
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server'
import {
  newPhotoAddressSecret,
  PHOTO_ADDRESS_KEYS_KEPT,
  recipePhotoSigner,
} from './lib/photoAddresses'

/**
 * A new key. The secret is drawn in an action: a query's or mutation's random
 * numbers are seeded for replay, an action's are not.
 */
export const rotate = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    await ctx.runMutation(internal.photoAddressKeys.add, {
      secret: newPhotoAddressSecret(),
    })
  },
})

/** Stores a key and lets go of every key older than the ones kept. */
export const add = internalMutation({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    await ctx.db.insert('photoAddressKeys', { secret })
    const keys = await ctx.db.query('photoAddressKeys').order('desc').collect()
    for (const old of keys.slice(PHOTO_ADDRESS_KEYS_KEPT))
      await ctx.db.delete(old._id)
  },
})

/** A key's secret while the route still accepts it, else null. */
export const secretOf = internalQuery({
  args: { keyId: v.string() },
  handler: async (ctx, { keyId }) => {
    const id = ctx.db.normalizeId('photoAddressKeys', keyId)
    const key = id ? await ctx.db.get(id) : null
    return key?.secret ?? null
  },
})

/**
 * An address for a file an action has just stored for its caller: a recipe
 * import's photo, before any recipe holds it. The action has checked the
 * caller; nothing else may call this.
 */
export const addressOf = internalQuery({
  args: { storageId: v.id('_storage') },
  handler: async (ctx, { storageId }) =>
    (await recipePhotoSigner(ctx))(storageId),
})
