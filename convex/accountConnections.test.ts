/**
 * Deleting an account drops the connections and price keys that person added,
 * in every Group (APP-1754, APP-1775): their credentials open their own
 * account elsewhere. Leaving a Group keeps them.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  seedGroup,
  seedMember,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'

const HOME = 'connections-home'
const CALLBACK = 'https://gather.example/integrations/callback'
const HOUR = 3_600_000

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
    else if (url.endsWith('/revoke'))
      revoked.push(new URLSearchParams(body).get('token') ?? '')
    else return Response.json({ access_token: 'bob-new' })
    return new Response(null, { status: 200 })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

type Harness = ReturnType<typeof testConvexWithLimits>

const connect = (
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  userId: Id<'users'>,
  provider: 'todoist' | 'notion',
  accessToken: string,
) =>
  ctx.db.insert('integrationConnections', {
    groupId,
    provider,
    accessToken,
    accountLabel: provider,
    connectedBy: userId,
  })

async function addSource(
  ctx: MutationCtx,
  site: { groupId: Id<'groups'>; siteId: Id<'energySites'> },
  userId: Id<'users'>,
  kind: Doc<'energySources'>['kind'],
) {
  const sourceId = await ctx.db.insert('energySources', {
    ...site,
    kind,
    label: kind,
    ...(kind === 'homeAssistant' ? { baseUrl: 'https://ha.example' } : {}),
    ...(kind === 'manual' ? {} : { secret: `${kind}-secret` }),
    status: 'ok',
    connectedByUserId: userId,
  })
  const channelId = await ctx.db.insert('energyChannels', {
    ...site,
    sourceId,
    kind: 'gas',
    unit: 'm3',
    externalRef: `${kind}-gas`,
  })
  await ctx.db.insert('energyIntervals', {
    groupId: site.groupId,
    channelId,
    hourStart: 0,
    amount: 1,
    estimated: false,
  })
  return sourceId
}

async function seed() {
  const t = testConvexWithLimits()
  const ids = await t.run(async (ctx) => {
    const person = ({ subject, name, email }: typeof alice) =>
      ctx.db.insert('users', { clerkId: subject, name, email })
    const aliceId = await person(alice)
    const bobId = await person(bob)
    const home = await seedGroup(ctx, { name: 'Home', slug: HOME })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, home, bobId, 'admin')
    const siteId = await ctx.db.insert('energySites', {
      groupId: home,
      name: 'Home',
      createdByUserId: aliceId,
      order: 0,
    })
    return { aliceId, bobId, home, site: { groupId: home, siteId } }
  })
  return { t, ...ids }
}

async function settle(t: Harness) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
  const jobs = await t.run((ctx) =>
    ctx.db.system.query('_scheduled_functions').collect(),
  )
  expect(
    jobs.every(({ state }) => ['success', 'canceled'].includes(state.kind)),
  ).toBe(true)
}

const deleteAlice = async (t: Harness) => {
  await t.withIdentity(alice).mutation(api.accounts.deleteAccount, {})
  await settle(t)
}

const tokens = (t: Harness) =>
  t.run(async (ctx) =>
    (await ctx.db.query('integrationConnections').collect())
      .map((each) => each.accessToken)
      .sort(),
  )

describe('Todoist and Notion', () => {
  test('both go and are revoked; another Member can reconnect the list', async () => {
    const { t, aliceId, home } = await seed()
    const listId = await t.run(async (ctx) => {
      await connect(ctx, home, aliceId, 'notion', 'alice-notion')
      const connectionId = await connect(ctx, home, aliceId, 'todoist', 'alice-todoist')
      return await ctx.db.insert('taskLists', {
        groupId: home,
        name: 'Chores',
        provider: 'todoist',
        providerConfig: { connectionId, sourceId: 'project' },
        order: 0,
      })
    })

    await deleteAlice(t)

    expect(await t.run((ctx) => ctx.db.get(aliceId))).toBeNull()
    expect(await tokens(t)).toEqual([])
    expect(revoked.sort()).toEqual(['alice-notion', 'alice-todoist'])
    expect(
      await t.withIdentity(bob).action(api.taskLists.getTasks, {
        listId,
        groupSlug: HOME,
      }),
    ).toEqual({ status: 'reconnect', provider: 'todoist' })

    await t.withIdentity(bob).action(api.integrations.completeOAuth, {
      provider: 'todoist',
      groupSlug: HOME,
      code: 'code',
      redirectUri: CALLBACK,
    })
    const { list, connection } = await t.run(async (ctx) => ({
      list: await ctx.db.get(listId),
      connection: await ctx.db.query('integrationConnections').unique(),
    }))
    expect(connection?.accessToken).toBe('bob-new')
    expect(list?.providerConfig?.connectionId).toBe(connection?._id)
  })

  test('another Member’s stays', async () => {
    const { t, aliceId, bobId, home } = await seed()
    await t.run(async (ctx) => {
      await connect(ctx, home, aliceId, 'notion', 'alice-notion')
      await connect(ctx, home, bobId, 'todoist', 'bob-todoist')
    })
    await deleteAlice(t)
    expect(await tokens(t)).toEqual(['bob-todoist'])
    expect(revoked).toEqual(['alice-notion'])
  })
})

describe('a Group left before (APP-1775)', () => {
  test('loses what the deleted person connected there; leaving alone kept it', async () => {
    const { t, aliceId, bobId } = await seed()
    const { club, sourceId } = await t.run(async (ctx) => {
      const club = await seedGroup(ctx, { name: 'Club', slug: 'club' })
      await seedMember(ctx, club, aliceId, 'member')
      await seedMember(ctx, club, bobId, 'admin')
      await connect(ctx, club, aliceId, 'notion', 'alice-club')
      await connect(ctx, club, bobId, 'todoist', 'bob-club')
      const siteId = await ctx.db.insert('energySites', {
        groupId: club,
        name: 'Clubhouse',
        createdByUserId: bobId,
        order: 0,
      })
      const sourceId = await addSource(
        ctx,
        { groupId: club, siteId },
        aliceId,
        'enelogic',
      )
      return { club, sourceId }
    })
    await t.withIdentity(alice).mutation(api.groups.leaveGroup, { groupId: club })
    await settle(t)
    expect(await tokens(t)).toEqual(['alice-club', 'bob-club'])

    await deleteAlice(t)

    expect(await tokens(t)).toEqual(['bob-club'])
    expect(revoked).toEqual(['alice-club'])
    const source = await t.run((ctx) => ctx.db.get(sourceId))
    expect(source?.secret).toBeUndefined()
    expect(source).toMatchObject({
      status: 'needsReconnect',
      lastError: 'disconnected',
    })
    expect(
      await t.run((ctx) => ctx.db.query('energyIntervals').collect()),
    ).toHaveLength(1)
  })
})

describe('price feed keys (APP-1775)', () => {
  const KEY = 'tibber-key'
  const saveKey = (t: Harness, as: typeof alice) =>
    t.withIdentity(as).mutation(api.energyPrices.saveFeed, {
      groupSlug: HOME,
      provider: 'tibber',
      key: KEY,
    })
  // The home address's feed; a test may add one elsewhere.
  const feed = (t: Harness) =>
    t.run(async (ctx) => {
      const home = await ctx.db
        .query('groups')
        .withIndex('by_slug', (q) => q.eq('slug', HOME))
        .unique()
      return await ctx.db
        .query('energyPriceFeeds')
        .withIndex('by_group', (q) => q.eq('groupId', home!._id))
        .unique()
    })
  const keyOf = (row: Doc<'energyPriceFeeds'> | null) => ({
    secret: row?.secret,
    keyEnteredByUserId: row?.keyEnteredByUserId,
    status: row?.status,
    lastError: row?.lastError,
  })

  test('record who saved the key, and a replacement records the new person', async () => {
    const { t, aliceId, bobId } = await seed()
    await saveKey(t, alice)
    expect((await feed(t))?.keyEnteredByUserId).toBe(aliceId)
    await saveKey(t, bob)
    expect((await feed(t))?.keyEnteredByUserId).toBe(bobId)
    // A source without a key records nobody.
    await t.withIdentity(bob).mutation(api.energyPrices.saveFeed, {
      groupSlug: HOME,
      provider: 'energyzero',
    })
    expect(keyOf(await feed(t))).toMatchObject({
      secret: undefined,
      keyEnteredByUserId: undefined,
    })
  })

  test('go with that account; fetching stops and fetched prices stay', async () => {
    const { t } = await seed()
    await saveKey(t, alice)
    const feedId = (await feed(t))!._id
    await t.run((ctx) =>
      ctx.db.insert('energyPrices', {
        provider: 'tibber',
        feedId,
        carrier: 'electricity',
        start: 0,
        minutes: 15,
        eurPerUnit: 0.3,
      }),
    )

    await deleteAlice(t)

    expect(keyOf(await feed(t))).toEqual({
      secret: undefined,
      keyEnteredByUserId: undefined,
      status: 'needsKey',
      lastError: 'keyRemoved',
    })
    expect(
      await t.run((ctx) => ctx.db.query('energyPrices').collect()),
    ).toHaveLength(1)
    expect(
      await t.query(internal.energyPrices.feedKey, { feedId }),
    ).toBeNull()
  })

  test('another Member’s key, and one saved before Gather recorded who, stay', async () => {
    const { t, bobId } = await seed()
    await saveKey(t, bob)
    const legacy = await t.run(async (ctx) => {
      const club = await seedGroup(ctx, { name: 'Club', slug: 'club' })
      const siteId = await ctx.db.insert('energySites', {
        groupId: club,
        name: 'Clubhouse',
        createdByUserId: bobId,
        order: 0,
      })
      return await ctx.db.insert('energyPriceFeeds', {
        groupId: club,
        siteId,
        provider: 'entsoe',
        scope: 'market',
        secret: 'legacy-key',
        includesTaxes: false,
        status: 'ok',
      })
    })
    const before = await t.run((ctx) => ctx.db.get(legacy))
    await deleteAlice(t)
    expect((await feed(t))?.secret).toBe(KEY)
    expect(await t.run((ctx) => ctx.db.get(legacy))).toEqual(before)
  })
})

describe('energy sources', () => {
  test('lose their secret and imports; channels, hours and typed readings stay', async () => {
    const { t, aliceId, site } = await seed()
    const importId = await t.run(async (ctx) => {
      const sourceId = await addSource(ctx, site, aliceId, 'homeAssistant')
      await addSource(ctx, site, aliceId, 'enelogic')
      await addSource(ctx, site, aliceId, 'homeWizard')
      await addSource(ctx, site, aliceId, 'manual')
      // A history import waiting for its next try.
      const importId = await ctx.scheduler.runAfter(
        HOUR * 24,
        internal.energySources.endImport,
        {},
      )
      await ctx.scheduler.runAfter(HOUR, internal.energyHomeAssistant.syncSource, {
        sourceId,
        historyFrom: 0,
        attempt: 1,
        importId,
      })
      return importId
    })

    // Only what is due now, so the import would still be waiting.
    await t.withIdentity(alice).mutation(api.accounts.deleteAccount, {})
    while (await t.run((ctx) => ctx.db.get(aliceId))) {
      vi.advanceTimersByTime(1000)
      await t.finishInProgressScheduledFunctions()
    }

    const left = await t.run(async (ctx) => ({
      sources: await ctx.db.query('energySources').collect(),
      channels: await ctx.db.query('energyChannels').collect(),
      hours: await ctx.db.query('energyIntervals').collect(),
      importJob: await ctx.db.system.get(importId),
    }))
    const dropped = { secret: undefined, status: 'needsReconnect', lastError: 'disconnected' }
    expect(
      left.sources.map(({ kind, secret, status, lastError }) => ({
        kind,
        secret,
        status,
        lastError,
      })),
    ).toEqual([
      { kind: 'homeAssistant', ...dropped },
      { kind: 'enelogic', ...dropped },
      { kind: 'homeWizard', ...dropped },
      { kind: 'manual', secret: undefined, status: 'ok', lastError: undefined },
    ])
    expect(left.channels).toHaveLength(4)
    expect(left.channels.every((each) => each.retiredAt === undefined)).toBe(true)
    expect(left.hours).toHaveLength(4)
    expect(left.importJob?.state.kind).toBe('canceled')
  })

  test('another Member’s is untouched', async () => {
    const { t, bobId, site } = await seed()
    const sourceId = await t.run((ctx) => addSource(ctx, site, bobId, 'enelogic'))
    const before = await t.run((ctx) => ctx.db.get(sourceId))
    await deleteAlice(t)
    expect(await t.run((ctx) => ctx.db.get(sourceId))).toEqual(before)
  })

  test('an edit that keeps the stored token keeps whose it is', async () => {
    const { t, aliceId, bobId, site } = await seed()
    const sourceId = await t.run((ctx) =>
      addSource(ctx, site, aliceId, 'homeAssistant'),
    )
    const save = (secret: string, storedToken: boolean) =>
      t.withIdentity(bob).mutation(internal.energySources.saveConnection, {
        groupSlug: HOME,
        baseUrl: 'https://ha.example',
        secret,
        storedToken,
        channels: [{ kind: 'gas', statisticId: 'homeAssistant-gas' }],
      })
    const owner = () =>
      t.run(async (ctx) => (await ctx.db.get(sourceId))?.connectedByUserId)
    await save('homeAssistant-secret', true)
    expect(await owner()).toBe(aliceId)
    await save('bob-secret', false)
    expect(await owner()).toBe(bobId)
  })
})

describe('who stays decides', () => {
  test('a Group somebody joined since the deletion began is treated the same', async () => {
    const { t, aliceId, bobId } = await seed()
    const solo = await t.run(async (ctx) => {
      const solo = await seedGroup(ctx, {
        name: 'Solo',
        slug: 'solo',
        inviteCode: 'join-solo',
      })
      await seedMember(ctx, solo, aliceId, 'admin')
      await connect(ctx, solo, aliceId, 'todoist', 'alice-solo')
      await ctx.db.patch(aliceId, { deletedAt: 1 })
      return solo
    })
    await t
      .withIdentity(bob)
      .mutation(api.groups.joinByInvite, { inviteCode: 'join-solo' })
    await t.mutation(internal.cascade.purgeAccount, {
      userId: aliceId,
      groupIds: [],
    })
    await settle(t)

    const members = await t.run((ctx) =>
      ctx.db
        .query('memberships')
        .withIndex('by_group', (q) => q.eq('groupId', solo))
        .collect(),
    )
    expect(members.map(({ userId, role }) => [userId, role])).toEqual([
      [bobId, 'admin'],
    ])
    expect(await tokens(t)).toEqual([])
    expect(revoked).toEqual(['alice-solo'])
  })

  test('leaving a Group keeps what the person connected', async () => {
    const { t, aliceId, home, site } = await seed()
    const sourceId = await t.run(async (ctx) => {
      await connect(ctx, home, aliceId, 'todoist', 'alice-todoist')
      return await addSource(ctx, site, aliceId, 'enelogic')
    })
    await t.withIdentity(alice).mutation(api.groups.leaveGroup, { groupId: home })
    await settle(t)
    expect(await tokens(t)).toEqual(['alice-todoist'])
    expect(await t.run((ctx) => ctx.db.get(sourceId))).toMatchObject({
      secret: 'enelogic-secret',
      status: 'ok',
    })
    expect(revoked).toEqual([])
  })
})
