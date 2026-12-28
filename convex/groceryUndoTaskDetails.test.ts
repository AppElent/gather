import { mealDish } from '@gather/core/groceries'
import { taskReminderKey } from '@gather/core/task-reminders'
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

/** Gives the item a due date, a priority and Alice's reminder, as a task list would have. */
async function withDetails(seeded: Seeded, title: string, clock = AHEAD) {
  const task = await item(seeded, title)
  await seeded.t.run((ctx) =>
    ctx.db.patch(task!._id, { dueDate: '2027-01-05', priority: 1, reminder: { ...clock, userId: seeded.aliceId } }),
  )
  if (clock === AHEAD)
    await seeded.as.mutation(api.tasks.setReminder, { groupSlug: SLUG, taskId: task!._id, reminder: clock })
}

/** The queued reminder sends for `taskId`. */
async function sends(seeded: Seeded, taskId: Id<'tasks'>) {
  return await seeded.t.run((ctx) =>
    ctx.db
      .query('scheduledNotifications')
      .withIndex('by_user_and_key', (q) => q.eq('userId', seeded.aliceId).eq('dedupeKey', taskReminderKey(taskId)))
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
    await withDetails(seeded, 'Spaghetti')
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    expect(takeOff.result).toMatchObject({ removed: 1, reduced: 0 })
    expect(await item(seeded, 'Spaghetti')).toBeUndefined()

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
    expect(queued).toHaveLength(1)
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
    const old = takeOff.taken.map((taken) => {
      if (taken.kind !== 'removed') return taken
      const { dueDate, priority, reminder, ...rest } = taken
      return rest
    })
    await undo(seeded, { ...takeOff, taken: old })
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ quantity: 300, unit: 'g' })
    expect(back).not.toHaveProperty('dueDate')
    expect(back).not.toHaveProperty('priority')
    expect(back).not.toHaveProperty('reminder')
  })

  test('a reminder for someone outside the Group, or an invalid date, does not come back', async () => {
    const seeded = await seed()
    await withDetails(seeded, 'Spaghetti')
    const takeOff = await removeAndTakeOff(seeded, seeded.wed)
    const forged = takeOff.taken.map((taken) =>
      taken.kind === 'removed'
        ? { ...taken, dueDate: 'tomorrow', reminder: { ...AHEAD, userId: seeded.carolId } }
        : taken,
    )
    await undo(seeded, { ...takeOff, taken: forged })
    const back = await item(seeded, 'Spaghetti')
    expect(back).toMatchObject({ quantity: 300, priority: 1 })
    expect(back).not.toHaveProperty('dueDate')
    expect(back).not.toHaveProperty('reminder')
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
