/**
 * `GET /recipes/photo?id=<storageId>&k=<keyId>&s=<signature>` (APP-1039): a
 * recipe's photo, for whoever holds an address a query signed after checking
 * them (`lib/photoAddresses.ts`). A missing, altered or expired address is
 * 404, the same as for a file that does not exist, and so is one for a photo
 * that was replaced or deleted since: its file is gone.
 *
 * The address is the credential, not a token, because every place that draws
 * a recipe photo uses a plain image element: the web, installed phone builds
 * and the MCP recipe card.
 */
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { httpAction } from '../_generated/server'
import { isRecipePhotoSignature, PHOTO_ADDRESS_KEY_HOURS } from './photoAddresses'

const notFound = () => new Response('Not found', { status: 404 })

export const recipePhoto = httpAction(async (ctx, request) => {
  const params = new URL(request.url).searchParams
  const fileId = params.get('id')
  const keyId = params.get('k')
  const signature = params.get('s')
  if (!fileId || !keyId || !signature) return notFound()
  const secret = await ctx.runQuery(internal.photoAddressKeys.secretOf, {
    keyId,
  })
  if (!secret || !(await isRecipePhotoSignature(secret, fileId, signature)))
    return notFound()
  // Signed, so it names a real `_storage` id.
  const file = await ctx.storage.get(fileId as Id<'_storage'>)
  if (!file) return notFound()
  return new Response(file, {
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      // The viewer's own cache may keep it as long as the address can live;
      // no shared cache may.
      'Cache-Control': `private, max-age=${PHOTO_ADDRESS_KEY_HOURS * 3600}`,
    },
  })
})
