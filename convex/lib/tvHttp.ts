/**
 * `POST /tv/v1/token` (APP-644, ADR-0053): Gather TV swaps its Clerk
 * device-grant access token for a Convex one. Routed in `http.ts`; the TV
 * calls it on the deployment's `.convex.site` origin.
 *
 * Send `Authorization: Bearer <Clerk access token>` and a JSON body naming
 * the TV (APP-1006): `{ "name": "Woonkamer" }` on the first swap after the QR
 * sign-in, `{ "tv_key": "gtv_…" }` on every later one. Answers are JSON with
 * `cache-control: no-store`: `{ access_token, token_type, expires_in }`, plus
 * `tv_key` once on the first swap; or `{ error }` with 401 `invalid_token`
 * (refresh, or sign in again), 401 `revoked` (the TV was signed out, or sent
 * no key: sign in again), 403 `no_account`, 403 `too_many_tvs` (ten already),
 * 429 `rate_limited` with `Retry-After`, 503 `not_configured`, 503
 * `unavailable` with `Retry-After` when Clerk's keys cannot be read, or 500
 * `unavailable` with `Retry-After` when anything else throws (APP-1007).
 */
import { internal } from '../_generated/api'
import { type ActionCtx, httpAction } from '../_generated/server'
import {
  clerkJwks,
  hashTvKey,
  isTvKey,
  newTvKey,
  verifyDeviceToken,
} from './tvAuth'

/** Far above a Clerk access token; a longer one is not one, and is not parsed. */
const MAX_TOKEN_LENGTH = 8 * 1024
/** Far above a key or a name; a bigger body names no TV, and is not parsed. */
const MAX_BODY_LENGTH = 2 * 1024

/** Which TV the body names: its key, or a name for a new one. */
type NamedTv = { kind: 'key'; key: string } | { kind: 'new'; name: string } | null

async function namedTv(request: Request): Promise<NamedTv> {
  const text = await request.text().catch(() => '')
  if (!text || text.length > MAX_BODY_LENGTH) return null
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  if (!body || typeof body !== 'object') return null
  const { tv_key: key, name } = body as Record<string, unknown>
  if (key !== undefined) return isTvKey(key) ? { kind: 'key', key } : null
  // A body without either is a TV from before grants (APP-1006): it signs in again.
  return typeof name === 'string' ? { kind: 'new', name } : null
}

function bearerToken(header: string | null): string | null {
  const [scheme, token, ...rest] = (header ?? '').trim().split(/\s+/)
  if (scheme?.toLowerCase() !== 'bearer' || rest.length > 0 || !token)
    return null
  return token.length <= MAX_TOKEN_LENGTH ? token : null
}

function json(status: number, body: unknown, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  })
}

const invalidToken = (error: 'invalid_token' | 'revoked' = 'invalid_token') =>
  json(401, { error }, { 'www-authenticate': 'Bearer error="invalid_token"' })

async function swapToken(ctx: ActionCtx, request: Request) {
  const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN?.replace(/\/$/, '')
  const clientId = process.env.TV_CLERK_CLIENT_ID
  if (!issuer || !clientId) {
    console.error('tv token: CLERK_JWT_ISSUER_DOMAIN or TV_CLERK_CLIENT_ID is not set')
    return json(503, { error: 'not_configured' })
  }
  const token = bearerToken(request.headers.get('authorization'))
  if (!token) return invalidToken()

  let verified: Awaited<ReturnType<typeof verifyDeviceToken>>
  try {
    verified = await verifyDeviceToken(token, {
      issuer,
      clientId,
      keys: clerkJwks(issuer),
    })
  } catch (error) {
    // Clerk's keys could not be read: not the TV's fault, so not a 401.
    console.error('tv token: cannot read Clerk keys', error)
    return json(503, { error: 'unavailable' }, { 'retry-after': '30' })
  }
  if (!verified.ok) return invalidToken()

  const tv = await namedTv(request)
  if (!tv) return invalidToken('revoked')
  // A new TV's key is made here and only its hash leaves this action.
  const key = tv.kind === 'key' ? tv.key : newTvKey()
  const keyHash = await hashTvKey(key)

  const answer = await ctx.runMutation(internal.tvAuth.mint, {
    subject: verified.subject,
    clientId: verified.clientId,
    clerkExpiresAt: verified.expiresAt,
    grant:
      tv.kind === 'new'
        ? { kind: 'new', keyHash, name: tv.name }
        : { kind: 'existing', keyHash },
  })
  if (answer.ok)
    return json(200, {
      access_token: answer.token,
      token_type: 'Bearer',
      expires_in: answer.expiresIn,
      ...(tv.kind === 'new' ? { tv_key: key } : {}),
    })
  if (answer.reason === 'expired') return invalidToken()
  if (answer.reason === 'revoked') return invalidToken('revoked')
  if (answer.reason === 'too-many-tvs') return json(403, { error: 'too_many_tvs' })
  if (answer.reason === 'rate-limited')
    return json(
      429,
      { error: 'rate_limited' },
      {
        'retry-after': String(Math.max(1, Math.ceil(answer.retryAfterMs / 1000))),
      },
    )
  return json(403, { error: 'no_account' })
}

export const tvToken = httpAction(async (ctx, request) => {
  try {
    return await swapToken(ctx, request)
  } catch (error) {
    // Never a 401: the TV would sign out and revoke its grant over our fault.
    console.error('tv token: unexpected error', error)
    return json(500, { error: 'unavailable' }, { 'retry-after': '30' })
  }
})
