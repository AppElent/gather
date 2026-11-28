/**
 * Signed-in TVs under Devices (APP-1006): a Member lists their own TVs and
 * signs one out; nobody else's, and never from a connected app or a TV.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { CONNECTED_APP_REFUSED } from './lib/connectedApps'

const DEPLOYMENT = 'https://tv-grants-123.convex.cloud'
const ada = { subject: 'user_grants_ada', name: 'Ada', email: 'ada@example.com' }
const bob = { subject: 'user_grants_bob', name: 'Bob', email: 'bob@example.com' }

afterEach(() => vi.unstubAllEnvs())

async function setup() {
  vi.stubEnv('CONVEX_CLOUD_URL', DEPLOYMENT)
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const adaId = await ctx.db.insert('users', {
      clerkId: ada.subject,
      name: ada.name,
      email: ada.email,
    })
    const bobId = await ctx.db.insert('users', {
      clerkId: bob.subject,
      name: bob.name,
      email: bob.email,
    })
    const tv = (userId: Id<'users'>, name: string, createdAt: number) =>
      ctx.db.insert('tvGrants', {
        userId,
        keyHash: `hash-${name}`,
        name,
        createdAt,
        lastSeenAt: createdAt + 10,
      })
    return {
      living: await tv(adaId, 'Woonkamer', 1),
      bedroom: await tv(adaId, 'Slaapkamer', 2),
      bobs: await tv(bobId, 'Bob TV', 3),
    }
  })
  return { t, ...ids }
}

describe('tvGrants.list', () => {
  test("the caller's own TVs, newest first, without the key hash", async () => {
    const { t, living, bedroom } = await setup()
    const listed = await t.withIdentity(ada).query(api.tvGrants.list, {})
    expect(listed).toEqual([
      { grantId: bedroom, name: 'Slaapkamer', createdAt: 2, lastSeenAt: 12 },
      { grantId: living, name: 'Woonkamer', createdAt: 1, lastSeenAt: 11 },
    ])
    expect(JSON.stringify(listed)).not.toContain('hash-')
  })

  test('empty when signed out', async () => {
    const { t } = await setup()
    expect(await t.query(api.tvGrants.list, {})).toEqual([])
  })
})

describe('tvGrants.revoke', () => {
  test('deletes your own TV', async () => {
    const { t, living } = await setup()
    await t.withIdentity(ada).mutation(api.tvGrants.revoke, { grantId: living })
    expect(await t.run((ctx) => ctx.db.get(living))).toBeNull()
    expect(await t.withIdentity(ada).query(api.tvGrants.list, {})).toHaveLength(1)
  })

  test("somebody else's and a gone one are the same quiet answer", async () => {
    const { t, living, bobs } = await setup()
    await t.withIdentity(ada).mutation(api.tvGrants.revoke, { grantId: bobs })
    expect(await t.run((ctx) => ctx.db.get(bobs))).not.toBeNull()
    await t.withIdentity(ada).mutation(api.tvGrants.revoke, { grantId: living })
    expect(
      await t.withIdentity(ada).mutation(api.tvGrants.revoke, { grantId: living }),
    ).toBeNull()
  })

  test('refuses when signed out', async () => {
    const { t, living } = await setup()
    await expect(t.mutation(api.tvGrants.revoke, { grantId: living })).rejects.toThrow(
      'Not authenticated',
    )
  })
})

test('connected apps and TVs can neither list nor sign out TVs', async () => {
  const { t, living } = await setup()
  const mcp = { ...ada, client_id: 'mcp', scope: 'gather:read gather:write' }
  const tv = {
    ...ada,
    issuer: DEPLOYMENT,
    client_id: 'tv',
    scope: 'gather:read',
    grant: living,
  }
  for (const identity of [mcp, tv]) {
    await expect(
      t.withIdentity(identity).query(api.tvGrants.list, {}),
    ).rejects.toThrow(CONNECTED_APP_REFUSED)
    await expect(
      t.withIdentity(identity).mutation(api.tvGrants.revoke, { grantId: living }),
    ).rejects.toThrow(CONNECTED_APP_REFUSED)
  }
  expect(await t.run((ctx) => ctx.db.get(living))).not.toBeNull()
})
