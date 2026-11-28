/**
 * Gather TV's dashboard query (APP-647): what one Group's today and this week
 * reads as, for the TV's read-only identity (ADR-0053).
 */
import { addDays, todayIn } from '@gather/core/civil-date'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { alice, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { TV_GROCERY_ITEMS } from './tv'

const DEPLOYMENT = 'https://tv-dash-123.convex.cloud'
const ZONE = 'Europe/Amsterdam'
const person = { subject: 'user_tv_noor', name: 'Noor Jansen', email: 'n@example.com' }

afterEach(() => {
  vi.unstubAllEnvs()
})

async function seed() {
  vi.stubEnv('CONVEX_CLOUD_URL', DEPLOYMENT)
  const t = testConvex()
  const today = todayIn(ZONE)
  const ids = await t.run(async (ctx) => {
    const noor = await ctx.db.insert('users', {
      clerkId: person.subject,
      name: person.name,
      email: person.email,
    })
    const sam = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: 'Sam de Vries',
      email: alice.email,
    })
    const groupId = await seedGroup(ctx, {
      name: 'Familie Jansen',
      slug: 'jansen',
      timeZone: ZONE,
    })
    await seedMember(ctx, groupId, noor, 'admin')
    await seedMember(ctx, groupId, sam)
    // A Group Noor is not in.
    const otherId = await seedGroup(ctx, { name: 'Elsewhere', slug: 'elsewhere' })
    const grant = await ctx.db.insert('tvGrants', {
      userId: noor,
      keyHash: 'tv-dash',
      name: 'Woonkamer',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
    })

    const calendar = await ctx.db.insert('calendars', {
      groupId,
      name: 'Gezin',
      source: 'local',
      createdBy: noor,
    })
    const event = (
      date: string,
      title: string,
      extra: { startMinutes?: number; endMinutes?: number; allDay?: boolean; assigneeIds?: Id<'users'>[] } = {},
    ) => ctx.db.insert('calendarEvents', { calendarId: calendar, title, date, createdBy: noor, ...extra })
    await event(today, 'Voetbaltraining', { startMinutes: 19 * 60 + 30, endMinutes: 21 * 60, assigneeIds: [sam] })
    await event(today, 'Zwemles', { startMinutes: 15 * 60 + 30, endMinutes: 16 * 60 + 30, assigneeIds: [noor, noor] })
    await event(addDays(today, 1), 'Oma jarig', { allDay: true })
    await event(addDays(today, 1), 'Tandarts', { startMinutes: 8 * 60 + 15, endMinutes: 9 * 60 })
    await event(addDays(today, 2), 'Overmorgen', { startMinutes: 600, endMinutes: 660 })
    await event(addDays(today, -1), 'Gisteren', { startMinutes: 600, endMinutes: 660 })

    await ctx.db.insert('plannedDinners', { groupId, date: today, slot: 'dinner', title: 'Pasta pesto', prepMinutes: 30 })
    await ctx.db.insert('plannedDinners', { groupId, date: today, slot: 'lunch', title: 'Broodjes' })
    await ctx.db.insert('plannedDinners', { groupId, date: addDays(today, 6), slot: 'dinner', title: 'Pizza' })
    await ctx.db.insert('plannedDinners', { groupId, date: addDays(today, 7), slot: 'dinner', title: 'Te ver' })
    await ctx.db.insert('plannedDinners', { groupId, date: addDays(today, -1), slot: 'dinner', title: 'Gisteren' })

    const groceries = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Albert Heijn',
      provider: 'local',
      order: 0,
      kind: 'groceries',
    })
    await ctx.db.patch(groupId, { groceryListId: groceries })
    const item = (title: string, order: number, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', { listId: groceries, title, done: false, createdBy: noor, order, ...extra })
    const basil = await item('Basilicum', 0, { category: 'produce', quantity: 1, unit: 'bos' })
    await item('Melk', 1, { category: 'dairy', quantity: 2 })
    await item('Kipfilet', 2, { category: 'meat_fish', quantity: 500, unit: 'g' })
    await item('Wc-papier', 3, { category: 'household' })
    await item('Eieren', 4, { category: 'dairy', quantity: 10 })
    await item('Brood', 5, { category: 'bakery' })
    await item('Kaas', 6, { category: 'dairy' })
    await item('Al gekocht', 7, { done: true })

    const chores = await ctx.db.insert('taskLists', { groupId, name: 'Huis', provider: 'local', order: 1 })
    const wishlist = await ctx.db.insert('taskLists', { groupId, name: 'Wensen', provider: 'local', order: 2, kind: 'wishlist' })
    const task = (listId: Id<'taskLists'>, title: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', { listId, title, done: false, createdBy: noor, order: 0, ...extra })
    await task(chores, 'Kliko aan de straat', { dueDate: today, assigneeId: sam })
    await task(chores, 'Planten water geven', { dueDate: addDays(today, -2) })
    await task(chores, 'Volgende week', { dueDate: addDays(today, 3) })
    await task(chores, 'Ooit', {})
    await task(chores, 'Al gedaan', { dueDate: today, done: true })
    await task(wishlist, 'Fiets', { dueDate: today })
    // A grocery item with a due date stays in the groceries panel.
    await task(groceries, 'Verjaardagstaart', { dueDate: today, order: 8 })

    return { noor, sam, groupId, otherId, grant, basil }
  })
  const tv = { ...person, issuer: DEPLOYMENT, client_id: 'tv_client', scope: 'gather:read', grant: ids.grant }
  return { t, today, tv, ...ids }
}

describe('tv.dashboard', () => {
  test('reads one Group’s today and this week for the TV', async () => {
    const { t, today, tv } = await seed()
    const answer = await t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'jansen', today })

    expect(answer.today).toBe(today)
    expect(answer.events.map((event) => [event.date, event.title, event.who])).toEqual([
      [today, 'Zwemles', ['Noor']],
      [today, 'Voetbaltraining', ['Sam']],
      [addDays(today, 1), 'Oma jarig', []],
      [addDays(today, 1), 'Tandarts', []],
    ])
    expect(answer.events[2]).toMatchObject({ allDay: true })
    expect(answer.events[2]).not.toHaveProperty('startMinutes')
    expect(answer.events[0]).toMatchObject({ allDay: false, startMinutes: 930, endMinutes: 990 })

    expect(answer.meals).toEqual([
      { date: today, title: 'Pasta pesto', prepMinutes: 30 },
      { date: addDays(today, 6), title: 'Pizza' },
    ])

    expect(answer.groceries?.listName).toBe('Albert Heijn')
    // In the default walking order: produce, bakery, meat, dairy, …
    expect(answer.groceries?.items.map((item) => item.title)).toHaveLength(TV_GROCERY_ITEMS)
    expect(answer.groceries?.items[0]).toMatchObject({ title: 'Basilicum', quantity: 1, unit: 'bos' })
    expect(answer.groceries?.items.map((item) => item.title)).not.toContain('Al gekocht')
    expect(answer.groceries?.more).toBe(3)

    expect(answer.tasks).toEqual([
      expect.objectContaining({ title: 'Planten water geven', dueDate: addDays(today, -2) }),
      expect.objectContaining({ title: 'Kliko aan de straat', dueDate: today, assignee: 'Sam' }),
    ])
    expect(answer.moreTasks).toBe(0)
  })

  test('an item ticked off on the phone is gone from the next answer', async () => {
    const { t, today, tv, basil } = await seed()
    await t.withIdentity(person).mutation(api.tasks.toggleDone, { taskId: basil, groupSlug: 'jansen', today })
    const answer = await t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'jansen', today })
    expect(answer.groceries?.items.map((item) => item.title)).not.toContain('Basilicum')
    expect(answer.groceries?.more).toBe(2)
  })

  test('only the Groups the person is in', async () => {
    const { t, today, tv } = await seed()
    await expect(
      t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'elsewhere', today }),
    ).rejects.toThrow()
  })

  test('empty panels for a Group with nothing in it', async () => {
    const { t, today, tv, noor } = await seed()
    await t.run(async (ctx) => {
      const groupId = await seedGroup(ctx, { name: 'Leeg', slug: 'leeg' })
      await seedMember(ctx, groupId, noor)
    })
    expect(
      await t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'leeg', today }),
    ).toEqual({ today, events: [], meals: [], groceries: null, tasks: [], moreTasks: 0 })
  })

  test('refuses a day that is not a date', async () => {
    const { t, tv } = await seed()
    await expect(
      t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'jansen', today: 'tomorrow' }),
    ).rejects.toThrow('Invalid date')
  })

  test('a signed-out TV reads nothing', async () => {
    const { t, today, tv, grant } = await seed()
    await t.run((ctx) => ctx.db.delete(grant))
    await expect(
      t.withIdentity(tv).query(api.tv.dashboard, { groupSlug: 'jansen', today }),
    ).rejects.toThrow()
  })
})
