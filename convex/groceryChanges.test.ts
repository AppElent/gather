import { occurrenceOf } from '@gather/core/task-repeat'
import { describe, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import type { GroceryChange } from './groceryChanges'
import { groceryTitleKey } from './lib/groceryCategories'

/**
 * The phone's offline grocery replay (APP-1255), through the real function:
 * each change applies once per id, a refusal is answered and never thrown,
 * and nothing reaches another Group.
 */

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const user = (clerk: typeof alice) =>
      ctx.db.insert('users', {
        clerkId: clerk.subject,
        name: clerk.name,
        email: clerk.email,
      })
    const a = await user(alice)
    const b = await user(bob)
    const home = await seedGroup(ctx, { name: 'Home', slug: 'home-1255' })
    const shed = await seedGroup(ctx, { name: 'Shed', slug: 'shed-1255' })
    await seedMember(ctx, home, a, 'admin')
    await seedMember(ctx, home, b, 'member')
    await seedMember(ctx, shed, b, 'admin')
    const list = (
      groupId: Id<'groups'>,
      name: string,
      kind?: 'groceries',
      provider: 'local' | 'todoist' = 'local',
    ) =>
      ctx.db.insert('taskLists', { groupId, name, provider, order: 0, kind })
    const groceries = await list(home, 'Boodschappen')
    const market = await list(home, 'Markt', 'groceries')
    const chores = await list(home, 'Klusjes')
    const linked = await list(home, 'Todoist', 'groceries', 'todoist')
    const shedGroceries = await list(shed, 'Schuur')
    await ctx.db.patch(home, { groceryListId: groceries })
    await ctx.db.patch(shed, { groceryListId: shedGroceries })
    const item = (listId: Id<'taskLists'>, title: string, done = false) =>
      ctx.db.insert('tasks', {
        listId,
        title,
        done,
        createdBy: a,
        order: 0,
        ...(done ? { doneAt: Date.now() } : {}),
      })
    return {
      a,
      home,
      shed,
      groceries,
      market,
      chores,
      linked,
      shedGroceries,
      melk: await item(groceries, 'melk'),
      kaas: await item(groceries, 'kaas', true),
      bezem: await item(chores, 'bezem'),
      hout: await item(shedGroceries, 'hout'),
    }
  })
  const as = t.withIdentity(alice)
  const apply = (changeId: string, change: GroceryChange, groupId: string = ids.home) =>
    as.mutation(api.groceryChanges.apply, {
      groupId,
      account: alice.subject,
      changeId,
      change,
    })
  return { t, as, apply, ...ids }
}

describe('replay', () => {
  test('a check applies once per change id, and is a check, not a toggle', async () => {
    const s = await seed()
    const check = { kind: 'check' as const, taskId: s.melk }
    const applied = { ok: true, taskId: s.melk }
    expect(await s.apply('c1', check)).toEqual(applied)
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(true)
    // Sent again after a lost answer: still checked, not toggled back.
    expect(await s.apply('c1', check)).toEqual(applied)
    // Another phone checked it too: a second check leaves it checked.
    expect(await s.apply('c2', check)).toEqual(applied)
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(true)
    expect(await s.apply('u1', { kind: 'uncheck', taskId: s.melk })).toEqual({
      ok: true,
      taskId: s.melk,
    })
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(false)
  })

  test('an add gets its amount and aisle, once', async () => {
    const s = await seed()
    const add = { kind: 'add' as const, listId: s.groceries, text: '2 pakken melk' }
    const first = await s.apply('a1', add)
    expect(await s.apply('a1', add)).toEqual(first)
    const rows = await s.t.run((ctx) =>
      ctx.db
        .query('tasks')
        .filter((q) => q.eq(q.field('listId'), s.groceries))
        .collect(),
    )
    const added = rows.filter((row) => row._id !== s.melk && row._id !== s.kaas)
    expect(added).toHaveLength(1)
    expect(first).toEqual({ ok: true, taskId: added[0]!._id })
    expect(added[0]).toMatchObject({ title: 'melk', quantity: 2, unit: 'pak' })
    expect(added[0]!.category).toBeDefined()
  })

  test('a put back adds an open copy once, on another grocery list too', async () => {
    const s = await seed()
    const back = { kind: 'putBack' as const, taskId: s.kaas, listId: s.market }
    const first = await s.apply('p1', back)
    // Put back twice: the open copy is the one already there.
    expect(await s.apply('p2', back)).toEqual(first)
    const open = await s.t.run((ctx) =>
      ctx.db
        .query('tasks')
        .filter((q) =>
          q.and(q.eq(q.field('listId'), s.market), q.eq(q.field('done'), false)),
        )
        .collect(),
    )
    expect(open.map((row) => row.title)).toEqual(['kaas'])
    expect(first).toEqual({ ok: true, taskId: open[0]!._id })
    // The checked one stays in the history.
    expect((await s.t.run((ctx) => ctx.db.get(s.kaas)))!.done).toBe(true)
  })

  test('a deleted item still counts as applied for a change already received', async () => {
    const s = await seed()
    const check = { kind: 'check' as const, taskId: s.melk }
    await s.apply('c1', check)
    await s.t.run((ctx) => ctx.db.delete(s.melk))
    expect(await s.apply('c1', check)).toEqual({ ok: true, taskId: s.melk })
  })

  test('a change id used for another item is refused', async () => {
    const s = await seed()
    await s.apply('c1', { kind: 'check', taskId: s.melk })
    expect(await s.apply('c1', { kind: 'check', taskId: s.kaas })).toEqual({
      ok: false,
      dropped: 'key-reused',
    })
  })
})

describe('a replay compares what it records (APP-2128)', () => {
  test('an add sent again with other text under the same id is refused', async () => {
    const s = await seed()
    const add = { kind: 'add' as const, listId: s.groceries, text: 'brood' }
    const first = await s.apply('a1', add)
    expect(first).toEqual({ ok: true, taskId: expect.any(String) })
    expect(await s.apply('a1', { ...add, text: 'boter' })).toEqual({
      ok: false,
      dropped: 'key-reused',
    })
    expect(await s.apply('a1', { ...add, listId: s.market })).toEqual({
      ok: false,
      dropped: 'key-reused',
    })
    const titles = await s.t.run(async (ctx) =>
      (
        await ctx.db
          .query('tasks')
          .filter((q) => q.eq(q.field('title'), 'boter'))
          .collect()
      ).length,
    )
    expect(titles).toBe(0)
    // The change it recorded still answers as applied, with its item.
    expect(await s.apply('a1', add)).toEqual(first)
  })

  test('a put back sent again for another item or list is refused', async () => {
    const s = await seed()
    const back = { kind: 'putBack' as const, taskId: s.kaas, listId: s.groceries }
    const first = await s.apply('p1', back)
    expect(first).toEqual({ ok: true, taskId: expect.any(String) })
    expect(await s.apply('p1', back)).toEqual(first)
    expect(await s.apply('p1', { ...back, listId: s.market })).toEqual({
      ok: false,
      dropped: 'key-reused',
    })
    expect(await s.apply('p1', { ...back, taskId: s.melk })).toEqual({
      ok: false,
      dropped: 'key-reused',
    })
  })

  test('the same id in another Group is refused', async () => {
    const s = await seed()
    const asBob = s.t.withIdentity(bob)
    const bobApplies = (groupId: string, change: GroceryChange) =>
      asBob.mutation(api.groceryChanges.apply, {
        groupId,
        account: bob.subject,
        changeId: 'a1',
        change,
      })
    const add = { kind: 'add' as const, listId: s.groceries, text: 'brood' }
    await s.apply('a1', add)
    // Alice's receipt is hers: Bob's own id applies.
    expect(await bobApplies(s.home, add)).toEqual({ ok: true, taskId: expect.any(String) })
    // Bob, a Member of both, sends that id again for the other Group.
    expect(
      await bobApplies(s.shed, { kind: 'add', listId: s.shedGroceries, text: 'brood' }),
    ).toEqual({ ok: false, dropped: 'key-reused' })
  })

  test('the same id for a change of another kind is refused, both ways', async () => {
    const s = await seed()
    const add = { kind: 'add' as const, listId: s.groceries, text: 'brood' }
    const back = { kind: 'putBack' as const, taskId: s.kaas, listId: s.groceries }
    const check = { kind: 'check' as const, taskId: s.melk }
    expect(await s.apply('a1', add)).toEqual({ ok: true, taskId: expect.any(String) })
    expect(await s.apply('a1', back)).toEqual({ ok: false, dropped: 'key-reused' })
    expect(await s.apply('a1', check)).toEqual({ ok: false, dropped: 'key-reused' })
    expect(await s.apply('p1', back)).toEqual({ ok: true, taskId: expect.any(String) })
    expect(await s.apply('p1', add)).toEqual({ ok: false, dropped: 'key-reused' })
    // Neither refused change happened.
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(false)
    const brood = await s.t.run((ctx) =>
      ctx.db
        .query('tasks')
        .filter((q) => q.eq(q.field('title'), 'brood'))
        .collect(),
    )
    expect(brood).toHaveLength(1)
  })

  test("a change id with '#' is refused", async () => {
    const s = await seed()
    await expect(
      s.apply('a#1', { kind: 'add', listId: s.groceries, text: 'brood' }),
    ).rejects.toThrow('Invalid change id')
  })
})

describe('a waiting add checked off offline (APP-2128)', () => {
  const titled = (s: Awaited<ReturnType<typeof seed>>, title: string) =>
    s.t.run((ctx) =>
      ctx.db
        .query('tasks')
        .filter((q) => q.eq(q.field('title'), title))
        .collect(),
    )

  test('an add answers with the item it became, sent again too', async () => {
    const s = await seed()
    const add = { kind: 'add' as const, listId: s.groceries, text: 'brood' }
    const first = await s.apply('a1', add)
    const [brood] = await titled(s, 'brood')
    expect(first).toEqual({ ok: true, taskId: brood!._id })
    // The answer was lost: the receipt answers with the same item.
    expect(await s.apply('a1', add)).toEqual({ ok: true, taskId: brood!._id })
    // The phone sends its check with that id in place of the row's, and
    // sends it again after a lost answer: still checked.
    const check = { kind: 'check' as const, taskId: brood!._id }
    expect(await s.apply('c1', check)).toEqual({ ok: true, taskId: brood!._id })
    expect((await s.t.run((ctx) => ctx.db.get(brood!._id)))!.done).toBe(true)
    expect(await s.apply('c1', check)).toEqual({ ok: true, taskId: brood!._id })
    expect((await s.t.run((ctx) => ctx.db.get(brood!._id)))!.done).toBe(true)
    // Undo after it synced: an uncheck of the same item.
    expect(await s.apply('u1', { kind: 'uncheck', taskId: brood!._id })).toEqual({
      ok: true,
      taskId: brood!._id,
    })
    expect((await s.t.run((ctx) => ctx.db.get(brood!._id)))!.done).toBe(false)
  })

  test('a put back answers with the open copy', async () => {
    const s = await seed()
    const answer = await s.apply('p1', {
      kind: 'putBack',
      taskId: s.kaas,
      listId: s.market,
    })
    const copies = await titled(s, 'kaas')
    const copy = copies.find((row) => row.listId === s.market)
    expect(answer).toEqual({ ok: true, taskId: copy!._id })
    // Its check, sent with that id, checks the copy, not the one in history.
    expect(await s.apply('c1', { kind: 'check', taskId: copy!._id })).toEqual({
      ok: true,
      taskId: copy!._id,
    })
    const market = await s.t.run((ctx) =>
      ctx.db
        .query('tasks')
        .filter((q) => q.eq(q.field('listId'), s.market))
        .collect(),
    )
    expect(market.map((row) => [row.title, row.done])).toEqual([['kaas', true]])
  })

  test("a check still naming a waiting add's row checks nothing", async () => {
    const s = await seed()
    // An earlier a1 added milk; a new a1 adding bread is refused, and a check
    // of its row never reaches the milk through the old receipt.
    await s.apply('a1', { kind: 'add', listId: s.groceries, text: 'melk' })
    expect(
      await s.apply('a1', { kind: 'add', listId: s.groceries, text: 'brood' }),
    ).toEqual({ ok: false, dropped: 'key-reused' })
    expect(await s.apply('c1', { kind: 'check', taskId: 'offline:a1' })).toEqual({
      ok: false,
      dropped: 'removed',
    })
    const melk = await titled(s, 'melk')
    expect(melk.every((row) => !row.done)).toBe(true)
  })
})

describe('refusals are answered, never thrown', () => {
  test('an item another Member removed', async () => {
    const s = await seed()
    await s.t.run((ctx) => ctx.db.delete(s.melk))
    expect(await s.apply('c1', { kind: 'check', taskId: s.melk })).toEqual({
      ok: false,
      dropped: 'removed',
    })
    expect(
      await s.apply('p1', { kind: 'putBack', taskId: s.melk, listId: s.groceries }),
    ).toEqual({ ok: false, dropped: 'removed' })
  })

  test('a list that is gone, no grocery list, or linked', async () => {
    const s = await seed()
    for (const listId of [s.chores, s.linked]) {
      expect(await s.apply(`a-${listId}`, { kind: 'add', listId, text: 'x' })).toEqual({
        ok: false,
        dropped: 'list-gone',
      })
    }
    expect(await s.apply('c1', { kind: 'check', taskId: s.bezem })).toEqual({
      ok: false,
      dropped: 'list-gone',
    })
    await s.t.run((ctx) => ctx.db.delete(s.market))
    expect(
      await s.apply('p1', { kind: 'putBack', taskId: s.kaas, listId: s.market }),
    ).toEqual({ ok: false, dropped: 'list-gone' })
    expect(await s.apply('x', { kind: 'add', listId: 'nonsense', text: 'x' })).toEqual({
      ok: false,
      dropped: 'list-gone',
    })
  })

  test('a Group the caller is no longer in', async () => {
    const s = await seed()
    await s.t.run(async (ctx) => {
      const rows = await ctx.db.query('memberships').collect()
      for (const row of rows)
        if (row.userId === s.a && row.groupId === s.home) await ctx.db.delete(row._id)
    })
    expect(await s.apply('c1', { kind: 'check', taskId: s.melk })).toEqual({
      ok: false,
      dropped: 'not-a-member',
    })
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(false)
  })

  test('signed out is thrown, so the phone keeps the outbox', async () => {
    const s = await seed()
    await expect(
      s.t.mutation(api.groceryChanges.apply, {
        groupId: s.home,
        account: alice.subject,
        changeId: 'c1',
        change: { kind: 'check', taskId: s.melk },
      }),
    ).rejects.toThrow()
  })
})

describe('Group isolation', () => {
  test("another Group's item or list is out of reach, named by either Group", async () => {
    const s = await seed()
    expect(await s.apply('c1', { kind: 'check', taskId: s.hout })).toEqual({
      ok: false,
      dropped: 'removed',
    })
    expect(
      await s.apply('a1', { kind: 'add', listId: s.shedGroceries, text: 'x' }),
    ).toEqual({ ok: false, dropped: 'list-gone' })
    // Alice is not in Shed at all.
    expect(
      await s.apply('c2', { kind: 'check', taskId: s.hout }, s.shed),
    ).toEqual({ ok: false, dropped: 'not-a-member' })
    expect((await s.t.run((ctx) => ctx.db.get(s.hout)))!.done).toBe(false)
  })

  test('a receipt is per account: the same id from another Member applies', async () => {
    const s = await seed()
    await s.apply('c1', { kind: 'check', taskId: s.melk })
    await s.apply('u1', { kind: 'uncheck', taskId: s.melk })
    const answer = await s.t
      .withIdentity(bob)
      .mutation(api.groceryChanges.apply, {
        groupId: s.home,
        account: bob.subject,
        changeId: 'c1',
        change: { kind: 'check', taskId: s.melk },
      })
    expect(answer).toEqual({ ok: true, taskId: s.melk })
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(true)
  })
})

describe('account and Group by id', () => {
  test("another account signed in never applies a change made under this one", async () => {
    const s = await seed()
    await expect(
      s.t.withIdentity(bob).mutation(api.groceryChanges.apply, {
        groupId: s.home,
        account: alice.subject,
        changeId: 'c1',
        change: { kind: 'check', taskId: s.melk },
      }),
    ).rejects.toThrow('Wrong account')
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(false)
  })

  test('a Group renamed while changes waited still takes them', async () => {
    const s = await seed()
    await s.t.run((ctx) => ctx.db.patch(s.home, { name: 'Thuis', slug: 'thuis-1255' }))
    expect(await s.apply('c1', { kind: 'check', taskId: s.melk })).toEqual({
      ok: true,
      taskId: s.melk,
    })
    expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.done).toBe(true)
  })

  test('"Complete all" checks the open subtasks with their parent', async () => {
    const s = await seed()
    const penne = await s.t.run((ctx) =>
      ctx.db.insert('tasks', {
        listId: s.groceries,
        title: 'penne',
        done: false,
        createdBy: s.a,
        order: 1,
        parentTaskId: s.melk,
      }),
    )
    expect(
      await s.apply('c1', { kind: 'check', taskId: s.melk, withSubtasks: true }),
    ).toEqual({ ok: true, taskId: s.melk })
    expect((await s.t.run((ctx) => ctx.db.get(penne)))!.done).toBe(true)
  })

  test('a queued check of a repeating item completes only the occurrence it saw', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    try {
      const s = await seed()
      await s.t.run((ctx) =>
        ctx.db.patch(s.melk, {
          dueDate: '2026-11-20',
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
        }),
      )
      // Someone else bought it this week while the phone was without signal.
      await s.as.mutation(api.tasks.toggleDone, {
        groupSlug: 'home-1255',
        taskId: s.melk,
        today: '2026-11-20',
      })
      expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.dueDate).toBe('2026-11-27')
      // And marked the staple running low again since.
      const staple = await s.t.run((ctx) =>
        ctx.db.insert('groceryStaples', {
          groupId: s.home,
          name: 'melk',
          key: groceryTitleKey('melk'),
          aisle: 'pasta_world',
          low: true,
          createdBy: s.a,
        }),
      )
      // The phone's check of the 20 November occurrence arrives late: nothing moves.
      expect(
        await s.apply('c1', { kind: 'check', taskId: s.melk, occurrence: '2026-11-20' }),
      ).toEqual({ ok: true, taskId: s.melk })
      expect((await s.t.run((ctx) => ctx.db.get(s.melk)))!.dueDate).toBe('2026-11-27')
      expect((await s.t.run((ctx) => ctx.db.get(staple)))!.low).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a queued check names its occurrence: fresh completes, one from before an undo does not (APP-2204)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    try {
      const s = await seed()
      await s.t.run((ctx) =>
        ctx.db.patch(s.melk, {
          dueDate: '2026-11-20',
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
        }),
      )
      const melk = async () => (await s.t.run((ctx) => ctx.db.get(s.melk)))!
      const seen = occurrenceOf(await melk())
      // Checked without signal, replayed: it completes.
      await s.apply('c1', { kind: 'check', taskId: s.melk, occurrence: seen })
      expect((await melk()).dueDate).toBe('2026-11-27')
      // Undone; the same check queued again from before the undo completes
      // nothing, though the date it names is back.
      const [done] = await s.t.run((ctx) =>
        ctx.db
          .query('taskCompletions')
          .withIndex('by_task', (q) => q.eq('taskId', s.melk))
          .collect(),
      )
      await s.as.mutation(api.tasks.undoCompletion, {
        groupSlug: 'home-1255',
        completionId: done!._id,
      })
      expect((await melk()).dueDate).toBe('2026-11-20')
      await s.apply('c2', { kind: 'check', taskId: s.melk, occurrence: seen })
      expect((await melk()).dueDate).toBe('2026-11-20')
    } finally {
      vi.useRealTimers()
    }
  })

  test('an unknown Group id answers as not a Member', async () => {
    const s = await seed()
    expect(await s.apply('c1', { kind: 'check', taskId: s.melk }, 'nonsense')).toEqual({
      ok: false,
      dropped: 'not-a-member',
    })
  })
})
