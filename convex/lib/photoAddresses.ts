/**
 * Short-lived addresses for recipe photos (APP-1039, stored-files contract).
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

/** What a key signs, so the same key never vouches for another kind of file. */
const PURPOSE = 'recipe-photo'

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

const message = (storageId: string) => encoder.encode(`${PURPOSE}:${storageId}`)

function siteUrl() {
  return process.env.CONVEX_SITE_URL ?? ''
}

/** A signed address for `storageId` under `key`. */
export async function recipePhotoAddress(
  key: Pick<Doc<'photoAddressKeys'>, '_id' | 'secret'>,
  storageId: Id<'_storage'>,
) {
  const signature = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(key.secret),
    message(storageId),
  )
  const query = new URLSearchParams({
    id: storageId,
    k: key._id,
    s: base64Url(signature),
  })
  return `${siteUrl()}/recipes/photo?${query}`
}

/** Whether `signature` is `storageId`'s under `secret`, in constant time. */
export async function isRecipePhotoSignature(
  secret: string,
  storageId: string,
  signature: string,
) {
  const bytes = fromBase64Url(signature)
  if (!bytes) return false
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    bytes,
    message(storageId),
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
