/**
 * `POST /tv/v1/token` (APP-644, ADR-0053): Gather TV swaps its Clerk
 * device-grant access token for a Convex one. Routed in `http.ts`; the TV
 * calls it on the deployment's `.convex.site` origin.
 *
 * Send `Authorization: Bearer <Clerk access token>`. Answers are JSON with
 * `cache-control: no-store`: `{ access_token, token_type, expires_in }`, or
 * `{ error }` with 401 `invalid_token` (refresh, or sign in again), 403
 * `no_account`, 429 `rate_limited` with `Retry-After`, 503 `not_configured`,
 * 503 `unavailable` with `Retry-After` when Clerk's keys cannot be read, or
 * 500 `unavailable` with `Retry-After` when anything else throws (APP-1007).
 */
import { internal } from '../_generated/api'
import { type ActionCtx, httpAction } from '../_generated/server'
import { clerkJwks, verifyDeviceToken } from './tvAuth'

/** Far above a Clerk access token; a longer one is not one, and is not parsed. */
const MAX_TOKEN_LENGTH = 8 * 1024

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

const invalidToken = () =>
  json(
    401,
    { error: 'invalid_token' },
    { 'www-authenticate': 'Bearer error="invalid_token"' },
  )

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

  const answer = await ctx.runMutation(internal.tvAuth.mint, {
    subject: verified.subject,
    clientId: verified.clientId,
    clerkExpiresAt: verified.expiresAt,
  })
  if (answer.ok)
    return json(200, {
      access_token: answer.token,
      token_type: 'Bearer',
      expires_in: answer.expiresIn,
    })
  if (answer.reason === 'expired') return invalidToken()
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
