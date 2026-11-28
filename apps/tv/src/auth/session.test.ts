import { describe, expect, test } from 'vitest'
import type { ClerkTokens } from './deviceGrant'
import { readStoredSession, type SessionStore, type StoredSession, TvSession } from './session'

const HOUR = 3_600_000
const SITE = 'https://dev.convex.site'
const ISSUER = 'https://clerk.example'

/** A status and body, or one that answers later. */
type Reply = [number, unknown] | (() => Promise<[number, unknown]>)

/**
 * A TV with a scripted Clerk and Convex, a clock and an in-memory keychain.
 * `onSleep` runs at each wait, with the waits so far; the clock moves on.
 */
function tv(
  stored: ClerkTokens | null,
  routes: Record<string, Reply[]>,
  onSleep: (sleeps: number[]) => void | Promise<void> = () => {},
  store: Partial<SessionStore> = {},
  storedKey: string | null = 'gtv_key',
) {
  let clock = 10_000_000
  let saved: StoredSession | null = stored && { tokens: stored, tvKey: storedKey }
  const requests: string[] = []
  /** What each swap sent as its body. */
  const swaps: unknown[] = []
  const sleeps: number[] = []
  const session = new TvSession({
    convexSiteUrl: SITE,
    store: {
      load: async () => saved,
      save: async (session) => {
        saved = session
      },
      clear: async () => {
        saved = null
      },
      ...store,
    },
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += ms
      if (sleeps.length > 50) throw new Error('retried forever')
      await onSleep(sleeps)
    },
    grant: {
      clerkIssuer: ISSUER,
      clientId: 'tv_client',
      now: () => clock,
      fetch: async (input, init) => {
        const url = String(input)
        const path = url.replace(ISSUER, 'clerk:').replace(SITE, 'convex:')
        const body = new URLSearchParams(String(init?.body ?? ''))
        requests.push(
          path === 'clerk:/oauth/token'
            ? `${path} ${body.get('grant_type')}`
            : path === 'clerk:/oauth/token/revoke'
              ? `${path} ${body.get('token')}`
              : path,
        )
        if (path === 'convex:/tv/v1/token') swaps.push(JSON.parse(String(init?.body)))
        const next = routes[path]?.shift()
        if (!next) throw new TypeError('Network request failed')
        const [status, json] = typeof next === 'function' ? await next() : next
        return new Response(JSON.stringify(json), { status })
      },
    },
  })
  return {
    session,
    requests,
    sleeps,
    routes,
    swaps,
    /** The keychain item as one object: the token fields and the TV key. */
    saved: () => saved && { ...saved.tokens, tvKey: saved.tvKey },
    tick: (ms: number) => (clock += ms),
    now: () => clock,
  }
}

const tokens = (expiresAt: number, refreshToken: string | null = 'rt'): ClerkTokens => ({
  accessToken: 'at',
  refreshToken,
  expiresAt,
})
const convexToken = (token = 'cvx', tvKey?: string): Reply => [
  200,
  { access_token: token, token_type: 'Bearer', expires_in: 3600, tv_key: tvKey },
]
/** The first swap's answer: a token and the new TV's key. */
const firstSwap = (token = 'cvx') => convexToken(token, 'gtv_new')

describe('signing in', () => {
  test('keeps the tokens and the TV key once Convex accepts them', async () => {
    const t = tv(null, { 'convex:/tv/v1/token': [firstSwap()] })
    await t.session.restore()
    expect(t.session.status).toBe('signed-out')
    expect(await t.session.signIn(tokens(t.now() + 24 * HOUR), 'Woonkamer')).toBe('signed-in')
    expect(t.session.status).toBe('signed-in')
    expect(t.saved()).toMatchObject({ accessToken: 'at', tvKey: 'gtv_new' })
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.requests).toEqual(['convex:/tv/v1/token'])
    // The first swap names the TV; the key goes on every later one.
    t.tick(HOUR)
    t.routes['convex:/tv/v1/token'] = [convexToken('later')]
    expect(await t.session.convexToken(false)).toBe('later')
    expect(t.swaps).toEqual([{ name: 'Woonkamer' }, { tv_key: 'gtv_new' }])
  })

  test('ten TVs signed in already: nothing kept, the grant revoked', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [[403, { error: 'too_many_tvs' }]],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('too-many-tvs')
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    expect(t.requests).toContain('clerk:/oauth/token/revoke rt')
  })

  test('a swap that hands out no key is not a sign-in', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [convexToken()],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('failed')
    expect(t.saved()).toBeNull()
  })

  test('someone without a Gather account: nothing kept, the grant revoked', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [[403, { error: 'no_account' }]],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('no-account')
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    expect(t.requests).toContain('clerk:/oauth/token/revoke rt')
  })

  test('Convex busy right after the phone confirmed: tries again', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [[429, { error: 'rate_limited' }], firstSwap()],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('signed-in')
    expect(t.sleeps).toHaveLength(1)
  })

  test('Convex never answers: nothing kept, the grant revoked', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [[503, { error: 'not_configured' }]],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('failed')
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    expect(t.requests).toContain('clerk:/oauth/token/revoke rt')
  })

  test('the keychain refuses: signed out, the grant revoked', async () => {
    const t = tv(
      null,
      {
        'convex:/tv/v1/token': [firstSwap()],
        'clerk:/oauth/token/revoke': [[200, {}]],
      },
      undefined,
      {
        save: async () => {
          throw new Error('keychain locked')
        },
      },
    )
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('failed')
    expect(t.session.status).toBe('signed-out')
    expect(await t.session.convexToken(false)).toBeNull()
    expect(t.requests).toContain('clerk:/oauth/token/revoke rt')
  })
})

describe('staying signed in', () => {
  test('swaps again when the Convex token runs out or Convex asks', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [convexToken('one'), convexToken('two'), convexToken('three')],
    })
    await t.session.restore()
    expect(t.session.status).toBe('signed-in')
    expect(await t.session.convexToken(false)).toBe('one')
    expect(await t.session.convexToken(false)).toBe('one')
    t.tick(HOUR - 30_000)
    expect(await t.session.convexToken(false)).toBe('two')
    expect(await t.session.convexToken(true)).toBe('three')
  })

  test('refreshes the Clerk token silently before it expires', async () => {
    const t = tv(tokens(10_000_000 + 30_000), {
      'clerk:/oauth/token': [[200, { access_token: 'at2', expires_in: 86400 }]],
      'convex:/tv/v1/token': [convexToken()],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.requests).toEqual(['clerk:/oauth/token refresh_token', 'convex:/tv/v1/token'])
    expect(t.saved()).toMatchObject({ accessToken: 'at2', refreshToken: 'rt' })
  })

  test('refreshes once when Convex refuses a Clerk token before its time', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [[401, { error: 'invalid_token' }], convexToken()],
      'clerk:/oauth/token': [[200, { access_token: 'at2', expires_in: 86400 }]],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.session.status).toBe('signed-in')
  })

  test('asks once for parallel requests', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [convexToken()],
    })
    await t.session.restore()
    const [a, b] = await Promise.all([
      t.session.convexToken(true),
      t.session.convexToken(true),
    ])
    expect([a, b]).toEqual(['cvx', 'cvx'])
    expect(t.requests).toEqual(['convex:/tv/v1/token'])
  })

  // Convex reads a null token as signed out and does not ask again, so the
  // TV waits for the network instead.
  test('offline: waits, backing off, until the network is back', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {}, (sleeps) => {
      if (sleeps.length === 3) t.routes['convex:/tv/v1/token'] = [convexToken()]
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.sleeps).toEqual([2_000, 4_000, 8_000])
    expect(t.session.status).toBe('signed-in')
    expect(t.saved()).not.toBeNull()
  })

  test('Convex rate-limits: waits as long as it asks', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [[429, { error: 'rate_limited' }], convexToken()],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.sleeps).toEqual([30_000])
  })

  test('Clerk down while refreshing: waits, still signed in', async () => {
    const t = tv(
      tokens(10_000_000 + 30_000),
      {
        'clerk:/oauth/token': [[502, {}], [200, { access_token: 'at2', expires_in: 86400 }]],
        'convex:/tv/v1/token': [convexToken()],
      },
    )
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.sleeps).toHaveLength(1)
    expect(t.session.status).toBe('signed-in')
  })

  test('signing out while waiting ends the wait with no token', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {}, async () => {
      await t.session.signOut()
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBeNull()
    expect(t.sleeps).toHaveLength(1)
    expect(t.session.status).toBe('signed-out')
  })

  test('a renewal from before a sign-out changes nothing after it', async () => {
    // A's swap answers "no account" only after B signed in.
    let release = () => {}
    const late = new Promise<void>((resolve) => {
      release = resolve
    })
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [
        async () => {
          await late
          return [403, { error: 'no_account' }]
        },
        firstSwap('b'),
      ],
    })
    await t.session.restore()
    const stale = t.session.convexToken(false)
    await t.session.signOut()
    expect(await t.session.signIn(tokens(t.now() + HOUR), 'Woonkamer')).toBe('signed-in')
    release()
    expect(await stale).toBeNull()
    expect(t.session.status).toBe('signed-in')
    expect(await t.session.convexToken(false)).toBe('b')
  })
})

describe('signed out', () => {
  test('when the TV was signed out on the phone or the web (APP-1006)', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [convexToken('one'), [401, { error: 'revoked' }]],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBe('one')
    // Convex said the TV stands for nobody; the swap it asks is refused.
    await t.session.recheck()
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    // No Clerk refresh first: the key is gone, not the Clerk token.
    expect(t.requests).toEqual([
      'convex:/tv/v1/token',
      'convex:/tv/v1/token',
      'clerk:/oauth/token/revoke rt',
    ])
  })

  test('a sign-in from before TV keys signs out on start', async () => {
    const t = tv(
      tokens(10_000_000 + 24 * HOUR),
      { 'clerk:/oauth/token/revoke': [[200, {}]] },
      undefined,
      {},
      null,
    )
    await t.session.restore()
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    expect(t.requests).toEqual(['clerk:/oauth/token/revoke rt'])
  })

  test('recheck does nothing when signed out', async () => {
    const t = tv(null, {})
    await t.session.restore()
    await t.session.recheck()
    expect(t.requests).toEqual([])
  })

  test('when the grant was revoked at Clerk', async () => {
    const t = tv(tokens(10_000_000 + 10_000), {
      'clerk:/oauth/token': [[400, { error: 'invalid_grant' }]],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBeNull()
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
  })

  test('when the account is gone from Gather', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'convex:/tv/v1/token': [[403, { error: 'no_account' }]],
    })
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBeNull()
    expect(t.session.status).toBe('signed-out')
  })

  test('Sign out forgets the tokens and revokes the refresh token', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    await t.session.signOut()
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
    expect(t.requests).toEqual(['clerk:/oauth/token/revoke rt'])
    expect(await t.session.convexToken(true)).toBeNull()
  })

  test('Sign out offline still forgets the tokens', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {})
    await t.session.restore()
    await t.session.signOut()
    expect(t.saved()).toBeNull()
  })
})

describe('the keychain item', () => {
  const at = { accessToken: 'at', refreshToken: 'rt', expiresAt: 1 }

  test('reads the tokens and the TV key', () => {
    expect(readStoredSession(JSON.stringify({ ...at, tvKey: 'gtv_key' }))).toEqual({
      tokens: at,
      tvKey: 'gtv_key',
    })
  })

  test('one from before TV keys has none', () => {
    expect(readStoredSession(JSON.stringify(at))).toEqual({ tokens: at, tvKey: null })
  })

  test('anything else is no session', () => {
    for (const raw of [null, '', 'not json', '{}', JSON.stringify({ accessToken: 1 })])
      expect(readStoredSession(raw)).toBeNull()
  })
})
