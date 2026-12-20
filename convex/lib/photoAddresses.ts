/**
 * Short-lived addresses for private photos drawn by plain image elements:
 * recipe photos (APP-1039) and, on the web, an expense's receipt (APP-1828).
 * Stored-files contract.
 *
 * A recipe photo is private to the Groups that can see its recipe, as a note's
 * photo is, but it is drawn by plain image elements everywhere: the web, the
 * phone (installed builds included), the meal planner and the MCP recipe card.
 * None of those can send a token, so a query that has already checked the
 * caller hands out a signed address instead of a `getUrl` one:
 *
 *   `<CONVEX_SITE_URL>/recipes/photo?id=<storageId>&k=<keyId>&s=<signature>`
 *
 * The signature is an HMAC of the file id under the newest `photoAddressKeys`
 * row. A cron adds a key every `PHOTO_ADDRESS_KEY_HOURS` and keeps the newest
 * two, so an address works for one to two periods. A query that signs reads the
 * newest key, so a new key re-runs it and every open screen is handed fresh
 * addresses before the old ones stop working.
 */
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/** How often a key is added. An address lives one to two of these. */
export const PHOTO_ADDRESS_KEY_HOURS = 12

/** Keys the route still accepts: the newest and the one before it. */
export const PHOTO_ADDRESS_KEYS_KEPT = 2

/**
 * What a key signs, so an address for one kind of file never vouches for
 * another: a recipe photo's signature does not open a receipt.
 */
type Purpose = 'recipe-photo' | 'pot-receipt'

const encoder = new TextEncoder()

function base64Url(bytes: ArrayBuffer | Uint8Array) {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  // A length of 4n+1 is no base64 at all, and `atob` would throw on it.
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** 32 random bytes, as a key row stores them. */
export function newPhotoAddressSecret() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

function hmacKey(secret: string) {
  const raw = fromBase64Url(secret)
  if (!raw) throw new Error('photo address key is not base64url')
  return crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

const message = (purpose: Purpose, subject: string) =>
  encoder.encode(`${purpose}:${subject}`)

type SigningKey = Pick<Doc<'photoAddressKeys'>, '_id' | 'secret'>

/**
 * The imported HMAC key for each key row a query holds, so a signer that
 * signs many files imports its key once, not once per file.
 */
const importedKeys = new WeakMap<SigningKey, Promise<CryptoKey>>()

function signingKey(key: SigningKey) {
  let imported = importedKeys.get(key)
  if (!imported) {
    imported = hmacKey(key.secret)
    importedKeys.set(key, imported)
  }
  return imported
}

async function sign(key: SigningKey, purpose: Purpose, subject: string) {
  const signature = await crypto.subtle.sign(
    'HMAC',
    await signingKey(key),
    message(purpose, subject),
  )
  return base64Url(signature)
}

/** Whether `signature` is `subject`'s under `secret`, in constant time. */
async function isSignature(
  secret: string,
  purpose: Purpose,
  subject: string,
  signature: string,
) {
  const bytes = fromBase64Url(signature)
  if (!bytes) return false
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    bytes,
    message(purpose, subject),
  )
}

function siteUrl() {
  return process.env.CONVEX_SITE_URL ?? ''
}

/** A signed address for `storageId` under `key`. */
export async function recipePhotoAddress(
  key: SigningKey,
  storageId: Id<'_storage'>,
) {
  const query = new URLSearchParams({
    id: storageId,
    k: key._id,
    s: await sign(key, 'recipe-photo', storageId),
  })
  return `${siteUrl()}/recipes/photo?${query}`
}

/** Whether `signature` is `storageId`'s under `secret`, in constant time. */
export async function isRecipePhotoSignature(
  secret: string,
  storageId: string,
  signature: string,
) {
  return isSignature(secret, 'recipe-photo', storageId, signature)
}

/**
 * What a receipt address signs: the expense and the file it holds now. The
 * address names only the expense, so the file id never leaves the server, and
 * a replaced or deleted receipt no longer matches an address signed before.
 */
const receiptSubject = (expenseId: string, storageId: string) =>
  `${expenseId}:${storageId}`

/** A signed `/pots/receipt` address for an expense's current receipt. */
export async function potReceiptAddress(
  key: SigningKey,
  expenseId: Id<'potExpenses'>,
  storageId: Id<'_storage'>,
) {
  const query = new URLSearchParams({
    id: expenseId,
    k: key._id,
    s: await sign(key, 'pot-receipt', receiptSubject(expenseId, storageId)),
  })
  return `${siteUrl()}/pots/receipt?${query}`
}

/** Whether `signature` is the receipt address of this expense and file. */
export async function isPotReceiptSignature(
  secret: string,
  expenseId: string,
  storageId: string,
  signature: string,
) {
  return isSignature(
    secret,
    'pot-receipt',
    receiptSubject(expenseId, storageId),
    signature,
  )
}

/** The key new addresses are signed with, or null before the first exists. */
export function newestPhotoAddressKey(ctx: Pick<QueryCtx, 'db'>) {
  return ctx.db.query('photoAddressKeys').order('desc').first()
}

/**
 * Signs recipe photos for one query: the key is read once, however many
 * recipes it draws. Call it only after the caller's access to every recipe it
 * will sign for has been checked. Before the first key exists (the moments
 * between a first deploy and the cron's first run) it answers null, so a
 * photo is missing rather than public.
 */
export type RecipePhotoSigner = Awaited<ReturnType<typeof recipePhotoSigner>>

export async function recipePhotoSigner(ctx: Pick<QueryCtx, 'db'>) {
  const key = await newestPhotoAddressKey(ctx)
  return async (storageId: Id<'_storage'> | undefined | null) =>
    storageId && key ? await recipePhotoAddress(key, storageId) : null
}

/**
 * Signs receipts for one query, as `recipePhotoSigner` does photos. Call it
 * only after the caller's access to every expense it will sign for has been
 * checked; before the first key exists it answers null.
 */
export async function potReceiptSigner(ctx: Pick<QueryCtx, 'db'>) {
  const key = await newestPhotoAddressKey(ctx)
  return async (expenseId: Id<'potExpenses'>, storageId: Id<'_storage'>) =>
    key ? await potReceiptAddress(key, expenseId, storageId) : null
}
