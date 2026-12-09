import { waitsToRepeat } from '@gather/core/grocery-list'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { alice, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Coming back later (APP-987): what a waiting repeating grocery item's
 * actions send, and their undos, through `tasks.bringForward` and
 * `tasks.update`. The clients send exactly these.
 */

const SLUG = 'jansen'
const TODAY = '2026-11-20'
/** Every month on the 31st, waiting on the 30th: the rule a re-anchor breaks. */
const MONTHLY = { mode: 'fixed', unit: 'month', every: 1, monthDay: 31 } as const

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const groupId = await seedGroup(ctx, { name: SLUG, slug: SLUG })
    await seedMember(ctx, groupId, aliceId, 'admin')
    const groceries = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Boodschappen',
      provider: 'local',
      order: 0,
    })
    await ctx.db.patch(groupId, { groceryListId: groceries })
    const item = await ctx.db.insert('tasks', {
      listId: groceries,
      title: 'Koffie',
      done: false,
      createdBy: aliceId,
      order: 0,
      dueDate: '2026-11-30',
      repeat: MONTHLY,
    })
    // Checked once, so it waits for its date (APP-988).
    await ctx.db.insert('taskCompletions', {
      groupId,
      taskId: item,
      completedBy: aliceId,
      completedAt: Date.now(),
      completedOn: '2026-10-31',
      nextDueDate: '2026-11-30',
    })
    return { groceries, item }
  })
  return { t, as: t.withIdentity(alice), ...ids }
}

async function listed(
  { as, groceries }: Awaited<ReturnType<typeof seed>>,
  item: Id<'tasks'>,
) {
  const rows = await as.query(api.tasks.listByList, {
    groupSlug: SLUG,
    listId: groceries,
  })
  return rows.find((row) => row._id === item)!
}

async function completionCount(
  { t }: Awaited<ReturnType<typeof seed>>,
  item: Id<'tasks'>,
) {
  return await t.run(
    async (ctx) =>
      (
        await ctx.db
          .query('taskCompletions')
          .withIndex('by_task', (q) => q.eq('taskId', item))
          .collect()
      ).length,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a waiting grocery item (APP-987)', () => {
  test('the list query marks it, so the section can show it', async () => {
    const seeded = await seed()
    expect(waitsToRepeat(await listed(seeded, seeded.item), TODAY)).toBe(true)
  })

  test('Put on the list now, then Undo: it waits again with its rule intact', async () => {
    const seeded = await seed()
    const { as, item } = seeded
    await as.mutation(api.tasks.bringForward, { groupSlug: SLUG, taskId: item })
    expect(waitsToRepeat(await listed(seeded, item), TODAY)).toBe(false)

    await as.mutation(api.tasks.update, {
      groupSlug: SLUG,
      taskId: item,
      dueDate: '2026-11-30',
      repeat: MONTHLY,
    })
    const back = await listed(seeded, item)
    expect(back).toMatchObject({ done: false, dueDate: '2026-11-30' })
    expect(back.repeat).toEqual(MONTHLY)
    expect(waitsToRepeat(back, TODAY)).toBe(true)
  })

  test('Stop repeating makes it a plain checked item, and Undo makes it wait again', async () => {
    const seeded = await seed()
    const { as, item } = seeded
    const before = await completionCount(seeded, item)

    await as.mutation(api.tasks.update, {
      groupSlug: SLUG,
      taskId: item,
      repeat: null,
      done: true,
      dueDate: null,
    })
    const stopped = await listed(seeded, item)
    expect(stopped.done).toBe(true)
    expect(stopped.doneAt).toBeTypeOf('number')
    expect(stopped.repeat).toBeUndefined()
    expect(stopped.dueDate).toBeUndefined()
    // Checking it now completes no occurrence: there is no rule to move on.
    expect(await completionCount(seeded, item)).toBe(before)
    expect(waitsToRepeat(stopped, TODAY)).toBe(false)

    await as.mutation(api.tasks.update, {
      groupSlug: SLUG,
      taskId: item,
      repeat: MONTHLY,
      dueDate: '2026-11-30',
      done: false,
    })
    const back = await listed(seeded, item)
    expect(back).toMatchObject({ done: false, dueDate: '2026-11-30' })
    expect(back.doneAt).toBeUndefined()
    expect(back.repeat).toEqual(MONTHLY)
    expect(waitsToRepeat(back, TODAY)).toBe(true)
  })
})
