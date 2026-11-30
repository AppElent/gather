'use node'

/**
 * A recipe photo that arrives as bytes rather than as an upload the app
 * prepared (APP-1031): the Gather MCP server's `photo` argument.
 *
 * The bytes are prepared here before anything is stored (ADR-0010), so the
 * file that was sent is never kept. The prepared photo is then stored exactly
 * as the app stores one, on `recipes.imageId` through `recipes.setPhoto`,
 * which checks that the caller may edit the recipe and deletes the photo it
 * replaces. From then on it is an ordinary recipe photo: shown in the app,
 * deleted with the recipe, its Group or the account, and in the data export.
 */

import { photoPreset } from '@gather/core/photo-presets'
import { ConvexError, v } from 'convex/values'
import { api } from './_generated/api'
import { action } from './_generated/server'
import { preparePhotoBytes } from './lib/preparePhotoBytes'
import { RECIPE_PHOTO_MAX_BYTES } from './lib/recipePhotoLimits'
import { requireIdentity } from './lib/sharing'

/** A photo past `RECIPE_PHOTO_MAX_BYTES`, or with no bytes at all. */
export const PHOTO_TOO_LARGE = 'recipes:photo-too-large'
export const PHOTO_EMPTY = 'recipes:photo-empty'

export const attach = action({
  args: {
    id: v.id('recipes'),
    /** The photo's bytes, in `photoChunks` order. */
    chunks: v.array(v.bytes()),
  },
  handler: async (ctx, args) => {
    // A connected app without `gather:write` is refused here, before any work.
    await requireIdentity(ctx)
    const size = args.chunks.reduce((total, c) => total + c.byteLength, 0)
    if (size === 0) throw new ConvexError({ kind: PHOTO_EMPTY })
    if (size > RECIPE_PHOTO_MAX_BYTES)
      throw new ConvexError({ kind: PHOTO_TOO_LARGE })
    const bytes = new Uint8Array(size)
    let at = 0
    for (const chunk of args.chunks) {
      bytes.set(new Uint8Array(chunk), at)
      at += chunk.byteLength
    }
    const prepared = await preparePhotoBytes(bytes, photoPreset('recipePhoto'))
    const imageId = await ctx.storage.store(
      new Blob([prepared], { type: 'image/jpeg' }),
    )
    try {
      await ctx.runMutation(api.recipes.setPhoto, { id: args.id, imageId })
    } catch (error) {
      // No row holds the photo, so nothing else will ever delete it. A
      // failed delete must not hide the refusal the caller needs.
      await ctx.storage.delete(imageId).catch(() => {})
      throw error
    }
  },
})
