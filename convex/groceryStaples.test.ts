import { describe, expect, test, vi } from 'vitest'
import { alice, bob, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { OPEN_ITEMS_SCAN_LIMIT } from './lib/groceryCategories'
import { openKeysOn } from './lib/groceryStaples'

/**
 * Groceries "In stock" (APP-314): staples in stock or running low, running
 * low puts one on the grocery list, checking it off there restocks it, and
 * the Pantry's rows are copied in by `maintenance:migratePantryToStaples`.
 */

const SLUG = 'jansen'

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
    const groupId = await seedGroup(ctx, { name: SLUG, slug: SLUG })
    await seedMember(ctx, groupId, aliceId, 'admin')
    const otherGroup = await seedGroup(ctx, { name: 'other', slug: 'other' })
    await seedMember(ctx, otherGroup, bobId, 'admin')
    const groceries = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Albert Heijn',
      provider: 'local',
      order: 0,
    })
    const chores = await ctx.db.insert('taskLists', {
      groupId,
      name: 'Klusjes',
      provider: 'local',
      order: 1,
    })
    await ctx.db.patch(groupId, { groceryListId: groceries })
    return { aliceId, bobId, groupId, otherGroup, groceries, chores }
  })
  return { t, as: t.withIdentity(alice), asBob: t.withIdentity(bob), ...ids }
}

type Seeded = Awaited<ReturnType<typeof seed>>

async function itemsOn(t: Seeded['t'], listId: Id<'taskLists'>) {
  return await t.run((ctx) =>
    ctx.db
      .query('tasks')
      .withIndex('by_list', (q) => q.eq('listId', listId))
      .collect(),
  )
}

async function staple(t: Seeded['t'], id: Id<'groceryStaples'>) {
  return await t.run((ctx) => ctx.db.get(id))
}

/** As an installed app calls it: no `report`, and the id alone back. */
async function addStaple(as: Seeded['as'], name: string, groupSlug = SLUG) {
  const id = await as.mutation(api.groceryStaples.add, { groupSlug, name })
  if (typeof id !== 'string') throw new Error('Expected the id alone')
  return id
}

describe('staples', () => {
  test('a new staple is in stock, in its aisle, and named once per Group', async () => {
    const { t, as } = await seed()
    const id = await addStaple(as, '  Melk ')
    expect(await staple(t, id)).toMatchObject({
      name: 'Melk',
      key: 'melk',
      aisle: 'dairy',
      low: false,
    })
    expect(
      await addStaple(as, 'melk'),
    ).toBe(id)
    const { staples, list } = await as.query(api.groceryStaples.list, {
      groupSlug: SLUG,
    })
    expect(list?.name).toBe('Albert Heijn')
    expect(staples).toHaveLength(1)
    await expect(
      addStaple(as, '   '),
    ).rejects.toThrow('That is not a name')
  })

  test('the same staple from two Members at once has one maker', async () => {
    const { t, as, asBob, groupId, bobId } = await seed()
    await t.run((ctx) => seedMember(ctx, groupId, bobId, 'member'))
    const add = (who: Seeded['as']) =>
      who.mutation(api.groceryStaples.add, {
        groupSlug: SLUG,
        name: 'Melk',
        report: true,
      })
    const answers = await Promise.all([add(asBob), add(as)])
    const [bobs, alices] = answers.map((answer) => {
      if (typeof answer === 'string') throw new Error('Expected a report')
      return answer
    })
    expect(alices.id).toBe(bobs.id)
    expect([bobs.created, alices.created].sort()).toEqual([false, true])
  })

  test('an undone staple stays when another Member marked it low', async () => {
    const { t, as, asBob, groupId, bobId } = await seed()
    await t.run((ctx) => seedMember(ctx, groupId, bobId, 'member'))
    const undo = (id: Id<'groceryStaples'>) =>
      as.mutation(api.groceryStaples.remove, {
        groupSlug: SLUG,
        id,
        unlessLow: true,
      })
    const milk = await addStaple(as, 'Melk')
    await undo(milk)
    expect(await staple(t, milk)).toBeNull()
    const bread = await addStaple(as, 'Brood')
    await asBob.mutation(api.groceryStaples.setLow, {
      groupSlug: SLUG,
      id: bread,
      low: true,
    })
    await undo(bread)
    expect(await staple(t, bread)).toMatchObject({ low: true })
  })

  describe('undo when another Member added it too (APP-681)', () => {
    const add = (who: Seeded['as'], report?: true) =>
      who.mutation(api.groceryStaples.add, { groupSlug: SLUG, name: 'melk', report })
    const undo = (who: Seeded['as'], id: Id<'groceryStaples'>) =>
      who.mutation(api.groceryStaples.remove, { groupSlug: SLUG, id, unlessLow: true })

    async function seedBoth() {
      const seeded = await seed()
      const { t, groupId, bobId } = seeded
      await t.run((ctx) => seedMember(ctx, groupId, bobId, 'member'))
      return seeded
    }

    // `undefined` is how an installed app, and In stock, add one.
    for (const report of [true, undefined] as const)
      test(`it stays for Bob (report: ${report})`, async () => {
        const { t, as, asBob, aliceId, bobId } = await seedBoth()
        const id = await addStaple(as, 'Melk')
        await add(asBob, report)
        await add(asBob, report)
        await undo(as, id)
        expect(await staple(t, id)).toMatchObject({
          createdBy: aliceId,
          keptBy: [bobId],
        })
      })

    test('Alice adding it again herself does not keep it', async () => {
      const { t, as } = await seedBoth()
      const id = await addStaple(as, 'Melk')
      await add(as, true)
      expect((await staple(t, id))?.keptBy).toBeUndefined()
      await undo(as, id)
      expect(await staple(t, id)).toBeNull()
    })

    test('a Member who only could have added it does not keep it', async () => {
      const { t, as, asBob } = await seedBoth()
      const id = await addStaple(as, 'Melk')
      await asBob.mutation(api.groceryStaples.add, { groupSlug: SLUG, name: 'Brood' })
      await undo(as, id)
      expect(await staple(t, id)).toBeNull()
    })

    test('In stock still removes it, without the undo’s condition', async () => {
      const { t, as, asBob } = await seedBoth()
      const id = await addStaple(as, 'Melk')
      await add(asBob)
      await as.mutation(api.groceryStaples.remove, { groupSlug: SLUG, id })
      expect(await staple(t, id)).toBeNull()
    })

    test('a Member who left no longer keeps it', async () => {
      const { t, as, asBob, groupId } = await seedBoth()
      const id = await addStaple(as, 'Melk')
      await add(asBob)
      await asBob.mutation(api.groups.leaveGroup, { groupId })
      expect((await staple(t, id))?.keptBy).toEqual([])
      await undo(as, id)
      expect(await staple(t, id)).toBeNull()
    })

    test('a deleted account is named on no staple', async () => {
      vi.useFakeTimers()
      try {
        const { t, as, asBob, bobId } = await seedBoth()
        const id = await addStaple(as, 'Melk')
        await add(asBob)
        await asBob.mutation(api.accounts.deleteAccount, {})
        await t.finishAllScheduledFunctions(vi.runAllTimers)
        expect(await t.run((ctx) => ctx.db.get(bobId))).toBeNull()
        expect((await staple(t, id))?.keptBy).toEqual([])
      } finally {
        vi.useRealTimers()
      }
    })
  })

  test('a staple the Group had is reported as not made', async () => {
    const { as } = await seed()
    const id = await addStaple(as, 'Melk')
    expect(
      await as.mutation(api.groceryStaples.add, {
        groupSlug: SLUG,
        name: 'melk',
        report: true,
      }),
    ).toEqual({ id, created: false })
  })

  test('running low puts it on the grocery list once', async () => {
    const { t, as, groceries } = await seed()
    const id = await addStaple(as, 'Koffiebonen')
    expect(
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true }),
    ).toEqual({ onList: true })
    await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
    const items = await itemsOn(t, groceries)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: 'Koffiebonen', done: false })
    const { staples } = await as.query(api.groceryStaples.list, { groupSlug: SLUG })
    expect(staples[0]).toMatchObject({ low: true, onList: true })
  })

  test('an item already open on the list is not added again', async () => {
    const { t, as, groceries } = await seed()
    await as.mutation(api.tasks.add, {
      groupSlug: SLUG,
      listId: groceries,
      title: 'Rijst',
      quantity: 2,
      unit: 'zak',
    })
    const id = await addStaple(as, 'rijst')
    await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
    expect(await itemsOn(t, groceries)).toHaveLength(1)
  })

  test('reads at most OPEN_ITEMS_SCAN_LIMIT open items of a list (APP-428)', async () => {
    const { t, aliceId, groceries } = await seed()
    const keys = await t.run(async (ctx) => {
      for (let i = 0; i < OPEN_ITEMS_SCAN_LIMIT; i++)
        await ctx.db.insert('tasks', {
          listId: groceries,
          title: 'Rijst',
          done: false,
          createdBy: aliceId,
          order: i,
        })
      await ctx.db.insert('tasks', {
        listId: groceries,
        title: 'Melk',
        done: false,
        createdBy: aliceId,
        order: OPEN_ITEMS_SCAN_LIMIT,
      })
      return [...(await openKeysOn(ctx, groceries, '2026-11-20'))]
    })
    expect(keys).toEqual(['rijst'])
  })

  test('without a grocery list it is low but on no list', async () => {
    const { t, as, groupId } = await seed()
    await t.run((ctx) => ctx.db.patch(groupId, { groceryListId: undefined }))
    const id = await addStaple(as, 'Uien')
    expect(
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true }),
    ).toEqual({ onList: false })
    expect((await staple(t, id))?.low).toBe(true)
  })

  test('checking it off on the list puts it back in stock', async () => {
    const { t, as, groceries } = await seed()
    const id = await addStaple(as, 'Knoflook')
    await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
    const [item] = await itemsOn(t, groceries)
    await as.mutation(api.tasks.toggleDone, { groupSlug: SLUG, taskId: item._id })
    expect((await staple(t, id))?.low).toBe(false)
    // Unchecking it again does not make it low.
    await as.mutation(api.tasks.toggleDone, { groupSlug: SLUG, taskId: item._id })
    expect((await staple(t, id))?.low).toBe(false)
  })

  test('a repeating grocery item checked off restocks and moves on (APP-303)', async () => {
    // `completionDay` trusts the caller's day only near the server's own.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    try {
      const { t, as, groceries } = await seed()
      const id = await addStaple(as, 'Koffie')
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
      const [item] = await itemsOn(t, groceries)
      await t.run((ctx) =>
        ctx.db.patch(item._id, {
          dueDate: '2026-11-20',
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
        }),
      )
      const done = await as.mutation(api.tasks.toggleDone, {
        groupSlug: SLUG,
        taskId: item._id,
        today: '2026-11-20',
      })
      expect(done?.dueDate).toBe('2026-11-27')
      expect((await staple(t, id))?.low).toBe(false)
      // Still the one item, open for next week: the restock adds nothing.
      const after = await itemsOn(t, groceries)
      expect(after.map(({ _id, done }) => ({ _id, done }))).toEqual([
        { _id: item._id, done: false },
      ])
      // Waiting off the list, so the Staples screen does not call it on it.
      const waiting = await as.query(api.groceryStaples.list, { groupSlug: SLUG })
      expect(waiting.staples[0]).toMatchObject({ low: false, onList: false })
      // Low again: the waiting item comes forward to today, no second copy
      // (APP-989).
      expect(
        await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true }),
      ).toEqual({ onList: true })
      const forward = await itemsOn(t, groceries)
      expect(forward.map(({ _id, done, dueDate }) => ({ _id, done, dueDate }))).toEqual([
        { _id: item._id, done: false, dueDate: '2026-11-20' },
      ])
      const shown = await as.query(api.groceryStaples.list, { groupSlug: SLUG })
      expect(shown.staples[0]).toMatchObject({ low: true, onList: true })
      // Bought through the item sheet a week on: restocked, and it moves on.
      vi.setSystemTime(new Date('2026-11-27T12:00:00Z'))
      await as.mutation(api.tasks.update, {
        groupSlug: SLUG,
        taskId: item._id,
        done: true,
        today: '2026-11-27',
      })
      expect((await staple(t, id))?.low).toBe(false)
      const bought = await itemsOn(t, groceries)
      expect(bought).toHaveLength(1)
      expect(bought[0]).toMatchObject({ done: false, dueDate: '2026-12-04' })
    } finally {
      vi.useRealTimers()
    }
  })

  test('a waiting repeating item comes forward with its dated subtasks (APP-989)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    try {
      const { t, as, aliceId, groceries } = await seed()
      const { item, sub } = await t.run(async (ctx) => {
        const item = await ctx.db.insert('tasks', {
          listId: groceries,
          title: 'Koffie',
          done: false,
          createdBy: aliceId,
          order: 0,
          dueDate: '2026-11-27',
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
        })
        // Checked once before, so it waits for its date (APP-988).
        await ctx.db.insert('taskCompletions', {
          groupId: (await ctx.db.get(groceries))!.groupId,
          taskId: item,
          completedBy: aliceId,
          completedAt: Date.now(),
          completedOn: '2026-11-20',
          previousDueDate: '2026-11-20',
          nextDueDate: '2026-11-27',
        })
        const sub = await ctx.db.insert('tasks', {
          listId: groceries,
          parentTaskId: item,
          title: 'Bonen',
          done: false,
          createdBy: aliceId,
          order: 1,
          dueDate: '2026-11-27',
        })
        return { item, sub }
      })
      const id = await addStaple(as, 'koffie')
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
      const rows = await itemsOn(t, groceries)
      expect(rows).toHaveLength(2)
      expect(rows.find((row) => row._id === item)?.dueDate).toBe('2026-11-20')
      expect(rows.find((row) => row._id === sub)?.dueDate).toBe('2026-11-20')
    } finally {
      vi.useRealTimers()
    }
  })

  test('an item on the list today is left as it is, even when repeating', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    try {
      const { t, as, aliceId, groceries } = await seed()
      const item = await t.run((ctx) =>
        ctx.db.insert('tasks', {
          listId: groceries,
          title: 'Thee',
          done: false,
          createdBy: aliceId,
          order: 0,
          dueDate: '2026-11-18',
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
        }),
      )
      const id = await addStaple(as, 'Thee')
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
      const rows = await itemsOn(t, groceries)
      expect(rows.map(({ _id, dueDate }) => ({ _id, dueDate }))).toEqual([
        { _id: item, dueDate: '2026-11-18' },
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  test('every way of checking off restocks: update and check-all', async () => {
    const { t, as, groceries } = await seed()
    const oil = await addStaple(as, 'Olijfolie')
    const rice = await addStaple(as, 'Rijst')
    for (const id of [oil, rice])
      await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
    const items = await itemsOn(t, groceries)
    const oilItem = items.find((item) => item.title === 'Olijfolie')
    if (!oilItem) throw new Error('no oil on the list')
    await as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: oilItem._id, done: true })
    expect((await staple(t, oil))?.low).toBe(false)
    expect((await staple(t, rice))?.low).toBe(true)
    await as.mutation(api.tasks.setDoneInList, {
      groupSlug: SLUG,
      listId: groceries,
      done: true,
    })
    expect((await staple(t, rice))?.low).toBe(false)
  })

  test('an item with an amount in its title still restocks', async () => {
    const { t, as, groceries, aliceId } = await seed()
    const id = await addStaple(as, 'Melk')
    await t.run((ctx) => ctx.db.patch(id, { low: true }))
    // An installed app from before amounts keeps the amount in the title.
    const taskId = await t.run((ctx) =>
      ctx.db.insert('tasks', {
        listId: groceries,
        title: '2 pak melk',
        done: false,
        createdBy: aliceId,
        order: 0,
      }),
    )
    await as.mutation(api.tasks.toggleDone, { groupSlug: SLUG, taskId })
    expect((await staple(t, id))?.low).toBe(false)
  })

  test('checking off on a list that is not for groceries changes nothing', async () => {
    const { t, as, chores } = await seed()
    const id = await addStaple(as, 'Wasmiddel')
    await t.run((ctx) => ctx.db.patch(id, { low: true }))
    const taskId = await as.mutation(api.tasks.add, {
      groupSlug: SLUG,
      listId: chores,
      title: 'Wasmiddel',
    })
    await as.mutation(api.tasks.toggleDone, { groupSlug: SLUG, taskId })
    expect((await staple(t, id))?.low).toBe(true)
  })

  test('another Group can neither see nor change them', async () => {
    const { asBob, as } = await seed()
    const id = await addStaple(as, 'Hagelslag')
    await expect(
      asBob.query(api.groceryStaples.list, { groupSlug: SLUG }),
    ).rejects.toThrow()
    await expect(
      asBob.mutation(api.groceryStaples.setLow, { groupSlug: 'other', id, low: true }),
    ).rejects.toThrow('Staple not found')
    await expect(
      asBob.mutation(api.groceryStaples.remove, { groupSlug: 'other', id }),
    ).rejects.toThrow('Staple not found')
  })

  test('removing a staple leaves the grocery list alone', async () => {
    const { t, as, groceries } = await seed()
    const id = await addStaple(as, 'Toiletpapier')
    await as.mutation(api.groceryStaples.setLow, { groupSlug: SLUG, id, low: true })
    await as.mutation(api.groceryStaples.remove, { groupSlug: SLUG, id })
    expect(await staple(t, id)).toBeNull()
    expect(await itemsOn(t, groceries)).toHaveLength(1)
  })

  test('deleting the Group deletes its staples', async () => {
    const { t, as, groupId } = await seed()
    await addStaple(as, 'Spaghetti')
    await as.mutation(api.groups.deleteGroup, { groupId })
    const left = await t.run((ctx) =>
      ctx.db
        .query('groceryStaples')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect(),
    )
    expect(left).toEqual([])
  })

  test('deleting only Gather data purges staples like other Group content (APP-397)', async () => {
    vi.useFakeTimers()
    try {
      const { t, asBob, groupId, otherGroup, bobId } = await seed()
      await t.run((ctx) => seedMember(ctx, groupId, bobId, 'member'))
      const shared = await asBob.mutation(api.groceryStaples.add, {
        groupSlug: SLUG,
        name: 'Koffie',
      })
      await addStaple(asBob, 'Thee', 'other')
      await asBob.mutation(api.accounts.deleteAccount, { keepLogin: true })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      const rows = await t.run((ctx) => ctx.db.query('groceryStaples').collect())
      // Bob's own Group goes with its staples; the shared Group keeps what he
      // added there, as it keeps his notes and tasks.
      expect(rows.map((row) => row._id)).toEqual([shared])
      expect(rows.some((row) => row.groupId === otherGroup)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('migratePantryToStaples', () => {
  async function withPantry() {
    const seeded = await seed()
    await seeded.t.run(async (ctx) => {
      const rows = [
        { groupId: seeded.groupId, title: 'Rijst', quantity: '2 zakken', createdBy: seeded.aliceId },
        { groupId: seeded.groupId, title: 'Olijfolie', createdBy: seeded.aliceId },
        // The same thing twice, as typed by two people.
        { groupId: seeded.groupId, title: 'rijst ', createdBy: seeded.aliceId },
        { groupId: seeded.groupId, title: '   ', createdBy: seeded.aliceId },
        { groupId: seeded.otherGroup, title: 'Rijst', createdBy: seeded.bobId },
      ]
      for (const row of rows) await ctx.db.insert('pantryEntries', row)
    })
    return seeded
  }

  async function allStaples(t: Seeded['t']) {
    return await t.run((ctx) => ctx.db.query('groceryStaples').collect())
  }

  test('a dry run counts and writes nothing', async () => {
    const { t } = await withPantry()
    const result = await t.mutation(internal.maintenance.migratePantryToStaples, {})
    expect(result).toMatchObject({
      apply: false,
      scanned: 5,
      missing: 3,
      created: 0,
      unnamed: 1,
      more: false,
    })
    expect(await allStaples(t)).toEqual([])
  })

  test('applied, each Group gets its entries as staples in stock, once', async () => {
    const { t, groupId, otherGroup, aliceId } = await withPantry()
    const result = await t.mutation(internal.maintenance.migratePantryToStaples, {
      apply: true,
    })
    expect(result).toMatchObject({ scanned: 5, missing: 3, created: 3, more: false })
    const staples = await allStaples(t)
    const mine = staples
      .filter((row) => row.groupId === groupId)
      .map(({ name, key, low, note, aisle, createdBy }) => ({
        name,
        key,
        low,
        note,
        aisle,
        createdBy,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    expect(mine).toEqual([
      {
        name: 'Olijfolie',
        key: 'olijfoli',
        low: false,
        note: undefined,
        aisle: 'tins_sauces',
        createdBy: aliceId,
      },
      {
        name: 'Rijst',
        key: 'rijst',
        low: false,
        note: '2 zakken',
        aisle: 'pasta_world',
        createdBy: aliceId,
      },
    ])
    expect(staples.filter((row) => row.groupId === otherGroup)).toHaveLength(1)
    // The pantry rows stay for installed apps.
    expect(await t.run((ctx) => ctx.db.query('pantryEntries').collect())).toHaveLength(5)

    // A verification run finds nothing left, and re-applying adds nothing.
    expect(
      await t.mutation(internal.maintenance.migratePantryToStaples, {}),
    ).toMatchObject({ missing: 0 })
    await t.mutation(internal.maintenance.migratePantryToStaples, { apply: true })
    expect(await allStaples(t)).toHaveLength(3)
  })

  test('pages with a cursor, and a staple the Group already keeps wins', async () => {
    const { t, as } = await withPantry()
    const existing = await addStaple(as, 'Rijst')
    await as.mutation(api.groceryStaples.setLow, {
      groupSlug: SLUG,
      id: existing,
      low: true,
    })
    let cursor: string | null = null
    let pages = 0
    let created = 0
    for (;;) {
      const page: { more: boolean; cursor: string; created: number } =
        await t.mutation(internal.maintenance.migratePantryToStaples, {
          apply: true,
          batch: 2,
          cursor,
        })
      pages++
      created += page.created
      if (!page.more) break
      cursor = page.cursor
    }
    expect(pages).toBe(3)
    expect(created).toBe(2)
    expect((await staple(t, existing))?.low).toBe(true)
  })

  test('the Pantry functions installed apps call keep working', async () => {
    const { as } = await withPantry()
    await as.mutation(api.kitchen.addPantryEntry, { groupSlug: SLUG, title: 'Komijn' })
    const pantry = await as.query(api.kitchen.pantry, { groupSlug: SLUG })
    expect(pantry.map((entry) => entry.title)).toContain('Komijn')
  })

  test('an entry added by an installed app after the first run is picked up next time', async () => {
    const { t, as } = await withPantry()
    await t.mutation(internal.maintenance.migratePantryToStaples, { apply: true })
    await as.mutation(api.kitchen.addPantryEntry, { groupSlug: SLUG, title: 'Komijn' })
    expect(
      await t.mutation(internal.maintenance.migratePantryToStaples, { apply: true }),
    ).toMatchObject({ created: 1 })
  })

  test('an orphan of a deleted Group is not counted, so verification reaches zero', async () => {
    const { t, otherGroup } = await withPantry()
    await t.run((ctx) => ctx.db.delete(otherGroup))
    expect(
      await t.mutation(internal.maintenance.migratePantryToStaples, { apply: true }),
    ).toMatchObject({ missing: 2, created: 2 })
    expect(
      await t.mutation(internal.maintenance.migratePantryToStaples, {}),
    ).toMatchObject({ missing: 0 })
  })
})
