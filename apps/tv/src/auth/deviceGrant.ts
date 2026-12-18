/**
 * The OAuth 2.0 Device Authorization Grant (RFC 8628) against Clerk's
 * Frontend API, and the swap of its access token for a Convex one at
 * `POST /tv/v1/token` (ADR-0053). No React and no storage: the network is
 * passed in, so the protocol is tested without a TV.
 */

/** Gather's read scope and a refresh token; the TV never asks for gather:write. */
export const TV_SCOPE = 'openid profile gather:read offline_access'

const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export type Fetch = typeof fetch

export type DeviceCode = {
  deviceCode: string
  userCode: string
  /** Where the phone signs in: the QR code, with the user code filled in. */
  verificationUriComplete: string
  /** The short address to type when there is no camera. */
  verificationUri: string
  /** Epoch milliseconds. */
  expiresAt: number
  /** Seconds between polls. */
  interval: number
}

/** A Clerk token set; `expiresAt` in epoch milliseconds. */
export type ClerkTokens = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number
}

export type PollResult =
  | { kind: 'pending' }
  | { kind: 'slow-down' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'approved'; tokens: ClerkTokens }

export class DeviceGrantError extends Error {}

export type GrantConfig = {
  /** Clerk's Frontend API, e.g. `https://calm-cricket-82.clerk.accounts.dev`. */
  clerkIssuer: string
  clientId: string
  fetch: Fetch
  now: () => number
}

/**
 * No cookies: React Native would send back the one Cloudflare sets, and Clerk's
 * development instance refuses a request that carries it (401
 * `dev_browser_unauthenticated`).
 */
function form(body: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function tokensFrom(
  body: Record<string, unknown>,
  now: number,
  previousRefreshToken: string | null = null,
): ClerkTokens | null {
  if (typeof body.access_token !== 'string' || !body.access_token) return null
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 0
  return {
    accessToken: body.access_token,
    // Clerk may rotate the refresh token; keep the old one when it does not.
    refreshToken:
      typeof body.refresh_token === 'string' && body.refresh_token
        ? body.refresh_token
        : previousRefreshToken,
    expiresAt: now + expiresIn * 1000,
  }
}

export async function startDeviceAuthorization(
  config: GrantConfig,
): Promise<DeviceCode> {
  const response = await config.fetch(
    `${config.clerkIssuer}/oauth/device_authorization`,
    form({ client_id: config.clientId, scope: TV_SCOPE }),
  )
  const body = await readJson(response)
  if (
    !response.ok ||
    typeof body.device_code !== 'string' ||
    typeof body.user_code !== 'string' ||
    typeof body.verification_uri !== 'string'
  )
    throw new DeviceGrantError(`device authorization answered ${response.status}`)
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 600
  return {
    deviceCode: body.device_code,
    userCode: body.user_code,
    verificationUri: body.verification_uri,
    verificationUriComplete:
      typeof body.verification_uri_complete === 'string'
        ? body.verification_uri_complete
        : body.verification_uri,
    expiresAt: config.now() + expiresIn * 1000,
    // RFC 8628 § 3.2: five seconds when the server names none.
    interval:
      typeof body.interval === 'number' && body.interval > 0 ? body.interval : 5,
  }
}

/** One poll of the token endpoint (RFC 8628 § 3.4, § 3.5). */
export async function pollDeviceToken(
  config: GrantConfig,
  code: DeviceCode,
): Promise<PollResult> {
  if (config.now() >= code.expiresAt) return { kind: 'expired' }
  const response = await config.fetch(
    `${config.clerkIssuer}/oauth/token`,
    form({
      client_id: config.clientId,
      grant_type: DEVICE_CODE_GRANT,
      device_code: code.deviceCode,
    }),
  )
  const body = await readJson(response)
  const tokens = response.ok ? tokensFrom(body, config.now()) : null
  if (tokens) return { kind: 'approved', tokens }
  switch (body.error) {
    case 'authorization_pending':
      return { kind: 'pending' }
    case 'slow_down':
      return { kind: 'slow-down' }
    case 'access_denied':
      return { kind: 'denied' }
    case 'expired_token':
      return { kind: 'expired' }
  }
  // Clerk busy or briefly down: the code on the phone is still good.
  if (response.status === 429) return { kind: 'slow-down' }
  if (response.status >= 500) return { kind: 'pending' }
  throw new DeviceGrantError(`token endpoint answered ${response.status}`)
}

/**
 * Poll until the phone confirms, the person cancels, or the code expires.
 * Waits `interval` between polls and five seconds more after each
 * `slow_down` (or 429). A network failure or a 5xx waits and tries again,
 * like a pending one.
 */
export async function waitForApproval(
  config: GrantConfig & { sleep: (ms: number) => Promise<void> },
  code: DeviceCode,
  signal: AbortSignal,
): Promise<Exclude<PollResult, { kind: 'pending' | 'slow-down' }> | null> {
  let interval = code.interval
  while (!signal.aborted) {
    await config.sleep(interval * 1000)
    if (signal.aborted) return null
    let result: PollResult
    try {
      result = await pollDeviceToken(config, code)
    } catch (error) {
      if (error instanceof DeviceGrantError) throw error
      result = { kind: 'pending' }
    }
    if (result.kind === 'slow-down') interval += 5
    else if (result.kind !== 'pending') return result
  }
  return null
}

export type RefreshResult =
  | { kind: 'refreshed'; tokens: ClerkTokens }
  /** The grant is gone (revoked at Clerk, or the refresh token expired). */
  | { kind: 'signed-out' }

export async function refreshClerkTokens(
  config: GrantConfig,
  refreshToken: string,
): Promise<RefreshResult> {
  const response = await config.fetch(
    `${config.clerkIssuer}/oauth/token`,
    form({
      client_id: config.clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  )
  const body = await readJson(response)
  const tokens = response.ok ? tokensFrom(body, config.now(), refreshToken) : null
  if (tokens) return { kind: 'refreshed', tokens }
  if (body.error === 'invalid_grant' || body.error === 'invalid_client')
    return { kind: 'signed-out' }
  throw new DeviceGrantError(`refresh answered ${response.status}`)
}

/** Best effort: signing out on the TV never waits on Clerk. */
export async function revokeClerkToken(
  config: GrantConfig,
  token: string,
): Promise<void> {
  try {
    await config.fetch(
      `${config.clerkIssuer}/oauth/token/revoke`,
      form({ client_id: config.clientId, token }),
    )
  } catch {
    // Offline: the grant stays listed at Clerk until it expires or is revoked there.
  }
}

export type ExchangeResult =
  /** `tvKey` only on a new TV's first swap; keep it to swap again (APP-1006). */
  | { kind: 'token'; token: string; expiresAt: number; tvKey: string | null }
  /** The Clerk token was refused: refresh it, or sign in again. */
  | { kind: 'invalid-token' }
  /** This TV was signed out on the phone or the web, or holds no key: sign in again. */
  | { kind: 'revoked' }
  /** A Clerk user who never opened Gather, or whose account is going. */
  | { kind: 'no-account' }
  /** Ten TVs are signed in already; one must be signed out on the phone first. */
  | { kind: 'too-many-tvs' }
  | { kind: 'retry-later'; retryAfterMs: number }

/**
 * Which TV is asking (APP-1006): its own name on the first swap after the QR
 * sign-in, the key Convex handed it on every later one.
 */
export type TvCredential = { name: string } | { tvKey: string }

/** Swap a Clerk access token for a read-only Convex one (`convex/lib/tvHttp.ts`). */
export async function exchangeForConvexToken(
  config: { convexSiteUrl: string; fetch: Fetch; now: () => number },
  clerkAccessToken: string,
  tv: TvCredential,
): Promise<ExchangeResult> {
  const response = await config.fetch(`${config.convexSiteUrl}/tv/v1/token`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${clerkAccessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify('tvKey' in tv ? { tv_key: tv.tvKey } : { name: tv.name }),
  })
  const body = await readJson(response)
  if (response.ok && typeof body.access_token === 'string') {
    const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 0
    return {
      kind: 'token',
      token: body.access_token,
      expiresAt: config.now() + expiresIn * 1000,
      tvKey: typeof body.tv_key === 'string' && body.tv_key ? body.tv_key : null,
    }
  }
  if (response.status === 401)
    return body.error === 'revoked' ? { kind: 'revoked' } : { kind: 'invalid-token' }
  if (response.status === 403 && body.error === 'no_account')
    return { kind: 'no-account' }
  if (response.status === 403 && body.error === 'too_many_tvs')
    return { kind: 'too-many-tvs' }
  // 429, 5xx, 503 not_configured, or anything a proxy answered: try later.
  const retryAfter = Number(response.headers.get('retry-after'))
  return {
    kind: 'retry-later',
    retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 30_000,
  }
}
