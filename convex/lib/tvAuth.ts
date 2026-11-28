/**
 * Gather TV's sign-in (APP-644, ADR-0053): the TV holds a Clerk device-grant
 * access token, and Convex swaps it for a short-lived token of its own.
 *
 * Clerk's device-grant access token has no `aud`, so Convex cannot trust it
 * directly without dropping the audience check for every OAuth app on the
 * Clerk instance Gather shares with Foundry. Instead `POST /tv/v1/token`
 * verifies it here, and `tvAuth.mint` signs a token with this deployment's own
 * key (`ctx.auth.signJwt`), audience `gather-tv`, which `auth.config.ts`
 * trusts and `connectedApps.ts` always treats as read-only.
 */
import {
  createRemoteJWKSet,
  type JWTPayload,
  type JWTVerifyGetKey,
  errors as joseErrors,
  jwtVerify,
} from 'jose'
import { MCP_READ_SCOPE } from './connectedApps'

/** The audience of the tokens `tvAuth.mint` signs; `auth.config.ts` names it too. */
export const TV_AUDIENCE = 'gather-tv'

/** The longest a TV token lives. `signJwt` allows an hour at most. */
export const TV_TOKEN_MAX_SECONDS = 60 * 60

/** The most TVs one Member may have signed in (APP-1006). */
export const MAX_TVS = 10

/** The longest TV name kept, in characters. */
export const TV_NAME_MAX = 60

/** What a TV that sends no name of its own is called. */
export const UNNAMED_TV = 'Apple TV'

const TV_KEY = /^gtv_[0-9a-f]{64}$/

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * A TV key (APP-1006): 256 random bits, as `gtv_` and 64 hex digits. Made in
 * the HTTP action and returned once; only its SHA-256 reaches a mutation or a
 * table, as with a watch's key (`watchKeys.ts`).
 */
export function newTvKey(): string {
  return `gtv_${hex(crypto.getRandomValues(new Uint8Array(32)))}`
}

/** Whether a string has the shape of a TV key. */
export function isTvKey(value: unknown): value is string {
  return typeof value === 'string' && TV_KEY.test(value)
}

/** A fast hash is enough: the key is random, so there is nothing to guess. */
export async function hashTvKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return hex(new Uint8Array(digest))
}

/**
 * The name a TV gave itself, as the Devices list shows it: control characters
 * and runs of spaces collapsed, at most 60 characters, `Apple TV` when empty.
 */
export function tvName(raw: unknown): string {
  const cleaned =
    typeof raw === 'string'
      ? raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()
      : ''
  const name = Array.from(cleaned).slice(0, TV_NAME_MAX).join('').trim()
  return name || UNNAMED_TV
}

/** Why a Clerk token was not swapped. Only the kind reaches the TV. */
export type DeviceTokenRefusal =
  | 'invalid-token'
  | 'wrong-client'
  | 'no-gather-scope'

export type VerifiedDeviceToken =
  | { ok: true; subject: string; clientId: string; expiresAt: number }
  | { ok: false; refusal: DeviceTokenRefusal }

function scopesOf(payload: JWTPayload): Set<string> {
  const scopes = new Set<string>()
  if (typeof payload.scope === 'string')
    for (const scope of payload.scope.split(' ')) if (scope) scopes.add(scope)
  if (Array.isArray(payload.scp))
    for (const scope of payload.scp)
      if (typeof scope === 'string') scopes.add(scope)
  return scopes
}

/**
 * What jose throws for a token that is bad in itself. Anything else (Clerk's
 * JWKS unreachable, answering 5xx or not JSON) is ours, not the caller's: it
 * must not read as "sign in again", or a Clerk outage signs every TV out.
 */
const TOKEN_ERRORS = [
  joseErrors.JWTClaimValidationFailed,
  joseErrors.JWTExpired,
  joseErrors.JWTInvalid,
  joseErrors.JWSInvalid,
  joseErrors.JWSSignatureVerificationFailed,
  joseErrors.JOSEAlgNotAllowed,
  joseErrors.JOSENotSupported,
  joseErrors.JWKSNoMatchingKey,
  joseErrors.JWKSMultipleMatchingKeys,
]

/** Clock skew allowed between Clerk and Convex, in seconds. */
const CLOCK_TOLERANCE_SECONDS = 30

/**
 * Check a Clerk OAuth access token from the TV's device grant: Clerk's
 * signature (RS256) and issuer, not expired, `typ: at+jwt` (so never an
 * id_token, which has the client ID as its audience and no `client_id`), no
 * audience (a device-grant token has none; one with an audience was issued
 * for another resource), the TV's own OAuth client, and a Gather scope.
 * `gather:write` is ignored: the TV token says `gather:read` whatever Clerk
 * granted. Throws when Clerk's keys cannot be read.
 */
export async function verifyDeviceToken(
  token: string,
  options: { issuer: string; clientId: string; keys: JWTVerifyGetKey },
): Promise<VerifiedDeviceToken> {
  let payload: JWTPayload
  try {
    ;({ payload } = await jwtVerify(token, options.keys, {
      issuer: options.issuer,
      algorithms: ['RS256'],
      typ: 'at+jwt',
      requiredClaims: ['sub', 'exp'],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    }))
  } catch (error) {
    if (TOKEN_ERRORS.some((kind) => error instanceof kind))
      return { ok: false, refusal: 'invalid-token' }
    throw error
  }
  if (typeof payload.sub !== 'string' || !payload.sub)
    return { ok: false, refusal: 'invalid-token' }
  if (payload.aud !== undefined) return { ok: false, refusal: 'invalid-token' }
  if (payload.client_id !== options.clientId)
    return { ok: false, refusal: 'wrong-client' }
  if (!scopesOf(payload).has(MCP_READ_SCOPE))
    return { ok: false, refusal: 'no-gather-scope' }
  return {
    ok: true,
    subject: payload.sub,
    clientId: options.clientId,
    expiresAt: payload.exp as number,
  }
}

/** Seconds a new TV token may live: an hour, never past the Clerk token. */
export function tvTokenLifetime(clerkExpiresAt: number, nowMs: number): number {
  return Math.min(
    TV_TOKEN_MAX_SECONDS,
    Math.floor(clerkExpiresAt - nowMs / 1000),
  )
}

const clerkKeys = new Map<string, JWTVerifyGetKey>()

/** Clerk's signing keys, fetched once per issuer and cached by jose. */
export function clerkJwks(issuer: string): JWTVerifyGetKey {
  let keys = clerkKeys.get(issuer)
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
    clerkKeys.set(issuer, keys)
  }
  return keys
}
