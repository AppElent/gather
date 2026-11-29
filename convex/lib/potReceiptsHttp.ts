/**
 * `GET /pots/receipt?id=<expenseId>` (APP-326): an expense's receipt photo,
 * for a signed-in Member of its Group only, as `/notes/photo` is for a note's
 * photo. The phone sends its Convex token as `Authorization: Bearer`; without
 * it, or outside the Group, the answer is 404, the same as for an expense
 * without a receipt.
 */
import { internal } from '../_generated/api'
import { httpAction } from '../_generated/server'

const notFound = () => new Response('Not found', { status: 404 })

export const potReceipt = httpAction(async (ctx, request) => {
  const expenseId = new URL(request.url).searchParams.get('id')
  if (!expenseId) return notFound()
  const storageId = await ctx.runQuery(internal.pots.receiptFileOf, {
    expenseId,
  })
  if (!storageId) return notFound()
  const file = await ctx.storage.get(storageId)
  if (!file) return notFound()
  return new Response(file, {
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      // A replaced receipt keeps the expense's address, so the phone keys its
      // cache by the file; no shared cache may keep it.
      'Cache-Control': 'private, max-age=86400',
    },
  })
})
