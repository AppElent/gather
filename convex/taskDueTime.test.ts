import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { alice, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * A task's optional due time (APP-1259), through the real mutations. See
 * designs/tasks/APP-1259-data-model.md. The Group has no time zone, so its
 * clock is the Netherlands': 10:00 UTC on Thursday 19 November is 11:00.
 */

const SLUG = 'jansen'
const NOW = Date.UTC(2026, 10, 19, 10, 0)
const AMSTERDAM = 'Europe/Amsterdam'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: [] })),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function seed() {
  const t = testConvex()
  const { aliceId } = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: 'Alice',
      email: alice.email,
    })
    const groupId = await seedGroup(ctx, { name: 'Jansen', slug: SLUG })
    await seedMember(ctx, groupId, aliceId, 'admin')
    return { aliceId }
  })
  const as = t.withIdentity(alice)
  const listId = await as.mutation(api.taskLists.create, {
    groupSlug: SLUG,
    name: 'Huishouden',
    provider: 'local',
  })
  const groceryId = await as.mutation(api.taskLists.create, {
    groupSlug: SLUG,
    name: 'Boodschappen',
    provider: 'local',
    kind: 'groceries',
  })
  const row = (taskId: Id<'tasks'>) =>
    t.run(async (ctx) => await ctx.db.get(taskId))
  const queued = () =>
    t.run(async (ctx) => await ctx.db.query('scheduledNotifications').collect())
  return { t, as, aliceId, listId, groceryId, row, queued }
}

describe('adding a task with a due time', () => {
  test('keeps the time beside the date', async () => {
    const { as, listId, row } = await seed()
    const taskId = await as.mutation(api.tasks.add, {
      listId,
      groupSlug: SLUG,
      title: 'Bellen',
      dueDate: '2026-11-20',
      dueTime: '14:00',
    })
    expect(await row(taskId)).toMatchObject({
      dueDate: '2026-11-20',
      dueTime: '14:00',
    })
    // Adding a time sets no reminder.
    expect((await row(taskId))?.reminder).toBeUndefined()
  })

  test('is refused without a date or with a time that is not HH:MM', async () => {
    const { as, listId } = await seed()
    await expect(
      as.mutation(api.tasks.add, {
        listId,
        groupSlug: SLUG,
        title: 'Bellen',
        dueTime: '14:00',
      }),
    ).rejects.toMatchObject({ data: { kind: 'tasks:due-time-without-date' } })
    await expect(
      as.mutation(api.tasks.add, {
        listId,
        groupSlug: SLUG,
        title: 'Bellen',
        dueDate: '2026-11-20',
        dueTime: '24:00',
      }),
    ).rejects.toMatchObject({ data: { kind: 'tasks:not-due-time' } })
  })

  test('drops the time on a grocery list', async () => {
    const { as, groceryId, row } = await seed()
    const taskId = await as.mutation(api.tasks.add, {
      listId: groceryId,
      groupSlug: SLUG,
      title: 'melk',
      dueDate: '2026-11-20',
      dueTime: '14:00',
    })
    expect((await row(taskId))?.dueTime).toBeUndefined()
  })
})

describe('changing a task', () => {
  async function timed() {
    const s = await seed()
    const taskId = await s.as.mutation(api.tasks.add, {
      listId: s.listId,
      groupSlug: SLUG,
      title: 'Bellen',
      dueDate: '2026-11-20',
      dueTime: '14:00',
    })
    return { ...s, taskId }
  }

  test('an app that sends no time keeps it, also when the date moves', async () => {
    const { as, taskId, row } = await timed()
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueDate: '2026-11-23',
      title: 'Bellen met de huisarts',
    })
    expect(await row(taskId)).toMatchObject({
      dueDate: '2026-11-23',
      dueTime: '14:00',
    })
  })

  test('a cleared date clears the time; null clears only the time', async () => {
    const { as, taskId, row } = await timed()
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueTime: null,
    })
    expect(await row(taskId)).toMatchObject({ dueDate: '2026-11-20' })
    expect((await row(taskId))?.dueTime).toBeUndefined()

    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueTime: '09:30',
    })
    expect((await row(taskId))?.dueTime).toBe('09:30')
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueDate: null,
    })
    const cleared = await row(taskId)
    expect(cleared?.dueDate).toBeUndefined()
    expect(cleared?.dueTime).toBeUndefined()
  })

  test('a time without a date is refused', async () => {
    const { as, listId } = await seed()
    const taskId = await as.mutation(api.tasks.add, {
      listId,
      groupSlug: SLUG,
      title: 'Ooit',
    })
    await expect(
      as.mutation(api.tasks.update, {
        taskId,
        groupSlug: SLUG,
        dueTime: '10:00',
      }),
    ).rejects.toMatchObject({ data: { kind: 'tasks:due-time-without-date' } })
  })

  test('moving it to a grocery list drops the time', async () => {
    const { as, taskId, groceryId, row } = await timed()
    await as.mutation(api.tasks.moveToList, {
      taskId,
      groupSlug: SLUG,
      listId: groceryId,
    })
    expect((await row(taskId))?.dueTime).toBeUndefined()
  })

  test('a repeating task keeps its time when completed', async () => {
    const { as, listId, row } = await seed()
    const taskId = await as.mutation(api.tasks.add, {
      listId,
      groupSlug: SLUG,
      title: 'Kliko aan de straat',
      dueDate: '2026-11-21',
      dueTime: '07:00',
      repeat: { mode: 'fixed', unit: 'week', every: 1, weekdays: [6] },
    })
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      done: true,
      occurrence: '2026-11-21',
    })
    expect(await row(taskId)).toMatchObject({
      dueDate: '2026-11-28',
      dueTime: '07:00',
      done: false,
    })
  })
})

describe('a reminder at the due time', () => {
  async function reminded(time: string) {
    const s = await seed()
    const taskId = await s.as.mutation(api.tasks.add, {
      listId: s.listId,
      groupSlug: SLUG,
      title: 'Bellen',
      dueDate: '2026-11-20',
      dueTime: '14:00',
    })
    await s.as.mutation(api.tasks.setReminder, {
      taskId,
      groupSlug: SLUG,
      reminder: { date: '2026-11-20', time, timeZone: AMSTERDAM },
    })
    return { ...s, taskId }
  }

  test('follows a changed due time, and stays one send', async () => {
    const { as, taskId, row, queued } = await reminded('14:00')
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueDate: '2026-11-21',
      dueTime: '16:30',
    })
    expect((await row(taskId))?.reminder).toMatchObject({
      date: '2026-11-21',
      time: '16:30',
      timeZone: AMSTERDAM,
    })
    const sends = await queued()
    expect(sends).toHaveLength(1)
    expect(sends[0]?.at).toBe(Date.parse('2026-11-21T15:30:00Z'))
  })

  test('a reminder at another moment stays where it was chosen', async () => {
    const { as, taskId, row } = await reminded('09:00')
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueTime: '16:30',
    })
    expect((await row(taskId))?.reminder).toMatchObject({
      date: '2026-11-20',
      time: '09:00',
    })
  })

  test('clearing the time leaves the reminder', async () => {
    const { as, taskId, row } = await reminded('14:00')
    await as.mutation(api.tasks.update, {
      taskId,
      groupSlug: SLUG,
      dueTime: null,
    })
    expect((await row(taskId))?.reminder).toMatchObject({
      date: '2026-11-20',
      time: '14:00',
    })
  })
})
