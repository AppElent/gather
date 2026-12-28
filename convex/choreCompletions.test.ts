import { addDays } from '@gather/core/civil-date'
import { occurrenceOf } from '@gather/core/task-repeat'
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
 * One occurrence completed once (APP-2204), and who did what on a chores
 * list, through the real functions.
 *
 * Two phones that tick the same occurrence before either sees the other's
 * change both send the due date they saw; the second finds the task moved on
 * and completes nothing. Alice, Bob and Carol share the Household; Alice
 * alone is in the Club.
 */

type Harness = ReturnType<typeof testConvex>

const HOUSE = 'house'
const CLUB = 'club'
const TODAY = '2026-11-20'
const FIXED = { mode: 'fixed', unit: 'week', every: 1, weekdays: [5] } as const
const AFTER = { mode: 'afterDone', unit: 'day', every: 3 } as const

async function world(t: Harness) {
  for (const who of [asAlice, asBob, asCarol])
    await t.withIdentity(who).mutation(api.users.ensureUser, {})
  return await t.run(async (ctx) => {
    const idOf = async (subject: string) => {
      const row = await ctx.db
        .query('users')
        .withIndex('by_clerkId', (q) => q.eq('clerkId', subject))
        .unique()
      if (!row) throw new Error('no user')
      return row._id
    }
    const alice = await idOf(asAlice.subject)
    const bob = await idOf(asBob.subject)
    const carol = await idOf(asCarol.subject)
    const house = await seedGroup(ctx, { name: 'Household', slug: HOUSE })
    await seedMember(ctx, house, alice, 'admin')
    await seedMember(ctx, house, bob)
    await seedMember(ctx, house, carol)
    const club = await seedGroup(ctx, { name: 'Club', slug: CLUB })
    await seedMember(ctx, club, alice, 'admin')
    const list = (groupId: Id<'groups'>, name: string, kind?: 'chores') =>
      ctx.db.insert('taskLists', {
        groupId,
        name,
        ...(kind ? { kind } : {}),
        provider: 'local',
        order: 0,
      })
    const chores = await list(house, 'House', 'chores')
    const errands = await list(house, 'Errands')
    const clubChores = await list(club, 'Clubhouse', 'chores')
    return {
      alice,
      bob,
      carol,
      house,
      chores,
      errands,
      clubChores,
    }
  })
}

async function newChore(
  t: Harness,
  w: Awaited<ReturnType<typeof world>>,
  repeat: typeof FIXED | typeof AFTER,
  dueDate: string | null = TODAY,
  listId: Id<'taskLists'> = w.chores,
) {
  return await t.run(async (ctx) =>
    ctx.db.insert('tasks', {
      listId,
      title: 'Wash up',
      done: false,
      createdBy: w.alice,
      order: 0,
      ...(dueDate ? { dueDate } : {}),
      repeat:
        repeat.mode === 'fixed'
          ? { ...repeat, weekdays: [...repeat.weekdays] }
          : { ...repeat },
    }),
  )
}

async function taskOf(t: Harness, id: Id<'tasks'>) {
  return await t.run(async (ctx) => ctx.db.get(id))
}

async function completionsOf(t: Harness, id: Id<'tasks'>) {
  return await t.run(async (ctx) =>
    ctx.db
      .query('taskCompletions')
      .withIndex('by_task', (q) => q.eq('taskId', id))
      .collect(),
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('two phones tick the same occurrence', () => {
  const cases = [
    { name: 'a fixed repeat', repeat: FIXED, dueDate: TODAY, turns: false },
    { name: 'a fixed repeat with turns', repeat: FIXED, dueDate: TODAY, turns: true },
    { name: 'an after-done repeat', repeat: AFTER, dueDate: TODAY, turns: false },
    { name: 'an after-done repeat with turns', repeat: AFTER, dueDate: TODAY, turns: true },
    {
      name: 'an after-done repeat never done before (no date)',
      repeat: AFTER,
      dueDate: null,
      turns: true,
    },
  ] as const
  // Each case as phones send it now (`occurrenceOf`) and as installed apps
  // and the watch send it (the bare due date).
  const sends = cases.flatMap((each) => [
    { ...each, token: true, how: 'occurrenceOf' },
    { ...each, token: false, how: 'a bare date' },
  ])

  test.each(sends)(
    '$name, sent as $how: one completion, one move, one turn passed',
    async ({ repeat, dueDate, turns, token }) => {
      const t = testConvex()
      const w = await world(t)
      const id = await newChore(t, w, repeat, dueDate)
      if (turns) {
        await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
          taskId: id,
          groupSlug: HOUSE,
          rotation: [w.alice, w.bob, w.carol],
        })
      }
      const seen = token ? occurrenceOf((await taskOf(t, id))!) : dueDate

      const first = await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
        taskId: id,
        groupSlug: HOUSE,
        today: TODAY,
        occurrence: seen,
      })
      expect(first).not.toBeNull()
      const afterFirst = await taskOf(t, id)

      // Bob's phone had not seen Alice's tick: it sends the same occurrence,
      // once by a tick and once by an update (the watch, an agent).
      const second = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
        taskId: id,
        groupSlug: HOUSE,
        today: TODAY,
        occurrence: seen,
      })
      expect(second).toBeNull()
      const third = await t.withIdentity(asBob).mutation(api.tasks.update, {
        taskId: id,
        groupSlug: HOUSE,
        done: true,
        today: TODAY,
        occurrence: seen,
      })
      expect(third).toBeNull()

      const afterAll = await taskOf(t, id)
      expect(afterAll?.dueDate).toBe(afterFirst?.dueDate)
      expect(afterAll?.dueDate).toBe(first?.dueDate)
      expect(afterAll?.assigneeId).toBe(turns ? w.bob : undefined)
      expect(afterAll?.done).toBe(false)
      expect(await completionsOf(t, id)).toHaveLength(1)

      // The next occurrence is still there to be done, by Bob in his turn.
      const next = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
        taskId: id,
        groupSlug: HOUSE,
        today: TODAY,
        occurrence: afterAll ? occurrenceOf(afterAll) : null,
      })
      expect(next).not.toBeNull()
      expect(await completionsOf(t, id)).toHaveLength(2)
      expect((await taskOf(t, id))?.assigneeId).toBe(turns ? w.carol : undefined)

      // And the duplicate counted nothing in who did what.
      const shares = await t.withIdentity(asCarol).query(api.chores.shares, {
        groupSlug: HOUSE,
        listId: w.chores,
        today: TODAY,
      })
      expect(shares?.total).toBe(2)
      expect(shares?.shares.map((s) => [s.name, s.count])).toEqual([
        ['Alice', 1],
        ['Bob', 1],
      ])
    },
  )

  test('a stale tick changes nothing on the task', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: TODAY,
    })
    const before = await taskOf(t, id)
    await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: TODAY,
    })
    expect(await taskOf(t, id)).toEqual(before)
  })

  test('an early completion that keeps its due date is still done once', async () => {
    const t = testConvex()
    const w = await world(t)
    // Every three days after done, due in three days: done today, it is due
    // on that same day again.
    const due = addDays(TODAY, 3)
    const id = await newChore(t, w, AFTER, due)
    await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
      taskId: id,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob, w.carol],
    })
    const seen = occurrenceOf((await taskOf(t, id))!)
    const first = await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    expect(first?.dueDate).toBe(due)
    const stale = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    expect(stale).toBeNull()
    expect(await completionsOf(t, id)).toHaveLength(1)
    expect((await taskOf(t, id))?.assigneeId).toBe(w.bob)

    // Bob, having seen it, does the next one.
    const fresh = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: occurrenceOf((await taskOf(t, id))!),
    })
    expect(fresh).not.toBeNull()
    expect(await completionsOf(t, id)).toHaveLength(2)
    expect((await taskOf(t, id))?.assigneeId).toBe(w.carol)
  })

  test('a tick from before an undo does not complete the occurrence it brings back', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    const seen = occurrenceOf((await taskOf(t, id))!)
    const done = await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    await t.withIdentity(asAlice).mutation(api.tasks.undoCompletion, {
      completionId: done!.completionId,
      groupSlug: HOUSE,
    })
    expect((await taskOf(t, id))?.dueDate).toBe(TODAY)
    const replay = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    expect(replay).toBeNull()
    expect(await completionsOf(t, id)).toHaveLength(0)
    // Ticked as it is now, it completes.
    const again = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: occurrenceOf((await taskOf(t, id))!),
    })
    expect(again).not.toBeNull()
  })

  test('a stale tick does not close a task whose repeat was stopped since', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    const seen = occurrenceOf((await taskOf(t, id))!)
    await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    await t.withIdentity(asAlice).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      repeat: null,
    })
    for (const send of ['tick', 'update'] as const) {
      if (send === 'tick')
        await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
          taskId: id,
          groupSlug: HOUSE,
          today: TODAY,
          occurrence: seen,
        })
      else
        await t.withIdentity(asBob).mutation(api.tasks.update, {
          taskId: id,
          groupSlug: HOUSE,
          done: true,
          today: TODAY,
          occurrence: seen,
        })
      expect((await taskOf(t, id))?.done).toBe(false)
    }
  })

  test('a stale completion never opens a task closed since, nor brings its repeat back', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    const seen = occurrenceOf((await taskOf(t, id))!)
    await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    // Alice stops the repeat and closes it.
    await t.withIdentity(asAlice).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      repeat: null,
    })
    await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
    })
    const closed = await taskOf(t, id)
    expect(closed?.done).toBe(true)
    await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    await t.withIdentity(asBob).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      done: true,
      today: TODAY,
      occurrence: seen,
      repeat: { ...FIXED, weekdays: [...FIXED.weekdays] },
      dueDate: TODAY,
    })
    expect(await taskOf(t, id)).toEqual(closed)
  })

  test('a tick from before the repeat stopped neither closes the task nor brings the repeat back', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    const seen = occurrenceOf((await taskOf(t, id))!)
    // Alice stops the repeat without completing it.
    await t.withIdentity(asAlice).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      repeat: null,
    })
    const stopped = await taskOf(t, id)
    await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: id,
      groupSlug: HOUSE,
      today: TODAY,
      occurrence: seen,
    })
    await t.withIdentity(asBob).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      done: true,
      today: TODAY,
      occurrence: seen,
      repeat: { ...FIXED, weekdays: [...FIXED.weekdays] },
    })
    expect(await taskOf(t, id)).toEqual(stopped)
    expect(await completionsOf(t, id)).toHaveLength(0)
  })

  test('a completion that also moves the date completes the occurrence seen', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    const result = await t.withIdentity(asAlice).mutation(api.tasks.update, {
      taskId: id,
      groupSlug: HOUSE,
      done: true,
      dueDate: addDays(TODAY, 1),
      today: TODAY,
      occurrence: occurrenceOf((await taskOf(t, id))!),
    })
    expect(result).not.toBeNull()
    expect(await completionsOf(t, id)).toHaveLength(1)
  })

  test('a tick without an occurrence, as installed apps send, still completes', async () => {
    const t = testConvex()
    const w = await world(t)
    const id = await newChore(t, w, FIXED)
    for (const who of [asAlice, asBob])
      await t
        .withIdentity(who)
        .mutation(api.tasks.toggleDone, { taskId: id, groupSlug: HOUSE, today: TODAY })
    expect(await completionsOf(t, id)).toHaveLength(2)
  })
})

describe('who did what', () => {
  test('counts the period by whoever completed it, covering included', async () => {
    const t = testConvex()
    const w = await world(t)
    const bins = await newChore(t, w, FIXED)
    await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
      taskId: bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    // Alice does her turn, then covers Bob's.
    for (let round = 0; round < 2; round++) {
      const task = await taskOf(t, bins)
      await t.withIdentity(asAlice).mutation(api.tasks.toggleDone, {
        taskId: bins,
        groupSlug: HOUSE,
        today: TODAY,
        occurrence: task ? occurrenceOf(task) : null,
      })
    }
    const shares = await t.withIdentity(asBob).query(api.chores.shares, {
      groupSlug: HOUSE,
      listId: w.chores,
      today: TODAY,
    })
    expect(shares).toEqual({
      since: addDays(TODAY, -27),
      until: TODAY,
      total: 2,
      shares: [{ userId: w.alice, name: 'Alice', count: 2 }],
    })
  })

  test('leaves out other lists, other Groups and days outside the period', async () => {
    const t = testConvex()
    const w = await world(t)
    const ids = {
      inside: await newChore(t, w, FIXED),
      errand: await newChore(t, w, FIXED, TODAY, w.errands),
      club: await newChore(t, w, FIXED, TODAY, w.clubChores),
    }
    // A completion on every one of them, and two on the chores list at the
    // edges of the period: the first day in it and the day before.
    await t.run(async (ctx) => {
      const row = (
        taskId: Id<'tasks'>,
        groupId: Id<'groups'>,
        completedBy: Id<'users'>,
        completedOn: string,
      ) =>
        ctx.db.insert('taskCompletions', {
          groupId,
          taskId,
          completedBy,
          completedAt: Date.parse(`${completedOn}T12:00:00Z`),
          completedOn,
          nextDueDate: addDays(completedOn, 7),
        })
      const club = (await ctx.db.get(w.clubChores))?.groupId
      if (!club) throw new Error('no club')
      await row(ids.inside, w.house, w.carol, addDays(TODAY, -28))
      await row(ids.inside, w.house, w.bob, addDays(TODAY, -27))
      await row(ids.inside, w.house, w.carol, TODAY)
      await row(ids.errand, w.house, w.alice, TODAY)
      await row(ids.club, club, w.alice, TODAY)
    })
    const shares = await t.withIdentity(asAlice).query(api.chores.shares, {
      groupSlug: HOUSE,
      listId: w.chores,
      today: TODAY,
    })
    expect(shares?.total).toBe(2)
    // Equal counts read by name.
    expect(shares?.shares.map((s) => [s.name, s.count])).toEqual([
      ['Bob', 1],
      ['Carol', 1],
    ])
  })

  test('says plainly when nobody completed anything', async () => {
    const t = testConvex()
    const w = await world(t)
    await newChore(t, w, FIXED)
    const shares = await t.withIdentity(asAlice).query(api.chores.shares, {
      groupSlug: HOUSE,
      listId: w.chores,
      today: TODAY,
    })
    expect(shares).toEqual({
      since: addDays(TODAY, -27),
      until: TODAY,
      total: 0,
      shares: [],
    })
  })

  test('has nothing for a list that is no chores list or not in the Group', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    expect(
      await asA.query(api.chores.shares, { groupSlug: HOUSE, listId: w.errands }),
    ).toBeNull()
    expect(
      await asA.query(api.chores.shares, { groupSlug: HOUSE, listId: w.clubChores }),
    ).toBeNull()
    // Bob is no Member of the Club: refused, not answered empty.
    await expect(
      t
        .withIdentity(asBob)
        .query(api.chores.shares, { groupSlug: CLUB, listId: w.clubChores }),
    ).rejects.toThrow()
  })
})
