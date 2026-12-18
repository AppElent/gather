import { describe, expect, test } from 'vitest'
import {
  type DeviceCode,
  exchangeForConvexToken,
  type GrantConfig,
  pollDeviceToken,
  refreshClerkTokens,
  revokeClerkToken,
  startDeviceAuthorization,
  TV_SCOPE,
  waitForApproval,
} from './deviceGrant'

const ISSUER = 'https://clerk.example'

type Call = {
  url: string
  body: URLSearchParams
  headers: Headers
  credentials?: RequestCredentials
}

/** A Clerk that answers each request with the next scripted reply. */
function scripted(...replies: Array<[number, unknown, Record<string, string>?]>) {
  const calls: Call[] = []
  let clock = 1_000_000
  const config: GrantConfig & { sleep: (ms: number) => Promise<void> } = {
    clerkIssuer: ISSUER,
    clientId: 'tv_client',
    now: () => clock,
    sleep: async (ms) => {
      clock += ms
      sleeps.push(ms)
    },
    fetch: async (input, init) => {
      calls.push({
        url: String(input),
        body: new URLSearchParams(String(init?.body ?? '')),
        headers: new Headers(init?.headers),
        credentials: init?.credentials,
      })
      const next = replies.shift()
      if (!next) throw new Error('offline')
      const [status, body, headers] = next
      return new Response(JSON.stringify(body), { status, headers })
    },
  }
  const sleeps: number[] = []
  return { config, calls, sleeps, tick: (ms: number) => (clock += ms) }
}

const code = (overrides: Partial<DeviceCode> = {}): DeviceCode => ({
  deviceCode: 'dev_code',
  userCode: 'KDWX-4F7Q',
  verificationUri: 'https://clerk.example/oauth/device',
  verificationUriComplete: 'https://clerk.example/oauth/device?user_code=KDWX-4F7Q',
  expiresAt: 1_000_000 + 600_000,
  interval: 5,
  ...overrides,
})

describe('the device grant', () => {
  test('asks for Gather read access and a refresh token, never gather:write', async () => {
    const { config, calls } = scripted([
      200,
      {
        device_code: 'dev_code',
        user_code: 'KDWX-4F7Q',
        verification_uri: 'https://clerk.example/oauth/device',
        verification_uri_complete:
          'https://clerk.example/oauth/device?user_code=KDWX-4F7Q',
        expires_in: 600,
        interval: 5,
      },
    ])
    expect(await startDeviceAuthorization(config)).toEqual(code())
    expect(calls[0].url).toBe(`${ISSUER}/oauth/device_authorization`)
    expect(calls[0].body.get('client_id')).toBe('tv_client')
    expect(calls[0].body.get('scope')).toBe(TV_SCOPE)
    expect(TV_SCOPE.split(' ')).toContain('gather:read')
    expect(TV_SCOPE).not.toContain('gather:write')
  })

  test('sends Clerk no cookies, which its development instance refuses (APP-1761)', async () => {
    const { config, calls } = scripted(
      [200, { device_code: 'd', user_code: 'u', verification_uri: 'https://x/device' }],
      [400, { error: 'authorization_pending' }],
      [400, { error: 'invalid_grant' }],
      [200, {}],
    )
    await startDeviceAuthorization(config)
    await pollDeviceToken(config, code())
    await refreshClerkTokens(config, 'refresh')
    await revokeClerkToken(config, 'token')
    expect(calls.map((call) => call.credentials)).toEqual(Array(4).fill('omit'))
  })

  test('falls back to the short address and five seconds', async () => {
    const { config } = scripted([
      200,
      { device_code: 'd', user_code: 'u', verification_uri: 'https://x/device' },
    ])
    expect(await startDeviceAuthorization(config)).toMatchObject({
      verificationUriComplete: 'https://x/device',
      interval: 5,
    })
  })

  test('reads each RFC 8628 answer', async () => {
    const { config } = scripted(
      [400, { error: 'authorization_pending' }],
      [400, { error: 'slow_down' }],
      [400, { error: 'access_denied' }],
      [400, { error: 'expired_token' }],
      [200, { access_token: 'at', refresh_token: 'rt', expires_in: 86400 }],
    )
    const kinds = []
    for (let i = 0; i < 5; i++) kinds.push((await pollDeviceToken(config, code())).kind)
    expect(kinds).toEqual(['pending', 'slow-down', 'denied', 'expired', 'approved'])
  })

  test('Clerk busy or down keeps the code alive; a broken request ends it', async () => {
    const { config } = scripted([502, {}], [429, {}], [400, { error: 'invalid_client' }])
    expect(await pollDeviceToken(config, code())).toEqual({ kind: 'pending' })
    expect(await pollDeviceToken(config, code())).toEqual({ kind: 'slow-down' })
    await expect(pollDeviceToken(config, code())).rejects.toThrow('answered 400')
  })

  test('does not poll a code past its expiry', async () => {
    const { config, calls, tick } = scripted()
    tick(600_000)
    expect(await pollDeviceToken(config, code())).toEqual({ kind: 'expired' })
    expect(calls).toHaveLength(0)
  })

  test('waits the interval, five seconds more after slow_down, through a dropped poll', async () => {
    const { config, sleeps } = scripted(
      [400, { error: 'authorization_pending' }],
      [400, { error: 'slow_down' }],
      [400, { error: 'authorization_pending' }],
    )
    // The fourth poll finds no network, the fifth is approved.
    const approved = scripted([200, { access_token: 'at', expires_in: 60 }])
    let polls = 0
    const fetch: typeof config.fetch = async (input, init) =>
      ++polls <= 3
        ? config.fetch(input, init)
        : polls === 4
          ? Promise.reject(new TypeError('Network request failed'))
          : approved.config.fetch(input, init)
    const result = await waitForApproval(
      { ...config, fetch },
      code(),
      new AbortController().signal,
    )
    expect(result).toMatchObject({ kind: 'approved', tokens: { accessToken: 'at' } })
    expect(sleeps).toEqual([5000, 5000, 10_000, 10_000, 10_000])
  })

  test('stops when the screen goes away', async () => {
    const { config, calls } = scripted()
    const abort = new AbortController()
    abort.abort()
    expect(await waitForApproval(config, code(), abort.signal)).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('keeps the refresh token Clerk did not rotate, and hears a revoked grant', async () => {
    const { config, calls } = scripted(
      [200, { access_token: 'at2', expires_in: 86400 }],
      [400, { error: 'invalid_grant' }],
    )
    expect(await refreshClerkTokens(config, 'rt')).toEqual({
      kind: 'refreshed',
      tokens: { accessToken: 'at2', refreshToken: 'rt', expiresAt: 1_000_000 + 86_400_000 },
    })
    expect(calls[0].body.get('grant_type')).toBe('refresh_token')
    expect(await refreshClerkTokens(config, 'rt')).toEqual({ kind: 'signed-out' })
  })
})

describe('the swap for a Convex token', () => {
  const site = 'https://basic-ibex-235.convex.site'
  const swap = (
    reply: [number, unknown, Record<string, string>?],
    tv: { name: string } | { tvKey: string } = { tvKey: 'gtv_key' },
  ) => {
    const { config, calls } = scripted(reply)
    return {
      calls,
      result: exchangeForConvexToken(
        { convexSiteUrl: site, fetch: config.fetch, now: config.now },
        'clerk_at',
        tv,
      ),
    }
  }

  test('sends the Clerk token as a bearer token', async () => {
    const { calls, result } = swap([
      200,
      { access_token: 'cvx', token_type: 'Bearer', expires_in: 3600 },
    ])
    expect(await result).toEqual({
      kind: 'token',
      token: 'cvx',
      expiresAt: 1_000_000 + 3_600_000,
      tvKey: null,
    })
    expect(calls[0].url).toBe(`${site}/tv/v1/token`)
    expect(calls[0].headers.get('authorization')).toBe('Bearer clerk_at')
  })

  test('names a new TV, and reads the key it is handed once (APP-1006)', async () => {
    const bodies: unknown[] = []
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({ access_token: 'cvx', expires_in: 60, tv_key: 'gtv_new' })
    }
    const config = { convexSiteUrl: site, fetch, now: () => 0 }
    expect(
      await exchangeForConvexToken(config, 'clerk_at', { name: 'Woonkamer' }),
    ).toMatchObject({ kind: 'token', tvKey: 'gtv_new' })
    await exchangeForConvexToken(config, 'clerk_at', { tvKey: 'gtv_new' })
    expect(bodies).toEqual([{ name: 'Woonkamer' }, { tv_key: 'gtv_new' }])
  })

  test('reads a refusal', async () => {
    expect(await swap([401, { error: 'invalid_token' }]).result).toEqual({
      kind: 'invalid-token',
    })
    expect(await swap([401, { error: 'revoked' }]).result).toEqual({
      kind: 'revoked',
    })
    expect(await swap([403, { error: 'no_account' }]).result).toEqual({
      kind: 'no-account',
    })
    expect(await swap([403, { error: 'too_many_tvs' }]).result).toEqual({
      kind: 'too-many-tvs',
    })
    expect(
      await swap([429, { error: 'rate_limited' }, { 'retry-after': '12' }]).result,
    ).toEqual({ kind: 'retry-later', retryAfterMs: 12_000 })
  })

  test('only a 403 that says no_account signs the TV out', async () => {
    expect(await swap([403, { error: 'forbidden' }]).result).toEqual({
      kind: 'retry-later',
      retryAfterMs: 30_000,
    })
    expect(await swap([500, {}]).result).toEqual({
      kind: 'retry-later',
      retryAfterMs: 30_000,
    })
  })
})
