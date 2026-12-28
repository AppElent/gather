import { mealDish } from '@gather/core/groceries'
import { clockMoment, taskReminderKey } from '@gather/core/task-reminders'
import { describe, expect, test } from 'vitest'
import { alice, carol, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Undo of a dinner's take-off puts back a removed item's due date, priority
 * and reminder (APP-2131): a grocery item can carry them from a task list it
 * was on.
 */

const SLUG = 'home'
/** Two days ahead, in UTC: near enough for the test scheduler's timers. */
const AHEAD = { date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10), time: '08:00', timeZone: 'UTC' }
const PASSED = { date: '2020-01-05', time: '08:00', timeZone: 'Europe/Amsterdam' }

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', { clerkId: alice.subject, name: alice.name, email: alice.email })
    const carolId = await ctx.db.insert('users', { clerkId: carol.subject, name: carol.name, email: carol.email })
    const home = await seedGroup(ctx, { name: 'Home', slug: SLUG })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, home, carolId, 'member')
    const list = await ctx.db.insert('taskLists', { groupId: home, name: 'Boodschappen', provider: 'local', order: 0 })
    await ctx.db.patch(home, { groceryListId: list })
    const recipe = (title: string) =>
      ctx.db.insert('recipes', {
        groupId: home,
        sharedGroupIds: [],
        createdByUserId: aliceId,
        title,
        ingredients: [],
        steps: [],
        tags: [],
        servings: 2,
        nutrition: {},
        nutritionSource: 'manual',
      })
    const puttanesca = await recipe('Pasta puttanesca')
    const curry = await recipe('Curry')
    const meal = (date: string, recipeId: Id<'recipes'>, title: string) =>
      ctx.db.insert('plannedDinners', { groupId: home, date, slot: 'dinner', recipeId, title })
    const wed = await meal('2027-01-06', puttanesca, 'Pasta puttanesca')
    const thu = await meal('2027-01-07', curry, 'Curry')
    const mon = await meal('2027-01-04', curry, 'Curry')
    return { aliceId, carolId, list, wed, thu, mon }
  })
  const as = t.withIdentity(alice)
  await as.mutation(api.groceryLines.add, {
    groupSlug: SLUG,
    listId: ids.list,
    source: 'Week menu',
    lines: [
      {
        title: 'Spaghetti',
        quantity: 300,
        unit: 'g',
        topUp: true,
        source: 'Pasta puttanesca · Wed',
        meals: [{ mealId: ids.wed, quantity: 300, unit: 'g', label: 'Pasta puttanesca · Wed' }],
      },
      {
        title: 'Kikkererwten',
        quantity: 4,
        unit: 'blik',
        topUp: true,
        source: 'Curry Mon, Curry Thu',
        meals: [
          { mealId: ids.mon, quantity: 2, unit: 'blik', label: 'Curry · Mon' },
          { mealId: ids.thu, quantity: 2, unit: 'blik', label: 'Curry · Thu' },
        ],
      },
    ],
  })
  return { t, as, ...ids }
}
type Seeded = Awaited<ReturnType<typeof seed>>

async function item(seeded: Seeded, title: string) {
  const rows = await seeded.t.run((ctx) =>
    ctx.db
      .query('tasks')
      .withIndex('by_list', (q) => q.eq('listId', seeded.list))
      .collect(),
  )
  return rows.find((row) => row.title === title)
}

/**
 * Gives the item a due date, a priority and a reminder (Alice's, or Carol's
 * with `forCarol`), as a task list would have.
 */
async function withDetails(seeded: Seeded, title: string, clock = AHEAD, { forCarol = false } = {}) {
  const task = await item(seeded, title)
  const userId = forCarol ? seeded.carolId : seeded.aliceId
  await seeded.t.run((ctx) =>
    ctx.db.patch(task!._id, { dueDate: '2027-01-05', priority: 1, reminder: { ...clock, userId } }),
  )
  if (clock === AHEAD)
    await seeded.t
      .withIdentity(forCarol ? carol : alice)
      .mutation(api.tasks.setReminder, { groupSlug: SLUG, taskId: task!._id, reminder: clock })
  return task!._id
}

/** The queued reminder sends for `taskId`, Alice's or another user's. */
async function sends(seeded: Seeded, taskId: Id<'tasks'>, userId: Id<'users'> = seeded.aliceId) {
  return await seeded.t.run((ctx) =>
    ctx.db
      .query('scheduledNotifications')
      .withIndex('by_user_and_key', (q) => q.eq('userId', userId).eq('dedupeKey', taskReminderKey(taskId)))
      .collect(),
  )
}

/** Removes the dinner and takes off everything its prompt offers. */
async function removeAndTakeOff(seeded: Seeded, mealId: Id<'plannedDinners'>) {
  const { as, t } = seeded
  const meal = await t.run((ctx) => ctx.db.get(mealId))
  const dish = mealDish({ recipeId: meal?.recipeId, mealEntryId: meal?.mealEntryId })
  const removed = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mealId })
  const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId, dish })
  const result = await as.mutation(api.mealGroceries.takeOff, {
    groupSlug: SLUG,
    mealId,
    dish,
    items: offer.map(({ taskId, listId, quantity, unit, change }) => ({
      taskId,
      listId,
      from: { ...(quantity !== undefined ? { quantity } : {}), ...(unit !== undefined ? { unit } : {}) },
      change,
    })) as never,
  })
  return { removed, taken: result.taken, result }
}

async function undo(seeded: Seeded, { removed, taken }: Awaited<ReturnType<typeof removeAndTakeOff>>) {
  return await seeded.as.mutation(api.mealPlan.restore, { groupSlug: SLUG, ...removed, groceries: taken })
}

describe('Undo of a take-off keeps task details (APP-2131)', () => {
  test('a removed item comes back with its due date, priority and reminder, queued once', async () => {
    const seeded = await seed()
    const original = await withDetails(seeded, 'Spaghetti')
    expect(await sends(seeded, original)).toHaveLength(1)
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    expect(takeOff.result).toMatchObject({ removed: 1, reduced: 0 })
    expect(await item(seeded, 'Spaghetti')).toBeUndefined()
    // The snapshot the app holds names no person; the reminder stays on the server.
    expect(takeOff.taken[0]).not.toHaveProperty('reminder')
    expect(await sends(seeded, original)).toEqual([])

    await undo(seeded, takeOff)
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({
      quantity: 300,
      unit: 'g',
      dueDate: '2027-01-05',
      priority: 1,
      reminder: { ...AHEAD, userId: seeded.aliceId },
    })
    const queued = await sends(seeded, back!._id)
    expect(queued).toMatchObject([{ at: clockMoment(AHEAD) }])
    // Sent again, the Undo puts nothing back and queues nothing more.
    await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: takeOff.taken })
    expect(await sends(seeded, back!._id)).toHaveLength(1)
  })

  test('a reminder whose moment passed comes back unsent', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti', PASSED)
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    await undo(seeded, takeOff)
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ dueDate: '2027-01-05', priority: 1, reminder: { ...PASSED, userId: seeded.aliceId } })
    expect(await sends(seeded, back!._id)).toEqual([])
  })

  test('a snapshot from before, without task details, restores as it did', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti')
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    // An Undo from before kept no reminder on its row.
    await seeded.t.run(async (ctx) => {
      for (const undo of await ctx.db.query('groceryUndos').collect()) await ctx.db.patch(undo._id, { reminder: undefined })
    })
    const old = takeOff.taken.map((taken) => {
      if (taken.kind !== 'removed') return taken
      const { dueDate, priority, ...rest } = taken
      return rest
    })
    await undo(seeded, { ...takeOff, taken: old })
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ quantity: 300, unit: 'g' })
    expect(back).not.toHaveProperty('dueDate')
    expect(back).not.toHaveProperty('priority')
    expect(back).not.toHaveProperty('reminder')
  })

  test("Alice's Undo brings back Carol's reminder, for Carol", async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti', AHEAD, { forCarol: true })
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    await undo(seeded, takeOff)
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ reminder: { ...AHEAD, userId: seeded.carolId } })
    expect(await sends(seeded, back!._id, seeded.carolId)).toHaveLength(1)
    expect(await sends(seeded, back!._id)).toEqual([])
  })

  test('a reminder for a Member who left meanwhile does not come back, and their Undo row forgets it', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti', AHEAD, { forCarol: true })
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    const home = await seeded.t.run(async (ctx) => (await ctx.db.get(seeded.list))!.groupId)
    await seeded.t.withIdentity(carol).mutation(api.groups.leaveGroup, { groupId: home })
    const undos = await seeded.t.run((ctx) => ctx.db.query('groceryUndos').collect())
    expect(undos.map((row) => row.reminder)).toEqual([undefined])
    await undo(seeded, takeOff)
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ dueDate: '2027-01-05', priority: 1 })
    expect(back).not.toHaveProperty('reminder')
    expect(await sends(seeded, back!._id, seeded.carolId)).toEqual([])
  })

  test("an Undo row of another item does not hand its reminder over", async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti')
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    const other = await item(seeded, 'Kikkererwten')
    // Another item's unused Undo, with Carol's reminder on it.
    const foreign = await seeded.t.run(async (ctx) =>
      ctx.db.insert('groceryUndos', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        taskId: other!._id,
        listId: seeded.list,
        reminder: { ...AHEAD, userId: seeded.carolId },
      }),
    )
    const swapped = takeOff.taken.map((taken) => (taken.kind === 'removed' ? { ...taken, undoId: foreign } : taken))
    await undo(seeded, { ...takeOff, taken: swapped })
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ quantity: 300, dueDate: '2027-01-05', priority: 1 })
    expect(back).not.toHaveProperty('reminder')
    expect(await sends(seeded, back!._id, seeded.carolId)).toEqual([])
  })

  test('a snapshot cannot name a reminder, and an invalid date does not come back', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti')
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    const forged = takeOff.taken.map((taken) =>
      taken.kind === 'removed' ? { ...taken, reminder: { ...AHEAD, userId: seeded.carolId } } : taken,
    )
    await expect(undo(seeded, { ...takeOff, taken: forged as never })).rejects.toThrow()
    const badDate = takeOff.taken.map((taken) => (taken.kind === 'removed' ? { ...taken, dueDate: 'tomorrow' } : taken))
    await undo(seeded, { ...takeOff, taken: badDate })
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ quantity: 300, priority: 1, reminder: { ...AHEAD, userId: seeded.aliceId } })
    expect(back).not.toHaveProperty('dueDate')
  })

  test('a reduced item keeps its due date, priority and reminder through take-off and Undo', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Kikkererwten')
    const before = await item(seeded, 'Kikkererwten')
    const takeOff = await removeAndTakeOff(seeded, seeded.thu)
    expect(takeOff.result).toMatchObject({ removed: 0, reduced: 1 })
    const details = { dueDate: '2027-01-05', priority: 1, reminder: { ...AHEAD, userId: seeded.aliceId } }
    expect(await item(seeded, 'Kikkererwten')).toMatchObject({ quantity: 2, ...details })
    await undo(seeded, takeOff)
    expect(await item(seeded, 'Kikkererwten')).toMatchObject({ _id: before!._id, quantity: 4, ...details })
    expect(await sends(seeded, before!._id)).toHaveLength(1)
  })

  test('two dinners took the item off, Undo in reverse order: the details come back too', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Kikkererwten')
    const thu = await removeAndTakeOff(seeded, seeded.thu)
    const mon = await removeAndTakeOff(seeded, seeded.mon)
    expect(mon.result).toMatchObject({ removed: 1 })
    // Thursday's Undo brings back its part alone, as a new item without details.
    await undo(seeded, thu)
    expect(await item(seeded, 'Kikkererwten')).toMatchObject({ quantity: 2 })
    // Monday's adds to it, with the details the item had.
    await undo(seeded, mon)
    const back = await item(seeded, 'Kikkererwten')
    expect(back).toMatchObject({
      quantity: 4,
      dueDate: '2027-01-05',
      priority: 1,
      reminder: { ...AHEAD, userId: seeded.aliceId },
    })
    expect(await sends(seeded, back!._id)).toHaveLength(1)
  })
})
