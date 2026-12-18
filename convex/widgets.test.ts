/**
 * What the phone's Home Screen widgets read (APP-1256): today and tomorrow,
 * and the grocery list, for a Member of the Group only.
 */
import { addDays, todayIn } from '@gather/core/civil-date'
import { describe, expect, test } from 'vitest'
import { alice, bob, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

const ZONE = 'Europe/Amsterdam'

async function seed() {
  const t = testConvex()
  const today = todayIn(ZONE)
  const tomorrow = addDays(today, 1)
  const ids = await t.run(async (ctx) => {
    const noor = await ctx.db.insert('users', { clerkId: alice.subject, name: alice.name, email: alice.email })
    await ctx.db.insert('users', { clerkId: bob.subject, name: bob.name, email: bob.email })
    const groupId = await seedGroup(ctx, { name: 'Familie Jansen', slug: 'jansen', timeZone: ZONE })
    await seedMember(ctx, groupId, noor, 'admin')

    const calendar = await ctx.db.insert('calendars', { groupId, name: 'Gezin', source: 'local', createdBy: noor })
    const event = (date: string, title: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('calendarEvents', { calendarId: calendar, title, date, createdBy: noor, ...extra })
    await event(today, 'Zwemles', { startMinutes: 930, endMinutes: 990, location: 'Het Bad' })
    await event(tomorrow, 'Tandarts', { startMinutes: 495, endMinutes: 540 })

    const recipe = await ctx.db.insert('recipes', {
      groupId,
      sharedGroupIds: [],
      createdByUserId: noor,
      title: 'Pasta pesto',
      ingredients: [],
      steps: [],
      tags: [],
      servings: 2,
      nutrition: {},
    })
    await ctx.db.insert('plannedDinners', { groupId, date: today, slot: 'dinner', title: 'Oude titel', recipeId: recipe })
    await ctx.db.insert('plannedDinners', { groupId, date: today, slot: 'lunch', title: 'Broodjes' })

    const chores = await ctx.db.insert('taskLists', { groupId, name: 'Huis', provider: 'local', order: 1 })
    const task = (listId: Id<'taskLists'>, title: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', { listId, title, done: false, createdBy: noor, order: 0, ...extra })
    await task(chores, 'Kliko aan de straat', { dueDate: today })
    await task(chores, 'Planten water geven', { dueDate: addDays(today, -2) })
    await task(chores, 'Morgen', { dueDate: tomorrow })

    const ah = await ctx.db.insert('taskLists', { groupId, name: 'Albert Heijn', provider: 'local', order: 0, kind: 'groceries' })
    const market = await ctx.db.insert('taskLists', { groupId, name: 'Markt', provider: 'local', order: 2, kind: 'groceries' })
    await task(ah, 'Kaas', { category: 'dairy', order: 1 })
    await task(ah, 'Basilicum', { category: 'produce', order: 0 })
    await task(ah, 'Al gekocht', { done: true })
    await task(market, 'Aardbeien', { category: 'produce' })
    return { groupId, recipe, market }
  })
  return { t, today, tomorrow, ...ids }
}

describe('widgets.snapshot', () => {
  test('reads today and tomorrow, and the first grocery list', async () => {
    const { t, today, tomorrow, recipe } = await seed()
    const answer = await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'jansen', today })

    expect(answer?.days.map((day) => day.date)).toEqual([today, tomorrow])
    const [first, second] = answer?.days ?? []
    expect(first?.events).toEqual([
      expect.objectContaining({ title: 'Zwemles', allDay: false, startMinutes: 930, endMinutes: 990 }),
    ])
    // No place or note leaves the server.
    expect(first?.events[0]).not.toHaveProperty('location')
    // Overdue first.
    expect(first?.tasks.map((task) => [task.title, task.overdue])).toEqual([
      ['Planten water geven', true],
      ['Kliko aan de straat', false],
    ])
    expect(first).toMatchObject({ taskCount: 2, overdueCount: 1 })
    // The live Recipe's title, and only dinner.
    expect(first?.dinner).toEqual({ title: 'Pasta pesto', recipeId: recipe })
    // Tomorrow, today's open tasks are overdue too.
    expect(second?.events.map((event) => event.title)).toEqual(['Tandarts'])
    expect(second).toMatchObject({ taskCount: 3, overdueCount: 2, dinner: null })

    // The list's aisle order, open items only.
    expect(answer?.groceries).toEqual({ name: 'Albert Heijn', open: 2, items: ['Basilicum', 'Kaas'] })
  })

  test('reads the grocery list this phone last used, if it is one of the Group', async () => {
    const { t, today, market } = await seed()
    const as = t.withIdentity(alice)
    const named = await as.query(api.widgets.snapshot, { groupSlug: 'jansen', today, groceryListId: market })
    expect(named?.groceries).toEqual({ name: 'Markt', open: 1, items: ['Aardbeien'] })
    const unknown = await as.query(api.widgets.snapshot, { groupSlug: 'jansen', today, groceryListId: 'nope' })
    expect(unknown?.groceries?.name).toBe('Albert Heijn')
  })

  test('names the series and the day of a repeating event, so a tap opens it', async () => {
    const { t, today, groupId } = await seed()
    const yesterday = addDays(today, -1)
    const series = await t.run(async (ctx) => {
      const calendar = await ctx.db
        .query('calendars')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .first()
      if (!calendar) throw new Error('no calendar')
      return await ctx.db.insert('calendarEvents', {
        calendarId: calendar._id,
        title: 'Ochtendloop',
        date: yesterday,
        startMinutes: 420,
        endMinutes: 450,
        createdBy: calendar.createdBy,
        repeat: { ends: { never: true }, every: 1, unit: 'day' },
      })
    })
    const answer = await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'jansen', today })
    const run = answer?.days[0]?.events.find((event) => event.title === 'Ochtendloop')
    expect(run).toMatchObject({ id: series, occurrenceDate: today })
    const once = answer?.days[0]?.events.find((event) => event.title === 'Zwemles')
    expect(once?.occurrenceDate).toBeNull()
  })

  test('turns a timed task late with its day, as the answer holds no minute', async () => {
    const { t, today, groupId } = await seed()
    await t.run(async (ctx) => {
      const list = await ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .filter((q) => q.eq(q.field('name'), 'Huis'))
        .first()
      const user = await ctx.db.query('users').first()
      if (!list || !user) throw new Error('no list')
      await ctx.db.insert('tasks', {
        listId: list._id,
        title: 'Vroeg op pad',
        done: false,
        createdBy: user._id,
        order: 0,
        dueDate: today,
        dueTime: '00:01',
      })
    })
    const answer = await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'jansen', today })
    const [first, second] = answer?.days ?? []
    expect(first?.tasks.find((task) => task.title === 'Vroeg op pad')?.overdue).toBe(false)
    expect(second?.tasks.find((task) => task.title === 'Vroeg op pad')?.overdue).toBe(true)
  })

  test('answers nothing to someone outside the Group, or for no day', async () => {
    const { t, today } = await seed()
    expect(await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'jansen', today: 'morgen' })).toBeNull()
    expect(await t.withIdentity(bob).query(api.widgets.snapshot, { groupSlug: 'jansen', today })).toBeNull()
    expect(await t.query(api.widgets.snapshot, { groupSlug: 'jansen', today })).toBeNull()
    expect(await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'nergens', today })).toBeNull()
    expect(await t.withIdentity(alice).query(api.widgets.snapshot, { groupSlug: 'x'.repeat(500), today })).toBeNull()
  })
})
