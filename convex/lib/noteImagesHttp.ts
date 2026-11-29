/**
 * `GET /notes/photo?id=<noteImageId>` (APP-349): a note's photo, for a
 * signed-in Member of its Group only. The phone sends its Convex token as
 * `Authorization: Bearer`; without it, or outside the Group, the answer is
 * 404, the same as for a photo that does not exist.
 */
import { internal } from '../_generated/api'
import { httpAction } from '../_generated/server'

const notFound = () => new Response('Not found', { status: 404 })

export const notePhoto = httpAction(async (ctx, request) => {
  const imageId = new URL(request.url).searchParams.get('id')
  if (!imageId) return notFound()
  const storageId = await ctx.runQuery(internal.noteImages.fileOf, { imageId })
  if (!storageId) return notFound()
  const file = await ctx.storage.get(storageId)
  if (!file) return notFound()
  return new Response(file, {
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      // The phone keeps it by the photo's id; no shared cache may.
      'Cache-Control': 'private, max-age=86400',
    },
  })
})
