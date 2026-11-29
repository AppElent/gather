import { describe, expect, test } from 'vitest'
import { seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'

const alice = {
  subject: 'overlay_alice',
  name: 'Alice',
  email: 'alice@example.com',
}
const bob = { subject: 'overlay_bob', name: 'Bob', email: 'bob@example.com' }
const outsider = {
  subject: 'overlay_outsider',
  name: 'Olga',
  email: 'olga@example.com',
}

const home = 'overlay-home'
const window = { groupSlug: home, from: '2026-11-01', toExclusive: '2026-12-01' }

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const bobId = await ctx.db.insert('users', {
      clerkId: bob.subject,
      name: bob.name,
      email: bob.email,
    })
    const outsiderId = await ctx.db.insert('users', {
      clerkId: outsider.subject,
      name: outsider.name,
      email: outsider.email,
    })
    const group = await seedGroup(ctx, {
      name: 'Home',
      slug: home,
      inviteCode: home,
    })
    const other = await seedGroup(ctx, {
      name: 'Other',
      slug: 'overlay-other',
      inviteCode: 'overlay-other',
    })
    await seedMember(ctx, group, aliceId, 'admin')
    await seedMember(ctx, group, bobId, 'member')
    await seedMember(ctx, other, outsiderId, 'admin')
    const recipeId = await ctx.db.insert('recipes', {
      groupId: group,
      sharedGroupIds: [],
      createdByUserId: aliceId,
      title: 'Stamppot',
      ingredients: [],
      steps: [],
      tags: [],
    })
    await ctx.db.insert('plannedDinners', {
      groupId: group,
      date: '2026-11-27',
      slot: 'dinner',
      title: 'Stamppot',
      recipeId,
    })
    await ctx.db.insert('plannedDinners', {
      groupId: group,
      date: '2026-11-27',
      slot: 'lunch',
      title: 'Soup',
    })
    await ctx.db.insert('plannedDinners', {
      groupId: group,
      date: '2026-12-02',
      slot: 'dinner',
      title: 'Outside the window',
    })
    await ctx.db.insert('plannedDinners', {
      groupId: other,
      date: '2026-11-27',
      slot: 'dinner',
      title: 'Another Group',
    })
    const list = await ctx.db.insert('taskLists', {
      groupId: group,
      name: 'Home',
      provider: 'local',
      order: 0,
    })
    const otherList = await ctx.db.insert('taskLists', {
      groupId: other,
      name: 'Other',
      provider: 'local',
      order: 0,
    })
    const task = (
      listId: typeof list,
      title: string,
      dueDate?: string,
      done = false,
    ) =>
      ctx.db.insert('tasks', {
        listId,
        title,
        done,
        createdBy: aliceId,
        order: 0,
        ...(dueDate ? { dueDate } : {}),
      })
    const binId = await task(list, 'Green bin out', '2026-11-27')
    await task(list, 'Already done', '2026-11-28', true)
    await task(list, 'No due date')
    await task(list, 'Next month', '2026-12-01')
    await task(otherList, 'Not ours', '2026-11-27')
    return { aliceId, bobId, group, recipeId, list, binId }
  })
  return { t, ...ids }
}

describe('calendar overlay (APP-343)', () => {
  test('is off until a Member turns it on, and per Member', async () => {
    const { t } = await seed()
    const asAlice = t.withIdentity(alice)
    const asBob = t.withIdentity(bob)
    expect(
      (await asAlice.query(api.calendar.preferences, { groupSlug: home }))
        .overlays,
    ).toEqual({ meals: false, tasks: false })
    expect(await asAlice.query(api.calendar.overlay, window)).toEqual({
      meals: [],
      tasks: [],
    })

    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: true },
    })
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { tasks: true },
    })
    expect(
      (await asAlice.query(api.calendar.preferences, { groupSlug: home }))
        .overlays,
    ).toEqual({ meals: true, tasks: true })
    expect(
      (await asBob.query(api.calendar.preferences, { groupSlug: home }))
        .overlays,
    ).toEqual({ meals: false, tasks: false })
    expect(await asBob.query(api.calendar.overlay, window)).toEqual({
      meals: [],
      tasks: [],
    })
  })

  test("shows only the window's dinners and due tasks of this Group", async () => {
    const { t, recipeId, list, binId } = await seed()
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: true, tasks: true },
    })
    const result = await asAlice.query(api.calendar.overlay, window)
    expect(result.meals).toEqual([
      expect.objectContaining({
        date: '2026-11-27',
        title: 'Stamppot',
        recipeId,
      }),
    ])
    expect(
      result.tasks.map((task) => [task.title, task.dueDate, task.done]),
    ).toEqual(
      expect.arrayContaining([
        ['Green bin out', '2026-11-27', false],
        ['Already done', '2026-11-28', true],
      ]),
    )
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks.find((task) => task.id === binId)?.listId).toBe(list)
  })

  test('turning one switch off keeps the other', async () => {
    const { t } = await seed()
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: true, tasks: true },
    })
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: false },
    })
    const result = await asAlice.query(api.calendar.overlay, window)
    expect(result.meals).toEqual([])
    expect(result.tasks).toHaveLength(2)
  })

  test('refuses a window over 62 days and a caller outside the Group', async () => {
    const { t } = await seed()
    await expect(
      t.withIdentity(alice).query(api.calendar.overlay, {
        groupSlug: home,
        from: '2026-01-01',
        toExclusive: '2026-06-01',
      }),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(outsider).query(api.calendar.overlay, window),
    ).rejects.toThrow()
  })

  test('a task ticked from the calendar is done in its list', async () => {
    const { t, binId } = await seed()
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: false, tasks: true },
    })
    await asAlice.mutation(api.tasks.toggleDone, {
      taskId: binId,
      groupSlug: home,
      today: '2026-11-27',
    })
    const result = await asAlice.query(api.calendar.overlay, window)
    expect(result.tasks.find((task) => task.id === binId)?.done).toBe(true)
  })

  test('a parent carries its subtasks, so the tick asks as in Tasks', async () => {
    const { t, binId, list, aliceId } = await seed()
    await t.run(async (ctx) => {
      for (const done of [false, true])
        await ctx.db.insert('tasks', {
          listId: list,
          title: done ? 'Rinse it' : 'Wheel it out',
          done,
          createdBy: aliceId,
          order: 0,
          parentTaskId: binId,
        })
    })
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.calendar.setPreferences, {
      groupSlug: home,
      overlays: { meals: false, tasks: true },
    })
    const before = await asAlice.query(api.calendar.overlay, window)
    expect(before.tasks.find((task) => task.id === binId)).toMatchObject({
      repeats: false,
      subtasks: { total: 2, done: 1 },
    })
    // "Complete all" from the calendar ticks the open subtask too.
    await asAlice.mutation(api.tasks.toggleDone, {
      taskId: binId,
      groupSlug: home,
      today: '2026-11-27',
      withSubtasks: true,
    })
    const children = await t.run((ctx) =>
      ctx.db
        .query('tasks')
        .withIndex('by_parent', (q) => q.eq('parentTaskId', binId))
        .collect(),
    )
    expect(children.every((child) => child.done)).toBe(true)
  })
})
