import {
  amsterdamDayStart,
  type EnergyPriceSlot,
  energyDayQuarters,
} from '@gather/core/energy'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { alice, bob } from '../test/convexHarness'
import { HOME, insertSite, seedEnergyGroups } from '../test/energyUsageFixture'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * The cheapest-hours push (APP-499), asserted at Expo's door: what a Member
 * who turned it on receives once tomorrow's prices are in, and that nobody
 * receives it twice, unasked, or on a day the prices do not come.
 */

const TODAY = '2026-11-23'
const TOMORROW = '2026-11-24'
/** 14:00 in Amsterdam, as the prices arrive. */
const NOW = Date.parse('2026-11-23T13:00:00Z')
const QUARTER = 900_000

interface Sent {
  to: string
  title: string
  body: string
  data: { url: string }
}

let sent: Sent[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  sent = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/push/getReceipts'))
      return Response.json({ data: {} })
    if (!String(url).endsWith('/push/send'))
      throw new Error(`unexpected request ${url}`)
    const messages = JSON.parse(String(init.body)) as Sent[]
    sent.push(...messages)
    return Response.json({
      data: messages.map((_, index) => ({ status: 'ok', id: `t${index}` })),
    })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/**
 * A day at € 0.20, with 12:00 at € 0.17 and 13:00–15:00 below zero
 * (−€ 0.01): the cheapest three hours are 12:00–15:00 (€ 0.05 on average),
 * the cheapest one hour 13:00–14:00.
 */
function day(date: string): EnergyPriceSlot[] {
  return Array.from({ length: energyDayQuarters(date) }, (_, index) => {
    const hour = Math.floor(index / 4)
    const price = hour === 12 ? 0.17 : hour === 13 || hour === 14 ? -0.01 : 0.2
    return {
      start: amsterdamDayStart(date) + index * QUARTER,
      minutes: 15,
      eurPerUnit: price,
    }
  })
}

async function setup() {
  const world = await seedEnergyGroups()
  const { t, aliceId, bobId, homeId } = world
  const siteId = await t.run(async (ctx) => {
    for (const [userId, name] of [
      [aliceId, 'alice'],
      [bobId, 'bob'],
    ] as const) {
      await ctx.db.insert('pushDevices', {
        userId,
        token: `ExponentPushToken[${name}]`,
        platform: 'ios',
        locale: 'en',
        updatedAt: NOW,
      })
    }
    return insertSite(ctx, homeId, aliceId)
  })
  return { ...world, siteId }
}

type World = Awaited<ReturnType<typeof setup>>

async function turnOn(
  world: World,
  who = alice,
  setting = { blockHours: 3, includeNegative: true },
) {
  await world.t
    .withIdentity(who)
    .mutation(api.energyCheapestPush.setMine, { ...HOME, setting })
}

async function store(
  world: World,
  provider: 'energyzero' | 'entsoe',
  date: string,
) {
  await world.t.mutation(internal.energyPrices.storeDay, {
    provider,
    carrier: 'electricity',
    day: date,
    slots: day(date),
  })
  await world.t.finishAllScheduledFunctions(vi.runAllTimers)
}

describe('the setting', () => {
  test('is off until a Member turns it on, and only for them', async () => {
    const world = await setup()
    const mine = (who: typeof alice) =>
      world.t.withIdentity(who).query(api.energyCheapestPush.mine, HOME)
    expect(await mine(alice)).toBeNull()
    await turnOn(world)
    expect(await mine(alice)).toEqual({ blockHours: 3, includeNegative: true })
    expect(await mine(bob)).toBeNull()
    await world.t
      .withIdentity(alice)
      .mutation(api.energyCheapestPush.setMine, { ...HOME, setting: null })
    expect(await mine(alice)).toBeNull()
  })

  test('refuses a block outside 1 to 4 hours and a non-Member', async () => {
    const world = await setup()
    for (const blockHours of [0, 5, 2.5]) {
      await expect(
        turnOn(world, alice, { blockHours, includeNegative: false }),
      ).rejects.toThrow('1 to 4 hours')
    }
    await expect(
      world.t
        .withIdentity(alice)
        .mutation(api.energyCheapestPush.setMine, {
          groupSlug: 'other',
          setting: null,
        }),
    ).rejects.toThrow()
  })
})

describe('the push', () => {
  test('tells an opted-in Member the cheapest block and the hours below zero', async () => {
    const world = await setup()
    await turnOn(world)
    await store(world, 'energyzero', TODAY)
    expect(sent).toEqual([])
    await store(world, 'energyzero', TOMORROW)
    expect(sent).toEqual([
      {
        to: 'ExponentPushToken[alice]',
        title: 'Cheapest tomorrow: 12:00–15:00',
        body: 'Average €0.05 per kWh. 13:00–15:00 below zero. Tap for the prices.',
        data: { url: `/g/home/energy/prices/${TOMORROW}` },
        sound: 'default',
      },
    ])
  })

  test('follows the block length and leaves out negative prices when asked', async () => {
    const world = await setup()
    await turnOn(world, alice, { blockHours: 1, includeNegative: false })
    await store(world, 'energyzero', TOMORROW)
    expect(sent.map(({ title, body }) => ({ title, body }))).toEqual([
      {
        title: 'Cheapest tomorrow: 13:00–14:00',
        body: 'Average -€0.01 per kWh. Tap for the prices.',
      },
    ])
  })

  test('is sent once a day, however often the prices are stored', async () => {
    const world = await setup()
    await turnOn(world)
    await store(world, 'energyzero', TOMORROW)
    await store(world, 'energyzero', TOMORROW)
    expect(sent).toHaveLength(1)
  })

  test('an ENTSO-E address hears from the first market source only', async () => {
    const world = await setup()
    await world.t.run((ctx) =>
      ctx.db.insert('energyPriceFeeds', {
        groupId: world.homeId,
        siteId: world.siteId,
        provider: 'entsoe',
        scope: 'market',
        secret: 'entsoe-token-0123456789',
        includesTaxes: false,
        status: 'ok',
      }),
    )
    await turnOn(world)
    // Prices falls back to EnergyZero until ENTSO-E has tomorrow.
    await store(world, 'energyzero', TOMORROW)
    expect(sent).toHaveLength(1)
    await store(world, 'entsoe', TOMORROW)
    expect(sent).toHaveLength(1)
  })

  test('says nothing while tomorrow is not in, or when it is a past day', async () => {
    const world = await setup()
    await turnOn(world)
    await store(world, 'energyzero', TODAY)
    vi.setSystemTime(Date.parse('2026-11-25T13:00:00Z'))
    await store(world, 'energyzero', TOMORROW)
    expect(sent).toEqual([])
  })

  test('a muted Group, or a Member who turned it off before it went, hears nothing', async () => {
    const world = await setup()
    await turnOn(world)
    await turnOn(world, bob)
    await world.t
      .withIdentity(bob)
      .mutation(api.notifications.setGroupMuted, { ...HOME, muted: true })
    await world.t.mutation(internal.energyPrices.storeDay, {
      provider: 'energyzero',
      carrier: 'electricity',
      day: TOMORROW,
      slots: day(TOMORROW),
    })
    // Queued for both; Alice changes her mind before it goes.
    await world.t
      .withIdentity(alice)
      .mutation(api.energyCheapestPush.setMine, { ...HOME, setting: null })
    await world.t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(sent).toEqual([])
  })

  test('an address with its own account prices hears of those, not the market', async () => {
    const world = await setup()
    const feedId: Id<'energyPriceFeeds'> = await world.t.run((ctx) =>
      ctx.db.insert('energyPriceFeeds', {
        groupId: world.homeId,
        siteId: world.siteId,
        provider: 'tibber',
        scope: 'account',
        secret: 'tibber-key-0123456789',
        includesTaxes: true,
        status: 'ok',
      }),
    )
    await turnOn(world)
    await store(world, 'energyzero', TOMORROW)
    expect(sent).toEqual([])
    await world.t.mutation(internal.energyPrices.storeDay, {
      provider: 'tibber',
      account: { feedId, secret: 'tibber-key-0123456789' },
      carrier: 'electricity',
      day: TOMORROW,
      slots: day(TOMORROW),
    })
    await world.t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(sent.map((message) => message.title)).toEqual([
      'Cheapest tomorrow: 12:00–15:00',
    ])
  })
})
