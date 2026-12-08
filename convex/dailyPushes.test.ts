import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice as asAlice,
  bob as asBob,
  carol as asCarol,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { INVALID_DAILY_PUSH_TIME } from './notifications'

/**
 * Avondoverzicht and Eten vanavond (APP-1261), asserted at Expo's door: what
 * a Member who turned them on receives, when, and that nobody receives one
 * unasked, twice in a day, on an empty day, or for a dinner they skip.
 */

type Harness = ReturnType<typeof testConvex>

interface Sent {
  to: string
  title: string
  body: string
  data: { url: string }
}

const TODAY = '2026-12-08'
const TOMORROW = '2026-12-09'
/** 11:00 in Amsterdam (UTC+1 in December). */
const NOW = Date.parse('2026-12-08T10:00:00Z')
/** 20:00 and 16:00 in Amsterdam, the default times. */
const BRIEFING_AT = Date.parse('2026-12-08T19:00:00Z')
const NUDGE_AT = Date.parse('2026-12-08T15:00:00Z')
const DAY = 86_400_000

let sent: Sent[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  sent = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/push/getReceipts'))
      return Response.json({ data: {} })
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

const token = (name: string) => `ExponentPushToken[${name}]`

interface World {
  t: Harness
  alice: Id<'users'>
  bob: Id<'users'>
  groupId: Id<'groups'>
  calendarId: Id<'calendars'>
  listId: Id<'taskLists'>
  groceryListId: Id<'taskLists'>
}

/** Alice and Bob in Thuis, each with a phone: Alice's in English, Bob's Dutch. */
async function world(timeZone?: string): Promise<World> {
  const t = testConvex()
  for (const who of [asAlice, asBob])
    await t.withIdentity(who).mutation(api.users.ensureUser, {})
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query('users').collect()
    const idOf = (subject: string) => {
      const user = users.find((u) => u.clerkId === subject)
      if (!user) throw new Error('no user')
      return user._id
    }
    const alice = idOf(asAlice.subject)
    const bob = idOf(asBob.subject)
    const groupId = await seedGroup(ctx, {
      name: 'Thuis',
      slug: 'house',
      ...(timeZone ? { timeZone } : {}),
    })
    await seedMember(ctx, groupId, alice, 'admin')
    await seedMember(ctx, groupId, bob)
    const calendarId = await ctx.db.insert('calendars', {
      groupId,
      name: 'Family',
      source: 'local',
      createdBy: alice,
    })
    const listId = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Chores',
      provider: 'local',
      order: 0,
    })
    const groceryListId = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Groceries',
      provider: 'local',
      order: 1,
    })
    await ctx.db.patch(groupId, { groceryListId })
    return { alice, bob, groupId, calendarId, listId, groceryListId }
  })
  for (const [who, name, locale] of [
    [asAlice, 'alice', 'en'],
    [asBob, 'bob', 'nl'],
  ] as const)
    await t.withIdentity(who).mutation(api.notifications.registerDevice, {
      token: token(name),
      platform: 'ios',
      locale,
    })
  return { t, ...ids }
}

/** Run the clock to `at`, and whatever is due by then. */
async function runTo(t: Harness, at: number) {
  await vi.advanceTimersByTimeAsync(Math.max(at - Date.now(), 1))
  await t.finishInProgressScheduledFunctions()
  // The send `fireScheduled` hands to `sendPush`.
  await vi.advanceTimersByTimeAsync(1)
  await t.finishInProgressScheduledFunctions()
}

async function queued(t: Harness): Promise<Doc<'scheduledNotifications'>[]> {
  return await t.run(async (ctx) =>
    ctx.db.query('scheduledNotifications').collect(),
  )
}

const to = (name: string) => sent.filter((m) => m.to === token(name))

async function turnOn(
  t: Harness,
  kind: 'eveningBriefing' | 'dinnerNudge',
  minutes: number,
  who = asAlice,
  enabled = true,
) {
  await t.withIdentity(who).mutation(api.notifications.setDailyPush, {
    groupSlug: 'house',
    kind,
    enabled,
    minutes,
  })
}

async function event(w: World, date: string, title = 'Dentist') {
  return await w.t.run(async (ctx) =>
    ctx.db.insert('calendarEvents', {
      calendarId: w.calendarId,
      title,
      date,
      createdBy: w.alice,
    }),
  )
}

async function dinner(
  w: World,
  date: string,
  options: {
    recipe?: boolean
    eaterIds?: Id<'users'>[]
  } = {},
) {
  return await w.t.run(async (ctx) => {
    const recipeId = options.recipe
      ? await ctx.db.insert('recipes', {
          groupId: w.groupId,
          sharedGroupIds: [],
          createdByUserId: w.alice,
          title: 'Lasagne',
          prepMinutes: 45,
          ingredients: [],
          steps: [],
          tags: [],
        })
      : undefined
    await ctx.db.insert('plannedDinners', {
      groupId: w.groupId,
      date,
      slot: 'dinner',
      title: options.recipe ? 'Lasagne' : 'Pancakes',
      ...(recipeId ? { recipeId } : {}),
      ...(options.eaterIds ? { eaterIds: options.eaterIds } : {}),
    })
    return recipeId
  })
}

describe('the setting', () => {
  test('is off until a Member turns it on, and the Home card shows until answered', async () => {
    const w = await world()
    const settings = await w.t
      .withIdentity(asAlice)
      .query(api.notifications.settings, {})
    expect(settings?.dailyPushes).toEqual([
      {
        groupId: w.groupId,
        offered: false,
        eveningBriefing: null,
        dinnerNudge: null,
      },
    ])
    expect(await queued(w.t)).toEqual([])
    await event(w, TOMORROW)
    await runTo(w.t, BRIEFING_AT + DAY)
    expect(sent).toEqual([])
  })

  test('the Home card turns on what was ticked, at the default times, for the caller only', async () => {
    const w = await world()
    await w.t
      .withIdentity(asAlice)
      .mutation(api.notifications.answerDailyPushOffer, {
        groupSlug: 'house',
        evening: true,
        dinner: false,
      })
    const mine = await w.t
      .withIdentity(asAlice)
      .query(api.notifications.settings, {})
    expect(mine?.dailyPushes[0]).toMatchObject({
      offered: true,
      eveningBriefing: { enabled: true, minutes: 1200 },
      dinnerNudge: null,
    })
    const bobs = await w.t
      .withIdentity(asBob)
      .query(api.notifications.settings, {})
    expect(bobs?.dailyPushes[0]).toMatchObject({ offered: false })
    expect((await queued(w.t)).map((row) => [row.userId, row.at])).toEqual([
      [w.alice, BRIEFING_AT],
    ])
  })

  test('"No thanks" turns nothing on and answers the card', async () => {
    const w = await world()
    await w.t
      .withIdentity(asAlice)
      .mutation(api.notifications.answerDailyPushOffer, {
        groupSlug: 'house',
        evening: false,
        dinner: false,
      })
    const mine = await w.t
      .withIdentity(asAlice)
      .query(api.notifications.settings, {})
    expect(mine?.dailyPushes[0]).toMatchObject({
      offered: true,
      eveningBriefing: null,
      dinnerNudge: null,
    })
    expect(await queued(w.t)).toEqual([])
  })

  test('refuses a time that is not a quarter of an hour within the day, and a Group the caller is not in', async () => {
    const w = await world()
    for (const minutes of [-15, 1201, 1440, 20.5])
      await expect(
        turnOn(w.t, 'eveningBriefing', minutes),
      ).rejects.toThrow(INVALID_DAILY_PUSH_TIME)
    await w.t.withIdentity(asCarol).mutation(api.users.ensureUser, {})
    await expect(
      turnOn(w.t, 'eveningBriefing', 1200, asCarol),
    ).rejects.toThrow()
  })
})

describe('Avondoverzicht', () => {
  test('tells what tomorrow holds at the chosen time, in each phone’s language, and opens Calendar on tomorrow', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await event(w, TOMORROW, 'Swimming')
    await dinner(w, TOMORROW, { recipe: true })
    await w.t.run(async (ctx) => {
      await ctx.db.insert('tasks', {
        listId: w.listId,
        title: 'Bins',
        done: false,
        dueDate: TOMORROW,
        createdBy: w.alice,
        order: 0,
      })
      await ctx.db.insert('tasks', {
        listId: w.groceryListId,
        title: 'Milk',
        done: false,
        createdBy: w.alice,
        order: 0,
      })
    })
    await turnOn(w.t, 'eveningBriefing', 1200)
    await turnOn(w.t, 'eveningBriefing', 1200, asBob)

    await runTo(w.t, BRIEFING_AT - 60_000)
    expect(sent).toEqual([])
    await runTo(w.t, BRIEFING_AT + 1)
    expect(to('alice')).toEqual([
      expect.objectContaining({
        title: 'Tomorrow · Thuis',
        body: '2 events · dinner: Lasagne · 1 task due · 1 grocery item',
        data: { url: `/g/house/calendar/day/${TOMORROW}` },
      }),
    ])
    expect(to('bob')).toEqual([
      expect.objectContaining({ title: 'Morgen · Thuis' }),
    ])
    // The next one is tomorrow's, at the same time.
    expect(
      (await queued(w.t))
        .filter((row) => row.userId === w.alice)
        .map((row) => row.at),
    ).toEqual([BRIEFING_AT + DAY])
  })

  test('says nothing on a day without events, dinner or tasks, groceries or not, and comes back the day after', async () => {
    const w = await world()
    await w.t.run(async (ctx) => {
      await ctx.db.insert('tasks', {
        listId: w.groceryListId,
        title: 'Milk',
        done: false,
        createdBy: w.alice,
        order: 0,
      })
    })
    await turnOn(w.t, 'eveningBriefing', 1200)
    await runTo(w.t, BRIEFING_AT + 1)
    expect(sent).toEqual([])
    await event(w, '2026-12-10')
    await runTo(w.t, BRIEFING_AT + DAY + 1)
    expect(to('alice')).toEqual([
      expect.objectContaining({ body: '1 event · 1 grocery item' }),
    ])
  })

  test('leaves out events on calendars the Member hid', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await w.t.run(async (ctx) => {
      const membership = await ctx.db
        .query('memberships')
        .withIndex('by_user', (q) => q.eq('userId', w.alice))
        .first()
      if (membership)
        await ctx.db.patch(membership._id, {
          hiddenCalendarIds: [w.calendarId],
        })
    })
    await turnOn(w.t, 'eveningBriefing', 1200)
    await turnOn(w.t, 'eveningBriefing', 1200, asBob)
    await runTo(w.t, BRIEFING_AT + 1)
    expect(to('alice')).toEqual([])
    expect(to('bob')).toHaveLength(1)
  })

  test('goes out at the time in the Group’s own time zone', async () => {
    const w = await world('America/New_York')
    await turnOn(w.t, 'eveningBriefing', 1200)
    // 20:00 in New York on the 8th is 01:00 UTC on the 9th.
    expect((await queued(w.t)).map((row) => row.at)).toEqual([
      Date.parse('2026-12-09T01:00:00Z'),
    ])
  })
})

describe('Eten vanavond', () => {
  test('names tonight’s recipe and opens it', async () => {
    const w = await world()
    const recipeId = await dinner(w, TODAY, { recipe: true })
    await turnOn(w.t, 'dinnerNudge', 960)
    await runTo(w.t, NUDGE_AT + 1)
    expect(to('alice')).toEqual([
      expect.objectContaining({
        title: 'Tonight · Thuis',
        body: 'On the menu: Lasagne · 45 min',
        data: { url: `/g/house/recipes/${recipeId}` },
      }),
    ])
  })

  test('a meal without a recipe, or no meal, opens the Meal planner on today', async () => {
    const w = await world()
    await dinner(w, TODAY)
    await turnOn(w.t, 'dinnerNudge', 960)
    await runTo(w.t, NUDGE_AT + 1)
    expect(to('alice')).toEqual([
      expect.objectContaining({
        body: 'On the menu: Pancakes',
        data: { url: `/g/house/meal-planner/${TODAY}` },
      }),
    ])
    await runTo(w.t, NUDGE_AT + DAY + 1)
    expect(to('alice')[1]).toMatchObject({
      body: 'Nothing planned tonight. Tap to pick something.',
      data: { url: `/g/house/meal-planner/${TOMORROW}` },
    })
  })

  test('goes only to whoever eats along: the meal’s eaters, else the evening’s defaults', async () => {
    const w = await world()
    await dinner(w, TODAY, { eaterIds: [w.bob] })
    await turnOn(w.t, 'dinnerNudge', 960)
    await turnOn(w.t, 'dinnerNudge', 960, asBob)
    await runTo(w.t, NUDGE_AT + 1)
    expect(to('alice')).toEqual([])
    expect(to('bob')).toHaveLength(1)

    // Tomorrow nobody chose: Alice does not eat along by default.
    await w.t.run(async (ctx) => {
      await ctx.db.insert('mealPreferences', {
        groupId: w.groupId,
        memberDefaults: [{ userId: w.alice, eatsByDefault: false }],
        updatedBy: w.alice,
        updatedAt: NOW,
      })
    })
    await runTo(w.t, NUDGE_AT + DAY + 1)
    expect(to('alice')).toEqual([])
    expect(to('bob')).toHaveLength(2)
  })
})

describe('at most one a day', () => {
  test('a later time after today’s went waits for tomorrow', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await event(w, '2026-12-10')
    await turnOn(w.t, 'eveningBriefing', 1200)
    await runTo(w.t, BRIEFING_AT + 1)
    expect(to('alice')).toHaveLength(1)
    await turnOn(w.t, 'eveningBriefing', 1260)
    await turnOn(w.t, 'eveningBriefing', 1260, asAlice, false)
    await turnOn(w.t, 'eveningBriefing', 1260)
    await runTo(w.t, BRIEFING_AT + 2 * 3_600_000)
    expect(to('alice')).toHaveLength(1)
    expect((await queued(w.t)).map((row) => row.at)).toEqual([
      BRIEFING_AT + DAY + 3_600_000,
    ])
  })

  test('moving the time before it went moves today’s, and only one waits', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await turnOn(w.t, 'eveningBriefing', 1200)
    await turnOn(w.t, 'eveningBriefing', 1140)
    expect((await queued(w.t)).map((row) => row.at)).toEqual([
      BRIEFING_AT - 3_600_000,
    ])
    await runTo(w.t, BRIEFING_AT + 1)
    expect(to('alice')).toHaveLength(1)
  })

  test('a time already past today starts tomorrow', async () => {
    const w = await world()
    await turnOn(w.t, 'dinnerNudge', 540)
    expect((await queued(w.t)).map((row) => row.at)).toEqual([
      Date.parse('2026-12-09T08:00:00Z'),
    ])
  })
})

describe('stopping', () => {
  test('turned off after it was queued, it sends nothing and the chain ends', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await turnOn(w.t, 'eveningBriefing', 1200)
    await turnOn(w.t, 'eveningBriefing', 1200, asAlice, false)
    expect(await queued(w.t)).toEqual([])
    await runTo(w.t, BRIEFING_AT + 1)
    expect(sent).toEqual([])
  })

  test('a muted Group sends nothing, and the pushes come back when unmuted', async () => {
    const w = await world()
    await event(w, TOMORROW)
    await event(w, '2026-12-10')
    await turnOn(w.t, 'eveningBriefing', 1200)
    await w.t
      .withIdentity(asAlice)
      .mutation(api.notifications.setGroupMuted, {
        groupSlug: 'house',
        muted: true,
      })
    await runTo(w.t, BRIEFING_AT + 1)
    expect(sent).toEqual([])
    await w.t
      .withIdentity(asAlice)
      .mutation(api.notifications.setGroupMuted, {
        groupSlug: 'house',
        muted: false,
      })
    await runTo(w.t, BRIEFING_AT + DAY + 1)
    expect(to('alice')).toHaveLength(1)
  })
})

describe('the daily repair', () => {
  test('plans tomorrow’s for a Member whose chain broke, never today’s', async () => {
    const w = await world()
    await turnOn(w.t, 'eveningBriefing', 1200)
    await w.t.run(async (ctx) => {
      for (const row of await ctx.db.query('scheduledNotifications').collect())
        await ctx.db.delete(row._id)
    })
    await w.t.mutation(internal.notifications.planDailyPushes, {})
    expect((await queued(w.t)).map((row) => row.at)).toEqual([
      BRIEFING_AT + DAY,
    ])
    // Run again, it plans nothing more.
    await w.t.mutation(internal.notifications.planDailyPushes, {})
    expect(await queued(w.t)).toHaveLength(1)
  })
})
