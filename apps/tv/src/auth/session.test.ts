import { describe, expect, test } from 'vitest'
import type { ClerkTokens } from './deviceGrant'
import { type SessionStore, TvSession } from './session'

const HOUR = 3_600_000
const SITE = 'https://dev.convex.site'
const ISSUER = 'https://clerk.example'

type Reply = [number, unknown]

/** A TV with a scripted Clerk and Convex, a clock and an in-memory keychain. */
function tv(stored: ClerkTokens | null, routes: Record<string, Reply[]>) {
  let clock = 10_000_000
  let saved = stored
  const requests: string[] = []
  const store: SessionStore = {
    load: async () => saved,
    save: async (tokens) => {
      saved = tokens
    },
    clear: async () => {
      saved = null
    },
  }
  const session = new TvSession({
    convexSiteUrl: SITE,
    store,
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
        const reply = routes[path]?.shift()
        if (!reply) throw new TypeError('Network request failed')
        return new Response(JSON.stringify(reply[1]), { status: reply[0] })
      },
    },
  })
  return {
    session,
    requests,
    saved: () => saved,
    tick: (ms: number) => (clock += ms),
    now: () => clock,
  }
}

const tokens = (expiresAt: number, refreshToken: string | null = 'rt'): ClerkTokens => ({
  accessToken: 'at',
  refreshToken,
  expiresAt,
})
const convexToken = (token = 'cvx'): Reply => [
  200,
  { access_token: token, token_type: 'Bearer', expires_in: 3600 },
]

describe('signing in', () => {
  test('keeps the tokens once Convex accepts them', async () => {
    const t = tv(null, { 'convex:/tv/v1/token': [convexToken()] })
    await t.session.restore()
    expect(t.session.status).toBe('signed-out')
    expect(await t.session.signIn(tokens(t.now() + 24 * HOUR))).toBe('signed-in')
    expect(t.session.status).toBe('signed-in')
    expect(t.saved()).toMatchObject({ accessToken: 'at' })
    expect(await t.session.convexToken(false)).toBe('cvx')
    expect(t.requests).toEqual(['convex:/tv/v1/token'])
  })

  test('someone without a Gather account: nothing kept, the grant revoked', async () => {
    const t = tv(null, {
      'convex:/tv/v1/token': [[403, { error: 'no_account' }]],
      'clerk:/oauth/token/revoke': [[200, {}]],
    })
    await t.session.restore()
    expect(await t.session.signIn(tokens(t.now() + HOUR))).toBe('no-account')
    expect(t.session.status).toBe('signed-out')
    expect(t.saved()).toBeNull()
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

  test('offline: no token, still signed in', async () => {
    const t = tv(tokens(10_000_000 + 24 * HOUR), {})
    await t.session.restore()
    expect(await t.session.convexToken(false)).toBeNull()
    expect(t.session.status).toBe('signed-in')
    expect(t.saved()).not.toBeNull()
  })
})

describe('signed out', () => {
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
