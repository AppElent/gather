import { readGroupRefusal } from '@gather/core/refusals'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice as asAlice,
  bob as asBob,
  carol as asCarol,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Home's day (APP-1253): who may read it, which events it holds, what
 * Tonight, the groceries line and the setup card say, and that hiding the
 * card holds for one Member in one Group.
 */

/** A Wednesday; 11:00 in Amsterdam. */
const TODAY = '2026-12-16'
const NOW = Date.parse('2026-12-16T10:00:00Z')
const DAY = 86_400_000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

async function world({ withBob = true } = {}) {
  const t = testConvex()
  for (const who of [asAlice, asBob, asCarol])
    await t.withIdentity(who).mutation(api.users.ensureUser, {})
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query('users').collect()
    const idOf = (subject: string) =>
      users.find((user) => user.clerkId === subject)?._id as Id<'users'>
    const alice = idOf(asAlice.subject)
    const bob = idOf(asBob.subject)
    const groupId = await seedGroup(ctx, {
      name: 'Thuis',
      slug: 'house',
      timeZone: 'Europe/Amsterdam',
    })
    const aliceMembership = await seedMember(ctx, groupId, alice, 'admin')
    if (withBob) await seedMember(ctx, groupId, bob)
    return { alice, bob, groupId, aliceMembership }
  })
  const read = (who = asAlice, date = TODAY) =>
    t.withIdentity(who).query(api.home.day, { groupSlug: 'house', date })
  return { t, ...ids, read }
}

describe('home.day access', () => {
  test('a non-member is refused as for any Group read', async () => {
    const { read } = await world()
    await expect(read(asCarol)).rejects.toSatisfy(
      (error) => readGroupRefusal(error) === 'not-a-member',
    )
  })

  test('a day that is not YYYY-MM-DD is refused', async () => {
    const { read } = await world()
    await expect(read(asAlice, '16-12-2026')).rejects.toThrow(
      'Use a YYYY-MM-DD day',
    )
  })
})

describe('home.day events', () => {
  test('all-day first, then by start time; hidden calendars are left out', async () => {
    const { t, alice, read } = await world()
    await t.run(async (ctx) => {
      const groupId = (await ctx.db.query('groups').first())?._id as Id<'groups'>
      const family = await ctx.db.insert('calendars', {
        groupId,
        name: 'Family',
        source: 'local',
        createdBy: alice,
        color: 'home',
      })
      const work = await ctx.db.insert('calendars', {
        groupId,
        name: 'Work',
        source: 'local',
        createdBy: alice,
      })
      const event = (
        calendarId: Id<'calendars'>,
        title: string,
        extra: { startMinutes?: number; allDay?: boolean; date?: string },
      ) =>
        ctx.db.insert('calendarEvents', {
          calendarId,
          title,
          date: TODAY,
          createdBy: alice,
          ...extra,
          ...(extra.startMinutes === undefined
            ? {}
            : { endMinutes: extra.startMinutes + 60 }),
        })
      await event(family, 'Swimming', { startMinutes: 16 * 60 })
      await event(family, 'Dentist', { startMinutes: 8 * 60 + 30 })
      await event(family, 'Grandma turns 80', { allDay: true })
      await event(family, 'Tomorrow', { startMinutes: 9 * 60, date: '2026-12-17' })
      await event(work, 'Standup', { startMinutes: 9 * 60 })
      const membership = await ctx.db
        .query('memberships')
        .withIndex('by_user', (q) => q.eq('userId', alice))
        .first()
      if (membership)
        await ctx.db.patch(membership._id, { hiddenCalendarIds: [work] })
    })

    const day = await read()
    expect(day.events.map((event) => event.title)).toEqual([
      'Grandma turns 80',
      'Dentist',
      'Swimming',
    ])
    expect(day.events[0]).toMatchObject({ allDay: true, color: 'home' })
    expect(day.events[1]).toMatchObject({ allDay: false, startMinutes: 510 })

    // Bob hid nothing: his Home has the work calendar's event too.
    const bobs = await read(asBob)
    expect(bobs.events.map((event) => event.title)).toContain('Standup')
  })

  test("a repeating event's occurrence names its stored event and day", async () => {
    const { t, alice, read } = await world()
    const stored = await t.run(async (ctx) => {
      const groupId = (await ctx.db.query('groups').first())?._id as Id<'groups'>
      const calendarId = await ctx.db.insert('calendars', {
        groupId,
        name: 'Family',
        source: 'local',
        createdBy: alice,
      })
      return await ctx.db.insert('calendarEvents', {
        calendarId,
        title: 'School run',
        date: '2026-12-14',
        startMinutes: 8 * 60,
        endMinutes: 8 * 60 + 30,
        repeat: { unit: 'day', every: 1, ends: { never: true } },
        createdBy: alice,
      })
    })

    const [event] = (await read()).events
    expect(event).toMatchObject({
      title: 'School run',
      eventId: stored,
      occurrenceDate: TODAY,
    })
    expect(event?.id).not.toBe(stored)
  })
})

describe('home.day tonight', () => {
  async function plan(
    w: Awaited<ReturnType<typeof world>>,
    meal: { title: string; recipe?: boolean; eaterIds?: Id<'users'>[] },
  ) {
    await w.t.run(async (ctx) => {
      const recipeId = meal.recipe
        ? await ctx.db.insert('recipes', {
            groupId: w.groupId,
            sharedGroupIds: [],
            createdByUserId: w.alice,
            title: meal.title,
            ingredients: [],
            steps: [],
            tags: [],
            prepMinutes: 45,
            servings: 2,
            nutrition: {},
            nutritionSource: 'manual',
          })
        : undefined
      await ctx.db.insert('plannedDinners', {
        groupId: w.groupId,
        date: TODAY,
        slot: 'dinner',
        title: meal.title,
        ...(recipeId ? { recipeId } : {}),
        ...(meal.eaterIds ? { eaterIds: meal.eaterIds } : {}),
      })
    })
  }

  test('nothing planned', async () => {
    const w = await world()
    expect((await w.read()).tonight).toEqual({ meal: null })
  })

  test('a meal with a recipe opens the recipe and takes its time', async () => {
    const w = await world()
    await plan(w, { title: 'Lasagne', recipe: true })
    const { tonight } = await w.read()
    expect(tonight?.meal).toMatchObject({
      title: 'Lasagne',
      prepMinutes: 45,
      eaters: ['Alice', 'Bob'],
    })
    expect(tonight?.meal?.recipeId).not.toBeNull()
  })

  test('a typed-in meal has no recipe, and its own eaters', async () => {
    const w = await world()
    await plan(w, { title: 'Leftovers', eaterIds: [w.alice] })
    const { tonight } = await w.read()
    expect(tonight?.meal).toMatchObject({
      title: 'Leftovers',
      recipeId: null,
      eaters: ['Alice'],
    })
  })

  test('a deleted recipe falls back to the meal itself', async () => {
    const w = await world()
    await plan(w, { title: 'Soup', recipe: true })
    await w.t.run(async (ctx) => {
      const recipe = await ctx.db.query('recipes').first()
      if (recipe) await ctx.db.delete(recipe._id)
    })
    expect((await w.read()).tonight?.meal?.recipeId).toBeNull()
  })

  test('hidden on a day whose dinner is off', async () => {
    const w = await world()
    await w.t.run(async (ctx) => {
      await ctx.db.insert('mealPreferences', {
        groupId: w.groupId,
        updatedBy: w.alice,
        updatedAt: NOW,
        slots: {
          breakfast: { enabled: false, days: [] },
          lunch: { enabled: false, days: [] },
          // Monday to Tuesday only: Wednesday's dinner is off.
          dinner: { enabled: true, days: [0, 1] },
        },
      })
    })
    expect((await w.read()).tonight).toBeNull()
  })
})

describe('home.day groceries', () => {
  test('counts what is on each grocery list today, and leaves out the rest', async () => {
    const w = await world()
    await w.t.run(async (ctx) => {
      const list = (name: string, order: number, kind?: 'groceries') =>
        ctx.db.insert('taskLists', {
          groupId: w.groupId,
          name,
          provider: 'local',
          order,
          ...(kind ? { kind } : {}),
        })
      const weekly = await list('Weekly shop', 0, 'groceries')
      const empty = await list('Market', 1, 'groceries')
      const chores = await list('Chores', 2)
      const item = (listId: Id<'taskLists'>, title: string, done = false) =>
        ctx.db.insert('tasks', {
          listId,
          title,
          done,
          createdBy: w.alice,
          order: 0,
        })
      await item(weekly, 'Milk')
      await item(weekly, 'Bread')
      await item(weekly, 'Eggs', true)
      await item(empty, 'Apples', true)
      await item(chores, 'Bins')
    })
    expect((await w.read()).groceries).toEqual([
      expect.objectContaining({ name: 'Weekly shop', open: 2 }),
    ])
  })
})

describe('home.day setup', () => {
  test('a new Group lists its steps; they tick themselves', async () => {
    const w = await world({ withBob: false })
    expect((await w.read()).setup).toEqual({
      invite: false,
      dinner: false,
      calendar: false,
    })
    await w.t.run(async (ctx) => {
      await seedMember(ctx, w.groupId, w.bob)
      await ctx.db.insert('calendars', {
        groupId: w.groupId,
        name: 'Family',
        source: 'local',
        createdBy: w.alice,
      })
    })
    expect((await w.read()).setup).toEqual({
      invite: true,
      dinner: false,
      calendar: true,
    })
  })

  test('gone once every step is done', async () => {
    const w = await world()
    await w.t.run(async (ctx) => {
      await ctx.db.insert('calendars', {
        groupId: w.groupId,
        name: 'Family',
        source: 'local',
        createdBy: w.alice,
      })
      await ctx.db.insert('plannedDinners', {
        groupId: w.groupId,
        date: '2026-12-20',
        slot: 'dinner',
        title: 'Pancakes',
      })
    })
    expect((await w.read()).setup).toBeNull()
  })

  test('gone from the 14th day on', async () => {
    const w = await world()
    expect((await w.read(asAlice, '2026-12-29')).setup).not.toBeNull()
    expect((await w.read(asAlice, '2026-12-30')).setup).toBeNull()
  })

  test('a Group older than 14 days never shows it', async () => {
    vi.setSystemTime(NOW - 20 * DAY)
    const w = await world()
    vi.setSystemTime(NOW)
    expect((await w.read()).setup).toBeNull()
  })

  test('hiding it holds for that Member in that Group only', async () => {
    const w = await world()
    await w.t
      .withIdentity(asAlice)
      .mutation(api.home.hideSetup, { groupSlug: 'house' })
    expect((await w.read()).setup).toBeNull()
    expect((await w.read(asBob)).setup).not.toBeNull()
    const stored = await w.t.run((ctx) => ctx.db.get(w.aliceMembership))
    expect(stored?.homeSetupDismissedAt).toBeGreaterThanOrEqual(NOW)
  })

  test('a non-member cannot hide it', async () => {
    const w = await world()
    await expect(
      w.t
        .withIdentity(asCarol)
        .mutation(api.home.hideSetup, { groupSlug: 'house' }),
    ).rejects.toSatisfy((error) => readGroupRefusal(error) === 'not-a-member')
  })
})
