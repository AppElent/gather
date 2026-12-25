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
 * Turns at a chore (APP-1089), through the real functions: completing a
 * repeating chore passes it to the next Member in its rotation, undo passes
 * it back, and a Member who left is skipped.
 *
 * Alice, Bob and Carol share the Household. Carol is not in the Club.
 */

type Harness = ReturnType<typeof testConvex>

const HOUSE = 'house'
const TODAY = '2026-11-20'
const WEEKLY = { mode: 'fixed', unit: 'week', every: 1, weekdays: [5] } as const

function stubExpo() {
  const sent: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      if (url.endsWith('/push/send')) {
        const data = (body as { to: string }[]).map((message, index) => {
          sent.push(message.to)
          return { status: 'ok', id: `ticket-${sent.length}-${index}` }
        })
        return Response.json({ data })
      }
      return Response.json({ data: {} })
    }),
  )
  return sent
}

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
    const carolMembership = await seedMember(ctx, house, carol)
    const chores = await ctx.db.insert('taskLists', {
      groupId: house,
      name: 'House',
      kind: 'chores',
      provider: 'local',
      order: 0,
    })
    const plain = await ctx.db.insert('taskLists', {
      groupId: house,
      name: 'Errands',
      provider: 'local',
      order: 1,
    })
    const bins = await ctx.db.insert('tasks', {
      listId: chores,
      title: 'Take the bins out',
      done: false,
      createdBy: alice,
      order: 0,
      dueDate: TODAY,
      repeat: { ...WEEKLY, weekdays: [...WEEKLY.weekdays] },
    })
    const errand = await ctx.db.insert('tasks', {
      listId: plain,
      title: 'Post office',
      done: false,
      createdBy: alice,
      order: 0,
    })
    return { alice, bob, carol, carolMembership, house, chores, bins, errand }
  })
}

async function taskOf(t: Harness, id: Id<'tasks'>) {
  return await t.run(async (ctx) => ctx.db.get(id))
}

async function phone(t: Harness, who: typeof asBob) {
  await t.withIdentity(who).mutation(api.notifications.registerDevice, {
    token: `ExponentPushToken[${who.name}]`,
    platform: 'ios',
    locale: 'en',
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('setting turns', () => {
  test('gives an unassigned chore to the first in turn and keeps the order', async () => {
    const t = testConvex()
    const w = await world(t)
    await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.bob, w.alice, w.bob, w.carol],
    })
    const task = await taskOf(t, w.bins)
    expect(task?.rotation).toEqual([w.bob, w.alice, w.carol])
    expect(task?.assigneeId).toBe(w.bob)
    expect(task?.assignmentNotice?.by).toBe(w.alice)
  })

  test('keeps an assignee who is taking turns, and stopping keeps the assignee', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      assigneeId: w.carol,
    })
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.carol],
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.carol)

    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: null,
    })
    const task = await taskOf(t, w.bins)
    expect(task?.rotation).toBeUndefined()
    expect(task?.assigneeId).toBe(w.carol)
  })

  test('is refused outside a chores list and for a non-Member', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await expect(
      asA.mutation(api.tasks.setRotation, {
        taskId: w.errand,
        groupSlug: HOUSE,
        rotation: [w.alice],
      }),
    ).rejects.toThrow(/not-chores-list/)

    const stranger = await t.run(async (ctx) =>
      ctx.db.insert('users', {
        clerkId: 'clerk_stranger',
        name: 'Stranger',
        email: 's@example.com',
      }),
    )
    await expect(
      asA.mutation(api.tasks.setRotation, {
        taskId: w.bins,
        groupSlug: HOUSE,
        rotation: [w.alice, stranger],
      }),
    ).rejects.toThrow()
    expect((await taskOf(t, w.bins))?.rotation).toBeUndefined()
  })
})

describe('completing a chore with turns', () => {
  test('passes it to the next in turn after whoever did it, and tells them', async () => {
    const t = testConvex()
    const w = await world(t)
    await phone(t, asBob)
    await phone(t, asCarol)
    await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob, w.carol],
    })
    const sent = stubExpo()

    // Bob does Alice's turn: the next turn is the one after Bob, Carol's.
    const done = await t
      .withIdentity(asBob)
      .mutation(api.tasks.toggleDone, { taskId: w.bins, groupSlug: HOUSE, today: TODAY })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(done?.completionId).toBeDefined()
    const task = await taskOf(t, w.bins)
    expect(task?.assigneeId).toBe(w.carol)
    expect(task?.assignmentNotice?.by).toBe(w.bob)
    expect(sent).toEqual(['ExponentPushToken[Carol]'])
  })

  test('skips a Member who left the Group', async () => {
    const t = testConvex()
    const w = await world(t)
    await t.withIdentity(asAlice).mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.carol, w.bob],
    })
    await t.run(async (ctx) => ctx.db.delete(w.carolMembership))

    await t
      .withIdentity(asAlice)
      .mutation(api.tasks.toggleDone, { taskId: w.bins, groupSlug: HOUSE, today: TODAY })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
  })

  test('undo gives the turn back, unless the chore was reassigned since', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const before = await taskOf(t, w.bins)

    const first = await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
    await asA.mutation(api.tasks.undoCompletion, {
      completionId: first!.completionId,
      groupSlug: HOUSE,
    })
    const undone = await taskOf(t, w.bins)
    expect(undone?.assigneeId).toBe(w.alice)
    expect(undone?.assignmentNotice).toEqual(before?.assignmentNotice)
    expect(undone?.dueDate).toBe(TODAY)

    const second = await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      assigneeId: w.carol,
    })
    await asA.mutation(api.tasks.undoCompletion, {
      completionId: second!.completionId,
      groupSlug: HOUSE,
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.carol)
  })

  test('a chore without turns keeps its assignee', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      assigneeId: w.bob,
    })
    await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
  })
})

describe('turns stay with a chores list and a repeat', () => {
  test('a chore moved off the chores list stops taking turns', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const plain = await t.run(async (ctx) => {
      const task = await ctx.db.get(w.errand)
      return task!.listId
    })
    await asA.mutation(api.tasks.moveToList, {
      taskId: w.bins,
      groupSlug: HOUSE,
      listId: plain,
    })
    await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    const task = await taskOf(t, w.bins)
    expect(task?.rotation).toBeUndefined()
    expect(task?.assigneeId).toBe(w.alice)
  })

  test('a one-off chore cannot take turns, and dropping the repeat ends them', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    const oneOff = await t.run(async (ctx) =>
      ctx.db.insert('tasks', {
        listId: w.chores,
        title: 'Defrost the freezer',
        done: false,
        createdBy: w.alice,
        order: 1,
      }),
    )
    await expect(
      asA.mutation(api.tasks.setRotation, {
        taskId: oneOff,
        groupSlug: HOUSE,
        rotation: [w.alice],
      }),
    ).rejects.toThrow(/turns-need-repeat/)

    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      repeat: null,
    })
    const task = await taskOf(t, w.bins)
    expect(task?.repeat).toBeUndefined()
    expect(task?.rotation).toBeUndefined()
  })
})

describe('one completion, one assignment', () => {
  test('completing and giving it to someone in one update tells only who has it after', async () => {
    const t = testConvex()
    const w = await world(t)
    await phone(t, asBob)
    await phone(t, asCarol)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const sent = stubExpo()

    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      done: true,
      assigneeId: w.carol,
      today: TODAY,
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    // Alice did it, so the turn goes after her: Bob, not Carol.
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
    expect(sent).toEqual(['ExponentPushToken[Bob]'])
  })

  test('undo leaves a chore that was given away and back by hand', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const done = await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    for (const assigneeId of [w.carol, w.bob])
      await asA.mutation(api.tasks.update, {
        taskId: w.bins,
        groupSlug: HOUSE,
        assigneeId,
      })
    await asA.mutation(api.tasks.undoCompletion, {
      completionId: done!.completionId,
      groupSlug: HOUSE,
    })
    const task = await taskOf(t, w.bins)
    expect(task?.assigneeId).toBe(w.bob)
    expect(task?.dueDate).toBe(TODAY)
  })
})

describe('retries and undo in a row', () => {
  test('a retried completion of an occurrence already done changes nothing', async () => {
    const t = testConvex()
    const w = await world(t)
    await phone(t, asBob)
    await phone(t, asCarol)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const sent = stubExpo()
    const write = {
      taskId: w.bins,
      groupSlug: HOUSE,
      done: true,
      assigneeId: w.carol,
      occurrence: TODAY,
      today: TODAY,
    }
    const first = await asA.mutation(api.tasks.update, write)
    expect(await asA.mutation(api.tasks.update, write)).toBeNull()
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
    expect(sent).toEqual(['ExponentPushToken[Bob]'])
    await asA.mutation(api.tasks.undoCompletion, {
      completionId: first!.completionId,
      groupSlug: HOUSE,
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.carol)
  })

  test('undoing two completions after a hand assignment keeps it', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob, w.carol],
    })
    const one = await asA.mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    const two = await t.withIdentity(asBob).mutation(api.tasks.toggleDone, {
      taskId: w.bins,
      groupSlug: HOUSE,
      today: TODAY,
    })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.carol)
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      assigneeId: w.bob,
    })
    for (const done of [two, one])
      await asA.mutation(api.tasks.undoCompletion, {
        completionId: done!.completionId,
        groupSlug: HOUSE,
      })
    expect((await taskOf(t, w.bins))?.assigneeId).toBe(w.bob)
  })

  test('someone outside the Group cannot set turns', async () => {
    const t = testConvex()
    const w = await world(t)
    const outsider = { subject: 'clerk_dave', name: 'Dave', email: 'd@example.com' }
    await t.withIdentity(outsider).mutation(api.users.ensureUser, {})
    await expect(
      t.withIdentity(outsider).mutation(api.tasks.setRotation, {
        taskId: w.bins,
        groupSlug: HOUSE,
        rotation: [w.alice],
      }),
    ).rejects.toThrow()
    await expect(
      t.mutation(api.tasks.setRotation, {
        taskId: w.bins,
        groupSlug: HOUSE,
        rotation: [w.alice],
      }),
    ).rejects.toThrow()
    expect((await taskOf(t, w.bins))?.rotation).toBeUndefined()
  })

  test('a retry that also sends the due date it saw completes nothing again', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const write = {
      taskId: w.bins,
      groupSlug: HOUSE,
      done: true,
      assigneeId: w.bob,
      occurrence: TODAY,
      dueDate: TODAY,
      today: TODAY,
    }
    const asC = t.withIdentity(asCarol)
    await asC.mutation(api.tasks.update, write)
    const after = await taskOf(t, w.bins)
    expect(await asC.mutation(api.tasks.update, write)).toBeNull()

    const task = await taskOf(t, w.bins)
    expect(task?.assigneeId).toBe(after?.assigneeId)
    expect(task?.dueDate).toBe(after?.dueDate)
    const history = await t.run(async (ctx) =>
      ctx.db
        .query('taskCompletions')
        .withIndex('by_task', (q) => q.eq('taskId', w.bins))
        .collect(),
    )
    expect(history).toHaveLength(1)
  })

  test('a retry after the repeat was stopped neither closes nor reassigns it', async () => {
    const t = testConvex()
    const w = await world(t)
    const asA = t.withIdentity(asAlice)
    await asA.mutation(api.tasks.setRotation, {
      taskId: w.bins,
      groupSlug: HOUSE,
      rotation: [w.alice, w.bob],
    })
    const write = {
      taskId: w.bins,
      groupSlug: HOUSE,
      done: true,
      assigneeId: w.carol,
      occurrence: TODAY,
      today: TODAY,
    }
    await asA.mutation(api.tasks.update, write)
    await asA.mutation(api.tasks.update, {
      taskId: w.bins,
      groupSlug: HOUSE,
      repeat: null,
    })
    await asA.mutation(api.tasks.update, write)
    const task = await taskOf(t, w.bins)
    expect(task?.done).toBe(false)
    expect(task?.assigneeId).toBe(w.bob)
  })
})

