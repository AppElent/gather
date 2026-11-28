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

/** The issuer of TV tokens: this deployment, as `signJwt` sets it. */
export function tvIssuer(): string | undefined {
  return process.env.CONVEX_CLOUD_URL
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
 * Check a Clerk OAuth access token from the TV's device grant: Clerk's
 * signature (RS256) and issuer, not expired, `typ: at+jwt` (so never an
 * id_token, which has the client ID as its audience and no `client_id`), the
 * TV's own OAuth client, and a Gather scope. `gather:write` is ignored: the TV
 * token says `gather:read` whatever Clerk granted.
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
    }))
  } catch (error) {
    // A bad token is the caller's; anything else (Clerk's JWKS unreachable)
    // is ours to hear about.
    if (
      !(error instanceof joseErrors.JOSEError) ||
      error instanceof joseErrors.JWKSTimeout
    )
      throw error
    return { ok: false, refusal: 'invalid-token' }
  }
  if (typeof payload.sub !== 'string' || !payload.sub)
    return { ok: false, refusal: 'invalid-token' }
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
