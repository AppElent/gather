/**
 * `GET /pots/receipt?id=<expenseId>` (APP-326): an expense's receipt photo,
 * for a signed-in Member of its Group only, as `/notes/photo` is for a note's
 * photo. The phone sends its Convex token as `Authorization: Bearer`; without
 * it, or outside the Group, the answer is 404, the same as for an expense
 * without a receipt.
 *
 * The web draws the photo in a plain image element, which cannot send a
 * token, so the same route also takes an address `pots.get` signed after its
 * own access check: `&k=<keyId>&s=<signature>` (APP-1828,
 * `lib/photoAddresses.ts`), as `/recipes/photo` does. A changed, expired or
 * unsigned address is 404, and so is one signed before the receipt was
 * replaced or its expense deleted. An address that carries `k` or `s` is
 * judged by its signature alone, never by a token.
 */
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { type ActionCtx, httpAction } from '../_generated/server'
import { isPotReceiptSignature, PHOTO_ADDRESS_KEY_HOURS } from './photoAddresses'

const notFound = () => new Response('Not found', { status: 404 })

/** The receipt a signed address names, or null when it does not check out. */
async function signedFile(
  ctx: ActionCtx,
  expenseId: string,
  keyId: string | null,
  signature: string | null,
): Promise<Id<'_storage'> | null> {
  if (!keyId || !signature) return null
  const secret = await ctx.runQuery(internal.photoAddressKeys.secretOf, {
    keyId,
  })
  if (!secret) return null
  const storageId = await ctx.runQuery(internal.pots.receiptFileForAddress, {
    expenseId,
  })
  if (!storageId) return null
  return (await isPotReceiptSignature(secret, expenseId, storageId, signature))
    ? storageId
    : null
}

export const potReceipt = httpAction(async (ctx, request) => {
  const params = new URL(request.url).searchParams
  const expenseId = params.get('id')
  if (!expenseId) return notFound()
  const signed = params.has('k') || params.has('s')
  const storageId = signed
    ? await signedFile(ctx, expenseId, params.get('k'), params.get('s'))
    : await ctx.runQuery(internal.pots.receiptFileOf, { expenseId })
  if (!storageId) return notFound()
  const file = await ctx.storage.get(storageId)
  if (!file) return notFound()
  return new Response(file, {
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      // Only the viewer's own cache may keep it, no shared cache. A signed
      // address names the file it was signed for, so it may be kept as long
      // as the address can live. The phone's address stays the same when the
      // receipt is replaced, so the phone keys its cache by the file.
      'Cache-Control': `private, max-age=${signed ? PHOTO_ADDRESS_KEY_HOURS * 3600 : 86400}`,
    },
  })
})
