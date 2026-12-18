/**
 * The one-shot cleanup of credentials whose account no longer exists
 * (APP-1775, `maintenance:dropOrphanedConnections`).
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { seedGroup, testConvexWithLimits } from '../test/convexHarness'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'

let revoked: string[]

beforeEach(() => {
  vi.useFakeTimers()
  for (const name of ['TODOIST', 'NOTION']) {
    vi.stubEnv(`${name}_CLIENT_ID`, 'client')
    vi.stubEnv(`${name}_CLIENT_SECRET`, 'secret')
  }
  revoked = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = String(init.body)
    if (url.endsWith('/oauth/revoke')) revoked.push(JSON.parse(body).token)
    else revoked.push(new URLSearchParams(body).get('token') ?? '')
    return new Response(null, { status: 200 })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

type Harness = ReturnType<typeof testConvexWithLimits>

async function seed() {
  const t = testConvexWithLimits()
  await t.run(async (ctx) => {
    const person = (name: string, deletedAt?: number) =>
      ctx.db.insert('users', {
        clerkId: name,
        name,
        email: `${name}@example.com`,
        ...(deletedAt ? { deletedAt } : {}),
      })
    const alice = await person('alice')
    // Still being deleted: its own purge drops what it connected.
    const dying = await person('dying', 1)
    const gone = await person('gone')
    await ctx.db.delete(gone)

    const place = async (slug: string) => {
      const groupId = await seedGroup(ctx, { name: slug, slug })
      const siteId = await ctx.db.insert('energySites', {
        groupId,
        name: slug,
        createdByUserId: alice,
        order: 0,
      })
      return { groupId, siteId }
    }
    const home = await place('home')
    const club = await place('club')

    const connect = (
      groupId: Id<'groups'>,
      connectedBy: Id<'users'>,
      provider: 'todoist' | 'notion',
      accessToken: string,
    ) =>
      ctx.db.insert('integrationConnections', {
        groupId,
        provider,
        accessToken,
        accountLabel: provider,
        connectedBy,
      })
    await connect(home.groupId, gone, 'todoist', 'gone-todoist')
    await connect(home.groupId, alice, 'notion', 'alice-notion')
    await connect(club.groupId, dying, 'todoist', 'dying-todoist')

    const source = (
      at: typeof home,
      connectedByUserId: Id<'users'>,
      kind: Doc<'energySources'>['kind'],
    ) =>
      ctx.db.insert('energySources', {
        ...at,
        kind,
        label: kind,
        ...(kind === 'manual' ? {} : { secret: `${kind}-secret` }),
        status: 'ok',
        connectedByUserId,
      })
    await source(home, gone, 'enelogic')
    await source(home, gone, 'manual')
    await source(home, alice, 'homeAssistant')
    await source(club, dying, 'homeWizard')

    await insertFeed(ctx, home, 'gone-key', gone)
    await insertFeed(ctx, club, 'legacy-key')
  })
  return t
}

const insertFeed = (
  ctx: MutationCtx,
  at: { groupId: Id<'groups'>; siteId: Id<'energySites'> },
  secret: string,
  keyEnteredByUserId?: Id<'users'>,
) =>
  ctx.db.insert('energyPriceFeeds', {
    ...at,
    provider: 'tibber',
    scope: 'account',
    secret,
    ...(keyEnteredByUserId ? { keyEnteredByUserId } : {}),
    includesTaxes: true,
    status: 'ok',
  })

/** Run every page from the start, adding up the counts. */
async function runAll(t: Harness, apply: boolean) {
  const totals: Record<string, number> = {}
  let next: { table?: 'integrationConnections' | 'energySources' | 'energyPriceFeeds'; cursor?: string | null } | null = {}
  let calls = 0
  while (next) {
    const result: Awaited<ReturnType<typeof run>> = await run(t, apply, next)
    for (const [kind, n] of Object.entries(result.orphaned))
      totals[kind] = (totals[kind] ?? 0) + n
    next = result.next
    calls += 1
  }
  return { totals, calls }
}
const run = (
  t: Harness,
  apply: boolean,
  next: { table?: 'integrationConnections' | 'energySources' | 'energyPriceFeeds'; cursor?: string | null },
) =>
  t.mutation(internal.maintenance.dropOrphanedConnections, {
    apply,
    batch: 1,
    ...next,
  })

const snapshot = (t: Harness) =>
  t.run(async (ctx) => ({
    connections: (await ctx.db.query('integrationConnections').collect())
      .map((each) => each.accessToken)
      .sort(),
    sources: (await ctx.db.query('energySources').collect()).map(
      ({ kind, secret, status }) => ({ kind, secret, status }),
    ),
    feeds: (await ctx.db.query('energyPriceFeeds').collect()).map(
      ({ secret, status, lastError }) => ({ secret, status, lastError }),
    ),
  }))

test('a dry run counts per kind, in pages, and changes nothing', async () => {
  const t = await seed()
  const before = await snapshot(t)
  const { totals, calls } = await runAll(t, false)
  expect(totals).toEqual({ todoist: 1, enelogic: 1, priceKey: 1 })
  // A page of one row each: 3 connections, 4 sources, 2 feeds, plus the
  // empty page that ends each table.
  expect(calls).toBeGreaterThanOrEqual(9)
  await t.finishAllScheduledFunctions(vi.runAllTimers)
  expect(await snapshot(t)).toEqual(before)
  expect(revoked).toEqual([])
})

test('applying drops only what an account that is gone added; a second run finds none', async () => {
  const t = await seed()
  const applied = await runAll(t, true)
  expect(applied.totals).toEqual({ todoist: 1, enelogic: 1, priceKey: 1 })
  await t.finishAllScheduledFunctions(vi.runAllTimers)

  const after = await snapshot(t)
  expect(after.connections).toEqual(['alice-notion', 'dying-todoist'])
  expect(revoked).toEqual(['gone-todoist'])
  expect(after.sources).toEqual([
    { kind: 'enelogic', secret: undefined, status: 'needsReconnect' },
    { kind: 'manual', secret: undefined, status: 'ok' },
    { kind: 'homeAssistant', secret: 'homeAssistant-secret', status: 'ok' },
    { kind: 'homeWizard', secret: 'homeWizard-secret', status: 'ok' },
  ])
  expect(after.feeds).toEqual([
    { secret: undefined, status: 'needsKey', lastError: 'keyRemoved' },
    { secret: 'legacy-key', status: 'ok', lastError: undefined },
  ])

  expect((await runAll(t, false)).totals).toEqual({})
})

test('the answer holds counts only: no ids, tokens or names', async () => {
  const t = await seed()
  const result = await run(t, false, {})
  const text = JSON.stringify(result)
  expect(text).not.toMatch(/gone|alice|secret|todoist-|users|groups/)
})
