/**
 * Gather TV's sign-in at the Convex boundary (APP-644, ADR-0053): which Clerk
 * tokens `POST /tv/v1/token` swaps, what the token it signs says, and that a
 * TV identity only ever reads.
 */
import rateLimiter from '@convex-dev/rate-limiter/test'
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JSONWebKeySet,
  type JWTPayload,
  errors as joseErrors,
  jwtVerify,
  SignJWT,
} from 'jose'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api, internal } from './_generated/api'
import {
  CONNECTED_APP_READ_ONLY,
  CONNECTED_APP_REFUSED,
  connectedAppScopes,
} from './lib/connectedApps'
import {
  TV_AUDIENCE,
  TV_TOKEN_MAX_SECONDS,
  tvTokenLifetime,
  verifyDeviceToken,
} from './lib/tvAuth'

const CLERK = 'https://clerk.tv-test.example'
const DEPLOYMENT = 'https://tv-test-123.convex.cloud'
const TV_CLIENT = 'tv_client_123'
const person = { subject: 'user_tv_ada', name: 'Ada', email: 'ada@example.com' }

let clerkKey: CryptoKey
let otherKey: CryptoKey
let clerkJwks: JSONWebKeySet

beforeAll(async () => {
  const clerk = await generateKeyPair('RS256', { extractable: true })
  clerkKey = clerk.privateKey
  clerkJwks = {
    keys: [{ ...(await exportJWK(clerk.publicKey)), kid: 'clerk', alg: 'RS256' }],
  }
  otherKey = (await generateKeyPair('RS256')).privateKey
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const now = () => Math.floor(Date.now() / 1000)

/** A Clerk OAuth access token as the device grant returns one. */
function clerkToken(
  claims: JWTPayload = {},
  options: {
    typ?: string
    key?: CryptoKey
    alg?: string
    exp?: number
    issuer?: string
  } = {},
) {
  return new SignJWT({
    client_id: TV_CLIENT,
    scope: 'openid profile gather:read',
    ...claims,
  })
    .setProtectedHeader({
      alg: options.alg ?? 'RS256',
      kid: 'clerk',
      typ: options.typ ?? 'at+jwt',
    })
    .setIssuer(options.issuer ?? CLERK)
    .setSubject(typeof claims.sub === 'string' ? claims.sub : person.subject)
    .setIssuedAt()
    .setExpirationTime(options.exp ?? now() + 24 * 3600)
    .sign(options.key ?? clerkKey)
}

const verify = (token: string) =>
  verifyDeviceToken(token, {
    issuer: CLERK,
    clientId: TV_CLIENT,
    keys: createLocalJWKSet(clerkJwks),
  })

describe('which Clerk tokens the TV may swap', () => {
  test('the device-grant access token of the TV client', async () => {
    const result = await verify(await clerkToken())
    expect(result).toMatchObject({
      ok: true,
      subject: person.subject,
      clientId: TV_CLIENT,
    })
  })

  test('never the id_token: its typ is JWT and it names no client_id', async () => {
    const idToken = await new SignJWT({ aud: [TV_CLIENT] })
      .setProtectedHeader({ alg: 'RS256', kid: 'clerk', typ: 'JWT' })
      .setIssuer(CLERK)
      .setSubject(person.subject)
      .setIssuedAt()
      .setExpirationTime(now() + 3600)
      .sign(clerkKey)
    expect(await verify(idToken)).toEqual({ ok: false, refusal: 'invalid-token' })
    // Even with typ forged to at+jwt, it has an audience and no TV client.
    const forged = await clerkToken({ client_id: undefined, aud: [TV_CLIENT] })
    expect(await verify(forged)).toEqual({ ok: false, refusal: 'invalid-token' })
    const noClient = await clerkToken({ client_id: undefined })
    expect(await verify(noClient)).toEqual({ ok: false, refusal: 'wrong-client' })
  })

  test('not another OAuth app on the shared Clerk instance', async () => {
    expect(await verify(await clerkToken({ client_id: 'foundry_mcp' }))).toEqual({
      ok: false,
      refusal: 'wrong-client',
    })
  })

  test('not one issued for a resource: a device-grant token has no audience', async () => {
    for (const aud of ['https://foundry.example/mcp', ['convex'], TV_CLIENT])
      expect(await verify(await clerkToken({ aud }))).toEqual({
        ok: false,
        refusal: 'invalid-token',
      })
  })

  test("Clerk's keys unreadable is an outage, not a bad token", async () => {
    const outage = verifyDeviceToken(await clerkToken(), {
      issuer: CLERK,
      clientId: TV_CLIENT,
      keys: async () => {
        throw new joseErrors.JOSEError(
          'Expected 200 OK from the JSON Web Key Set HTTP response',
        )
      },
    })
    await expect(outage).rejects.toThrow('Expected 200 OK')
  })

  test('not without gather:read', async () => {
    expect(
      await verify(await clerkToken({ scope: 'openid profile email' })),
    ).toEqual({ ok: false, refusal: 'no-gather-scope' })
  })

  test('not expired, not signed by another key, not another algorithm', async () => {
    expect(await verify(await clerkToken({}, { exp: now() - 60 }))).toMatchObject({
      ok: false,
    })
    expect(await verify(await clerkToken({}, { key: otherKey }))).toMatchObject({
      ok: false,
    })
    const hs = await new SignJWT({ client_id: TV_CLIENT, scope: 'gather:read' })
      .setProtectedHeader({ alg: 'HS256', kid: 'clerk', typ: 'at+jwt' })
      .setIssuer(CLERK)
      .setSubject(person.subject)
      .setExpirationTime(now() + 3600)
      .sign(new TextEncoder().encode('a shared secret of thirty-two bytes!'))
    expect(await verify(hs)).toEqual({ ok: false, refusal: 'invalid-token' })
  })

  test('not from another issuer', async () => {
    const elsewhere = await new SignJWT({ client_id: TV_CLIENT, scope: 'gather:read' })
      .setProtectedHeader({ alg: 'RS256', kid: 'clerk', typ: 'at+jwt' })
      .setIssuer('https://clerk.elsewhere.example')
      .setSubject(person.subject)
      .setExpirationTime(now() + 3600)
      .sign(clerkKey)
    expect(await verify(elsewhere)).toEqual({ ok: false, refusal: 'invalid-token' })
  })

  test('a TV token lives an hour at most, and never past the Clerk token', () => {
    const nowMs = 1_000_000_000_000
    expect(tvTokenLifetime(nowMs / 1000 + 24 * 3600, nowMs)).toBe(
      TV_TOKEN_MAX_SECONDS,
    )
    expect(tvTokenLifetime(nowMs / 1000 + 600, nowMs)).toBe(600)
    expect(tvTokenLifetime(nowMs / 1000 - 5, nowMs)).toBeLessThan(1)
  })
})

async function seed() {
  vi.stubEnv('CONVEX_CLOUD_URL', DEPLOYMENT)
  const t = testConvex()
  rateLimiter.register(t)
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      clerkId: person.subject,
      name: person.name,
      email: person.email,
    })
    const groupId = await seedGroup(ctx, { name: 'Home', slug: 'tv-home' })
    await seedMember(ctx, groupId, userId, 'admin')
    const listId = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Groceries',
      provider: 'local',
      order: 0,
    })
    // The TV the identities below stand for (APP-1006).
    const grantId = await ctx.db.insert('tvGrants', {
      userId,
      keyHash: 'seeded-tv',
      name: 'Woonkamer',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
    })
    return { userId, groupId, listId, grantId }
  })
  return { t, ...ids }
}

type Grant =
  | { kind: 'new'; keyHash: string; name: string }
  | { kind: 'existing'; keyHash: string }

const mintArgs = (
  grant: Grant = { kind: 'new', keyHash: 'new-tv', name: 'Woonkamer' },
) => ({
  subject: person.subject,
  clientId: TV_CLIENT,
  clerkExpiresAt: now() + 24 * 3600,
  grant,
})
const existing = (keyHash = 'seeded-tv'): Grant => ({ kind: 'existing', keyHash })

describe('the token Convex signs for the TV', () => {
  test('says gather-tv, the person, the TV client and gather:read only', async () => {
    const { t } = await seed()
    const answer = await t.mutation(internal.tvAuth.mint, mintArgs())
    if (!answer.ok) throw new Error(answer.reason)
    expect(answer.expiresIn).toBe(TV_TOKEN_MAX_SECONDS)
    const { payload, protectedHeader } = await jwtVerify(
      answer.token,
      createLocalJWKSet((await t.jwks()) as never),
      { issuer: DEPLOYMENT, audience: TV_AUDIENCE },
    )
    expect(protectedHeader.alg).toBe('ES256')
    expect(payload).toMatchObject({
      sub: person.subject,
      client_id: TV_CLIENT,
      scope: 'gather:read',
    })
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(TV_TOKEN_MAX_SECONDS)
    // It names the new TV's row, which keeps the hash and the name.
    const row = await t.run((ctx) =>
      ctx.db
        .query('tvGrants')
        .withIndex('by_key_hash', (q) => q.eq('keyHash', 'new-tv'))
        .first(),
    )
    expect(row).toMatchObject({ name: 'Woonkamer' })
    expect(payload.grant).toBe(row?._id)
  })

  test('a TV that sends its key back keeps its row', async () => {
    const { t, grantId } = await seed()
    const answer = await t.mutation(internal.tvAuth.mint, mintArgs(existing()))
    if (!answer.ok) throw new Error(answer.reason)
    const { payload } = await jwtVerify(
      answer.token,
      createLocalJWKSet((await t.jwks()) as never),
      { issuer: DEPLOYMENT, audience: TV_AUDIENCE },
    )
    expect(payload.grant).toBe(grantId)
    expect(await t.run((ctx) => ctx.db.query('tvGrants').collect())).toHaveLength(1)
  })

  test("a signed-out TV, or somebody else's key, is revoked", async () => {
    const { t, grantId } = await seed()
    expect(
      await t.mutation(internal.tvAuth.mint, mintArgs(existing('no-such-key'))),
    ).toEqual({ ok: false, reason: 'revoked' })
    await t.run(async (ctx) => {
      const other = await ctx.db.insert('users', {
        clerkId: 'user_tv_bob',
        name: 'Bob',
        email: 'bob@example.com',
      })
      await ctx.db.patch(grantId, { userId: other })
    })
    expect(await t.mutation(internal.tvAuth.mint, mintArgs(existing()))).toEqual({
      ok: false,
      reason: 'revoked',
    })
  })

  test('ten TVs at most; the eleventh is refused and nothing is added', async () => {
    const { t } = await seed()
    for (let i = 1; i < 10; i++)
      expect(
        await t.mutation(
          internal.tvAuth.mint,
          mintArgs({ kind: 'new', keyHash: `tv-${i}`, name: '' }),
        ),
      ).toMatchObject({ ok: true })
    expect(
      await t.mutation(
        internal.tvAuth.mint,
        mintArgs({ kind: 'new', keyHash: 'tv-11', name: 'Keuken' }),
      ),
    ).toEqual({ ok: false, reason: 'too-many-tvs' })
    const rows = await t.run((ctx) => ctx.db.query('tvGrants').collect())
    expect(rows).toHaveLength(10)
    // One that sent no name is called Apple TV.
    expect(rows.filter((row) => row.name === 'Apple TV')).toHaveLength(9)
    // A TV already signed in still swaps.
    expect(await t.mutation(internal.tvAuth.mint, mintArgs(existing()))).toMatchObject({
      ok: true,
    })
  })

  test('the last swap is written at most every ten minutes', async () => {
    const { t, grantId } = await seed()
    const long = Date.now() - 11 * 60_000
    const recent = Date.now() - 60_000
    await t.run((ctx) => ctx.db.patch(grantId, { lastSeenAt: recent }))
    await t.mutation(internal.tvAuth.mint, mintArgs(existing()))
    expect((await t.run((ctx) => ctx.db.get(grantId)))?.lastSeenAt).toBe(recent)
    await t.run((ctx) => ctx.db.patch(grantId, { lastSeenAt: long }))
    await t.mutation(internal.tvAuth.mint, mintArgs(existing()))
    expect((await t.run((ctx) => ctx.db.get(grantId)))?.lastSeenAt).toBeGreaterThan(
      recent,
    )
  })

  test('not before the Clerk token runs out', async () => {
    const { t } = await seed()
    const answer = await t.mutation(internal.tvAuth.mint, {
      ...mintArgs(),
      clerkExpiresAt: now() + 120,
    })
    expect(answer).toMatchObject({ ok: true })
    if (answer.ok) expect(answer.expiresIn).toBeLessThanOrEqual(120)
  })

  test('not for someone without a Gather account, or whose account is going', async () => {
    const { t, userId } = await seed()
    expect(
      await t.mutation(internal.tvAuth.mint, { ...mintArgs(), subject: 'user_none' }),
    ).toEqual({ ok: false, reason: 'no-account' })
    await t.run((ctx) => ctx.db.patch(userId, { deletedAt: Date.now() }))
    expect(await t.mutation(internal.tvAuth.mint, mintArgs())).toEqual({
      ok: false,
      reason: 'no-account',
    })
  })

  test('a Clerk token in its last second is expired, not a missing account', async () => {
    const { t } = await seed()
    expect(
      await t.mutation(internal.tvAuth.mint, { ...mintArgs(), clerkExpiresAt: now() }),
    ).toEqual({ ok: false, reason: 'expired' })
  })

  test('not more than thirty an hour for one person', async () => {
    const { t } = await seed()
    for (let i = 0; i < 30; i++)
      expect(
        await t.mutation(internal.tvAuth.mint, mintArgs(existing())),
      ).toMatchObject({
        ok: true,
      })
    expect(await t.mutation(internal.tvAuth.mint, mintArgs(existing()))).toMatchObject({
      ok: false,
      reason: 'rate-limited',
    })
  })
})

const firstPage = {
  groupSlug: 'tv-home',
  paginationOpts: { numItems: 50, cursor: null },
}

describe('a TV identity only reads', () => {
  // What Convex hands a function for a token tvAuth.mint signed. Even forged
  // claims (gather:write, no client_id) do not make it write.
  let grant = ''
  const tv = (claims: Record<string, unknown> = {}) => ({
    ...person,
    issuer: DEPLOYMENT,
    client_id: TV_CLIENT,
    scope: 'gather:read',
    grant,
    ...claims,
  })
  const seedTv = async () => {
    const seeded = await seed()
    grant = seeded.grantId
    return seeded
  }

  test('reads the household', async () => {
    const { t } = await seedTv()
    expect(
      await t.withIdentity(tv()).query(api.notes.listPage, firstPage),
    ).toMatchObject({ page: [] })
  })

  test('stands for nobody once the TV is signed out (APP-1006)', async () => {
    const { t, grantId } = await seedTv()
    expect(await t.withIdentity(tv()).query(api.users.me, {})).toMatchObject({
      name: person.name,
    })
    await t.run((ctx) => ctx.db.delete(grantId))
    expect(await t.withIdentity(tv()).query(api.users.me, {})).toBeNull()
    await expect(
      t.withIdentity(tv()).query(api.notes.listPage, firstPage),
    ).rejects.toThrow('Not authenticated')
  })

  test("a token naming no row, a bad one, or another person's, stands for nobody", async () => {
    const { t, grantId } = await seedTv()
    for (const claims of [
      { grant: undefined },
      { grant: 'not-an-id' },
      { subject: 'user_tv_bob' },
    ])
      expect(await t.withIdentity(tv(claims)).query(api.users.me, {})).toBeNull()
    // The row exists, so only the subject was wrong.
    expect(await t.run((ctx) => ctx.db.get(grantId))).not.toBeNull()
  })

  test('is refused on a mutation, whatever scope or client it claims', async () => {
    const { t } = await seedTv()
    for (const claims of [
      {},
      { scope: 'gather:read gather:write' },
      { client_id: undefined },
      { client_id: undefined, scope: undefined },
    ])
      await expect(
        t.withIdentity(tv(claims)).mutation(api.notes.create, {
          groupSlug: 'tv-home',
          title: 'x',
          body: 'y',
        }),
      ).rejects.toThrow(CONNECTED_APP_READ_ONLY)
  })

  test('cannot run an action, which could write', async () => {
    const { t, listId } = await seedTv()
    await expect(
      t
        .withIdentity(tv())
        .action(api.taskLists.getTasks, { groupSlug: 'tv-home', listId }),
    ).rejects.toThrow(CONNECTED_APP_READ_ONLY)
  })

  test('never reaches administration', async () => {
    const { t } = await seedTv()
    await expect(
      t.withIdentity(tv()).query(api.groups.inviteCode, { slug: 'tv-home' }),
    ).rejects.toThrow(CONNECTED_APP_REFUSED)
  })

  test('the app session token of the same person still writes', async () => {
    const { t } = await seed()
    expect(connectedAppScopes({ ...person, tokenIdentifier: 'x', issuer: CLERK })).toBe(
      null,
    )
    await t.withIdentity(person).mutation(api.notes.create, {
      groupSlug: 'tv-home',
      title: 'x',
      body: 'y',
    })
  })
})

describe('auth.config.ts', () => {
  async function providers(env: Record<string, string>) {
    vi.resetModules()
    vi.stubEnv('CLERK_JWT_ISSUER_DOMAIN', `${CLERK}/`)
    vi.stubEnv('MCP_RESOURCE_URLS', 'https://gather.example/mcp')
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    const config = (await import('./auth.config')).default
    return config.providers as Array<Record<string, unknown>>
  }

  test('every provider names an audience', async () => {
    for (const provider of await providers({ CONVEX_CLOUD_URL: `${DEPLOYMENT}/` }))
      expect(provider.applicationID).toEqual(expect.any(String))
  })

  test('trusts the TV token by this deployment and audience gather-tv only', async () => {
    const list = await providers({ CONVEX_CLOUD_URL: `${DEPLOYMENT}/` })
    expect(list.map((provider) => provider.applicationID)).toEqual([
      'convex',
      'https://gather.example/mcp',
      TV_AUDIENCE,
    ])
    expect(list.find((p) => p.applicationID === TV_AUDIENCE)).toEqual({
      type: 'customJwt',
      issuer: DEPLOYMENT,
      jwks: `${DEPLOYMENT}/.well-known/jwks.json`,
      algorithm: 'ES256',
      applicationID: 'gather-tv',
    })
  })

  test('never trusts Clerk tokens addressed to the TV client (its id_token)', async () => {
    vi.stubEnv('TV_CLERK_CLIENT_ID', TV_CLIENT)
    const list = await providers({ CONVEX_CLOUD_URL: DEPLOYMENT })
    expect(list.map((provider) => provider.applicationID)).not.toContain(TV_CLIENT)
    // And nothing but the deployment's own TV provider answers to gather-tv.
    expect(
      list.filter((p) => p.applicationID === TV_AUDIENCE).map((p) => p.issuer),
    ).toEqual([DEPLOYMENT])
  })
})

describe('POST /tv/v1/token', () => {
  /**
   * `jwks`: what Clerk's JWKS endpoint answers. jose caches the keys per
   * issuer, so a test with other keys needs its own issuer.
   */
  function configure(
    jwks: () => Response = () => Response.json(clerkJwks),
    issuer = CLERK,
  ) {
    vi.stubEnv('CLERK_JWT_ISSUER_DOMAIN', `${issuer}/`)
    vi.stubEnv('TV_CLERK_CLIENT_ID', TV_CLIENT)
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input) ===
      `${issuer}/.well-known/jwks.json`
        ? Promise.resolve(jwks())
        : realFetch(input, init),
    )
  }
  const swap = (
    t: Awaited<ReturnType<typeof seed>>['t'],
    authorization?: string,
    body: unknown = { name: 'Woonkamer' },
  ) =>
    t.fetch('/tv/v1/token', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
      // null: no body at all, as a TV from before keys sends.
      body: body === null ? undefined : JSON.stringify(body),
    })

  test('answers not_configured until the TV client is set', async () => {
    const { t } = await seed()
    const response = await swap(t, `Bearer ${await clerkToken()}`)
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'not_configured' })
  })

  test('swaps the device-grant token for a read-only TV token', async () => {
    const { t } = await seed()
    configure()
    const response = await swap(t, `Bearer ${await clerkToken()}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json()
    expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 })
    const { payload } = await jwtVerify(
      body.access_token,
      createLocalJWKSet((await t.jwks()) as never),
      { issuer: DEPLOYMENT, audience: TV_AUDIENCE },
    )
    expect(payload.scope).toBe('gather:read')
  })

  test('hands a new TV its key once, and takes it back on the next swap', async () => {
    const { t } = await seed()
    configure()
    const token = `Bearer ${await clerkToken()}`
    const first = await (await swap(t, token, { name: '  Woonkamer\n' })).json()
    expect(first.tv_key).toMatch(/^gtv_[0-9a-f]{64}$/)
    const rows = await t.run((ctx) => ctx.db.query('tvGrants').collect())
    const added = rows.find((row) => row.keyHash !== 'seeded-tv')
    // Only the hash is kept, and the name as the list shows it.
    expect(added).toMatchObject({ name: 'Woonkamer' })
    expect(JSON.stringify(rows)).not.toContain(first.tv_key)

    const again = await swap(t, token, { tv_key: first.tv_key })
    expect(again.status).toBe(200)
    const body = await again.json()
    expect(body.tv_key).toBeUndefined()
    const { payload } = await jwtVerify(
      body.access_token,
      createLocalJWKSet((await t.jwks()) as never),
      { issuer: DEPLOYMENT, audience: TV_AUDIENCE },
    )
    expect(payload.grant).toBe(added?._id)
  })

  test('answers revoked for a signed-out TV, a bad key, and a TV from before keys', async () => {
    const { t } = await seed()
    configure()
    const token = `Bearer ${await clerkToken()}`
    const { tv_key: key } = await (await swap(t, token)).json()
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query('tvGrants').collect())
        await ctx.db.delete(row._id)
    })
    for (const body of [
      { tv_key: key },
      { tv_key: 'gtv_short' },
      { tv_key: key, name: 'Woonkamer' },
      null,
      {},
      'not json',
    ]) {
      const response = await swap(t, token, body)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'revoked' })
    }
  })

  test('answers too_many_tvs for an eleventh TV', async () => {
    const { t } = await seed()
    configure()
    const token = `Bearer ${await clerkToken()}`
    for (let i = 1; i < 10; i++) expect((await swap(t, token)).status).toBe(200)
    const response = await swap(t, token)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'too_many_tvs' })
  })

  test('refuses no token, the id_token and another client the same way', async () => {
    const { t } = await seed()
    configure()
    const idToken = await clerkToken({ client_id: undefined }, { typ: 'JWT' })
    for (const authorization of [
      undefined,
      'Basic abc',
      `Bearer ${idToken}`,
      `Bearer ${await clerkToken({ client_id: 'foundry_mcp' })}`,
      `Bearer ${await clerkToken({ scope: 'openid' })}`,
    ]) {
      const response = await swap(t, authorization)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'invalid_token' })
    }
  })

  test('answers no_account for someone who never opened Gather', async () => {
    const { t } = await seed()
    configure()
    const response = await swap(
      t,
      `Bearer ${await clerkToken({ sub: 'user_stranger' })}`,
    )
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'no_account' })
  })

  test('answers no_account once the account is being deleted', async () => {
    const { t, userId } = await seed()
    configure()
    await t.run((ctx) => ctx.db.patch(userId, { deletedAt: Date.now() }))
    const response = await swap(t, `Bearer ${await clerkToken()}`)
    expect(response.status).toBe(403)
  })

  test('answers rate_limited with Retry-After past thirty an hour', async () => {
    const { t } = await seed()
    configure()
    const token = `Bearer ${await clerkToken()}`
    const { tv_key: key } = await (await swap(t, token)).json()
    for (let i = 1; i < 30; i++)
      expect((await swap(t, token, { tv_key: key })).status).toBe(200)
    const response = await swap(t, token, { tv_key: key })
    expect(response.status).toBe(429)
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await response.json()).toEqual({ error: 'rate_limited' })
  })

  // A 401 would make the TV sign out and revoke its grant.
  test("never answers invalid_token when Clerk's keys cannot be read", async () => {
    const { t } = await seed()
    const down = 'https://clerk-down.tv-test.example'
    configure(() => new Response('upstream down', { status: 503 }), down)
    const response = await swap(t, `Bearer ${await clerkToken({}, { issuer: down })}`)
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await response.json()).toEqual({ error: 'unavailable' })
  })

  test('answers 500 unavailable, logged once, when signing throws', async () => {
    // No rate limiter component registered, so mint throws mid-swap.
    vi.stubEnv('CONVEX_CLOUD_URL', DEPLOYMENT)
    const t = testConvex()
    await t.run((ctx) =>
      ctx.db.insert('users', {
        clerkId: person.subject,
        name: person.name,
        email: person.email,
      }),
    )
    configure()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const response = await swap(t, `Bearer ${await clerkToken()}`)
      expect(response.status).toBe(500)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.get('retry-after')).toBe('30')
      expect(await response.json()).toEqual({ error: 'unavailable' })
      const unexpected = logged.mock.calls.filter(
        ([message]) => message === 'tv token: unexpected error',
      )
      expect(unexpected).toHaveLength(1)
    } finally {
      logged.mockRestore()
    }
  })
})

/**
 * "A new TV signed in to your account" (APP-1008, ADR-0053 § Device-code
 * phishing), asserted at Expo's door: what `sendPush` posts.
 */
describe('the push when a new TV signs in', () => {
  async function withPhones(locales: readonly ('en' | 'nl')[]) {
    const seeded = await seed()
    await seeded.t.run(async (ctx) => {
      for (const [index, locale] of locales.entries())
        await ctx.db.insert('pushDevices', {
          userId: seeded.userId,
          token: `ExponentPushToken[phone-${index}]`,
          platform: 'ios',
          locale,
          updatedAt: Date.now(),
        })
    })
    const sent: { to: string; title: string; body: string; data: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body))
        if (!url.endsWith('/push/send')) return Response.json({ data: {} })
        sent.push(...body)
        return Response.json({
          data: body.map((_: unknown, i: number) => ({ status: 'ok', id: `t${i}` })),
        })
      }),
    )
    const drain = () => seeded.t.finishAllScheduledFunctions(vi.runAllTimers)
    return { ...seeded, sent, drain }
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  test('reaches every phone, in its Language, naming the TV and opening Devices', async () => {
    const { t, sent, drain } = await withPhones(['en', 'nl'])
    await t.mutation(
      internal.tvAuth.mint,
      mintArgs({ kind: 'new', keyHash: 'kitchen-tv', name: 'Keuken' }),
    )
    await drain()
    expect(sent).toEqual([
      expect.objectContaining({
        to: 'ExponentPushToken[phone-0]',
        title: 'New TV signed in',
        body: 'A new TV signed in to your account: Keuken',
        data: { url: '/settings/account/devices' },
      }),
      expect.objectContaining({
        to: 'ExponentPushToken[phone-1]',
        title: 'Nieuwe tv ingelogd',
        body: 'Er is een nieuwe tv ingelogd op je account: Keuken',
        data: { url: '/settings/account/devices' },
      }),
    ])
  })

  test('a TV without a name of its own is named as Devices names it', async () => {
    const { t, sent, drain } = await withPhones(['en'])
    await t.mutation(
      internal.tvAuth.mint,
      mintArgs({ kind: 'new', keyHash: 'nameless', name: '  ' }),
    )
    await drain()
    expect(sent.map((m) => m.body)).toEqual([
      'A new TV signed in to your account: Apple TV',
    ])
  })

  test('again for a TV signed in anew after it was signed out', async () => {
    const { t, sent, drain, grantId } = await withPhones(['en'])
    await t.run((ctx) => ctx.db.delete(grantId))
    expect(await t.mutation(internal.tvAuth.mint, mintArgs(existing()))).toEqual({
      ok: false,
      reason: 'revoked',
    })
    await t.mutation(
      internal.tvAuth.mint,
      mintArgs({ kind: 'new', keyHash: 'again', name: 'Woonkamer' }),
    )
    await drain()
    expect(sent).toHaveLength(1)
  })

  test('whatever the switches and Group mutes say: it is a security notice', async () => {
    const { t, sent, drain, userId } = await withPhones(['en'])
    await t.run(async (ctx) => {
      await ctx.db.patch(userId, {
        notificationSwitches: {
          taskReminders: false,
          taskAssignments: false,
          eventReminders: false,
          eventAssignments: false,
        },
      })
      for (const membership of await ctx.db.query('memberships').collect())
        await ctx.db.patch(membership._id, { notificationsMuted: true })
    })
    await t.mutation(internal.tvAuth.mint, mintArgs())
    await drain()
    expect(sent).toHaveLength(1)
  })

  test('not for a TV that swaps again, nor for one refused', async () => {
    const { t, sent, drain } = await withPhones(['en'])
    await t.mutation(internal.tvAuth.mint, mintArgs(existing()))
    await t.mutation(internal.tvAuth.mint, mintArgs(existing('no-such-key')))
    await t.mutation(internal.tvAuth.mint, {
      ...mintArgs(),
      clerkExpiresAt: now(),
    })
    await drain()
    expect(sent).toEqual([])
  })
})
