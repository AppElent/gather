/**
 * Leaving a shared Group, or deleting an account in one, when the Group holds
 * more than one transaction may read or write (APP-881). The backend here
 * refuses what Convex would.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  seedGroup,
  seedMember,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

type Harness = ReturnType<typeof testConvexWithLimits>

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

interface Home {
  t: Harness
  aliceId: Id<'users'>
  bobId: Id<'users'>
  homeId: Id<'groups'>
  otherId: Id<'groups'>
  calendarId: Id<'calendars'>
  otherCalendarId: Id<'calendars'>
  listId: Id<'taskLists'>
}

/**
 * Alice and Bob share Home; Bob is its admin. Alice is also in Other, whose
 * rows naming her must stay when she leaves Home.
 */
async function home(): Promise<Home> {
  const t = testConvexWithLimits()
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
    const homeId = await seedGroup(ctx, { name: 'Home', slug: 'home' })
    await seedMember(ctx, homeId, aliceId)
    await seedMember(ctx, homeId, bobId, 'admin')
    const otherId = await seedGroup(ctx, { name: 'Other', slug: 'other' })
    await seedMember(ctx, otherId, aliceId)
    await seedMember(ctx, otherId, bobId, 'admin')
    const calendar = (groupId: Id<'groups'>) =>
      ctx.db.insert('calendars', {
        groupId,
        name: 'Family',
        source: 'local',
        createdBy: bobId,
      })
    const calendarId = await calendar(homeId)
    const otherCalendarId = await calendar(otherId)
    const listId = await ctx.db.insert('taskLists', {
      groupId: homeId,
      name: 'Chores',
      provider: 'local',
      order: 0,
    })
    return { aliceId, bobId, homeId, otherId, calendarId, otherCalendarId, listId }
  })
  return { t, ...ids }
}

/** Events on this calendar, every one assigned to both of them. */
async function seedEvents(
  { t, aliceId, bobId }: Home,
  calendarId: Id<'calendars'>,
  many: number,
) {
  for (let start = 0; start < many; start += 5000)
    await t.run(async (ctx) => {
      for (let i = start; i < Math.min(start + 5000, many); i += 1)
        await ctx.db.insert('calendarEvents', {
          calendarId,
          title: `Event ${i}`,
          date: '2026-12-01',
          createdBy: bobId,
          assigneeIds: [aliceId, bobId],
        })
    })
}

/** How many events on this calendar still name Alice, and how many Bob. */
const assigned = ({ t, aliceId, bobId }: Home, calendarId: Id<'calendars'>) =>
  t.run(async (ctx) => {
    const events = await ctx.db
      .query('calendarEvents')
      .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
      .collect()
    return {
      alice: events.filter((e) => e.assigneeIds?.includes(aliceId)).length,
      bob: events.filter((e) => e.assigneeIds?.includes(bobId)).length,
    }
  })

async function settle(t: Harness) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
  const jobs = await t.run((ctx) =>
    ctx.db.system.query('_scheduled_functions').collect(),
  )
  expect(
    jobs.every(({ state }) => ['success', 'canceled'].includes(state.kind)),
  ).toBe(true)
}

const isMember = ({ t, aliceId }: Home, groupId: Id<'groups'>) =>
  t.run(async (ctx) =>
    (await ctx.db
      .query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', aliceId))
      .collect()).some((m) => m.groupId === groupId),
  )

describe('a Group above one transaction', () => {
  test('is left at once, and loses the Member from every row after', async () => {
    const h = await home()
    await seedEvents(h, h.calendarId, 16_500)
    await seedEvents(h, h.otherCalendarId, 3)

    await h.t.withIdentity(alice).mutation(api.groups.leaveGroup, {
      groupId: h.homeId,
    })
    // Access goes with the membership, in the leaving transaction.
    expect(await isMember(h, h.homeId)).toBe(false)
    await expect(
      h.t
        .withIdentity(alice)
        .query(api.calendar.listCalendars, {
          groupSlug: 'home',
          paginationOpts: { numItems: 10, cursor: null },
        }),
    ).rejects.toThrow()

    await settle(h.t)
    expect(await assigned(h, h.calendarId)).toEqual({ alice: 0, bob: 16_500 })
    // Nobody else's rows change, and nothing in her other Group does.
    expect(await assigned(h, h.otherCalendarId)).toEqual({ alice: 3, bob: 3 })
  }, 120_000)

  test('is left by an account being deleted, and the rest stays', async () => {
    const h = await home()
    await seedEvents(h, h.calendarId, 16_500)

    await h.t.withIdentity(alice).mutation(api.accounts.deleteAccount, {})
    await settle(h.t)

    expect(await h.t.run((ctx) => ctx.db.get(h.aliceId))).toBeNull()
    expect(await h.t.run((ctx) => ctx.db.get(h.homeId))).not.toBeNull()
    expect(await assigned(h, h.calendarId)).toEqual({ alice: 0, bob: 16_500 })
  }, 120_000)
})

test('kit receipts drain past a page even if the departing person rejoins', async () => {
  const { t, aliceId, homeId } = await home()
  const receipt = await t.run(async (ctx) => {
    const member = await ctx.db.query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', aliceId))
      .filter((q) => q.eq(q.field('groupId'), homeId)).unique()
    if (!member) throw new Error('Missing fixture member')
    const itemId = await ctx.db.insert('kitItems', {
      groupId: homeId, name: 'Water', unit: 'l', revision: 1, targetMilli: 1000,
    })
    const batchId = await ctx.db.insert('kitBatches', {
      groupId: homeId, itemId, quantityMilli: 1000, dateKind: 'bestBefore',
      labelDay: '2027-01-01', revision: 1,
    })
    const receipt = { groupId: homeId, batchId, queuedAt: 1 }
    for (let i = 0; i < 510; i++) {
      await ctx.db.insert('kitNotices', {
        ...receipt, membershipId: member._id,
        labelDay: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
      })
    }
    return receipt
  })
  await t.withIdentity(alice).mutation(api.groups.leaveGroup, { groupId: homeId })
  const newMember = await t.run(async (ctx) => {
    const membershipId = await seedMember(ctx, homeId, aliceId)
    await ctx.db.insert('kitNotices', { ...receipt, membershipId, labelDay: '2027-01-01' })
    return membershipId
  })
  await settle(t)
  expect(await t.run((ctx) => ctx.db.query('kitNotices').collect())).toMatchObject([
    { membershipId: newMember },
  ])
  expect(await t.run((ctx) => ctx.db.get(receipt.batchId))).toMatchObject({ quantityMilli: 1000 })
})

test('every walk goes on from where the page stopped', async () => {
  const h = await home()
  const { t, aliceId, bobId, homeId, listId } = h
  await t.run(async (ctx) => {
    const potId = await ctx.db.insert('expensePots', {
      groupId: homeId,
      name: 'Holiday',
      status: 'open',
      createdBy: bobId,
      createdAt: 1,
    })
    for (let i = 0; i < 600; i += 1) {
      await ctx.db.insert('potParticipants', {
        groupId: homeId,
        potId,
        party: { userId: aliceId, name: 'Alice' },
        paymentLink: 'https://tikkie.me/pay/Alice/1',
        order: i,
      })
      await ctx.db.insert('potHistory', {
        groupId: homeId,
        potId,
        at: i,
        by: { userId: aliceId, name: 'Alice' },
        kind: 'expenseAdded',
        summary: `Line ${i}`,
      })
      await ctx.db.insert('tasks', {
        listId,
        title: `Task ${i}`,
        done: false,
        createdBy: bobId,
        order: i,
        assigneeId: aliceId,
        reminder: {
          userId: aliceId,
          date: '2030-01-01',
          time: '09:00',
          timeZone: 'Europe/Amsterdam',
        },
      })
      await ctx.db.insert('recurringCosts', {
        groupId: homeId,
        createdByUserId: bobId,
        name: `Cost ${i}`,
        amountCents: 100,
        frequency: 'monthly',
        category: 'utilities',
        split: [
          { userId: aliceId, percent: 50 },
          { userId: bobId, percent: 50 },
        ],
        order: i,
      })
      await ctx.db.insert('groceryStaples', {
        groupId: homeId,
        name: `Staple ${i}`,
        key: `staple ${i}`,
        aisle: 'dairy',
        low: false,
        createdBy: bobId,
        keptBy: [aliceId, bobId],
      })
    }
  })
  await seedEvents(h, h.calendarId, 600)
  await t.run(async (ctx) => {
    const [event] = await ctx.db.query('calendarEvents').take(1)
    for (let i = 0; event && i < 600; i += 1)
      await ctx.db.insert('calendarEventExceptions', {
        groupId: homeId,
        eventId: event._id,
        occurrenceDate: `2027-${i}`,
        override: { assigneeIds: [aliceId, bobId] },
      })
  })

  await t.withIdentity(alice).mutation(api.groups.leaveGroup, {
    groupId: homeId,
  })
  await settle(t)

  const left = await t.run(async (ctx) => ({
    tasks: (await ctx.db.query('tasks').collect()).filter(
      (task) => task.reminder || task.assigneeId,
    ).length,
    splits: (await ctx.db.query('recurringCosts').collect()).filter(
      (cost) => cost.split,
    ).length,
    staples: (await ctx.db.query('groceryStaples').collect()).filter(
      (staple) => staple.keptBy?.includes(aliceId),
    ).length,
    participants: (await ctx.db.query('potParticipants').collect()).filter(
      (p) => p.party.userId || p.paymentLink || p.party.name !== 'Alice',
    ).length,
    history: (await ctx.db.query('potHistory').collect()).filter(
      (line) => line.by.userId || line.by.name !== 'Alice',
    ).length,
    exceptions: (await ctx.db.query('calendarEventExceptions').collect())
      .filter((e) => e.override?.assigneeIds?.includes(aliceId)).length,
    exceptionsForBob: (await ctx.db.query('calendarEventExceptions').collect())
      .filter((e) => e.override?.assigneeIds?.includes(bobId)).length,
  }))
  expect(left).toEqual({
    tasks: 0,
    splits: 0,
    staples: 0,
    participants: 0,
    history: 0,
    exceptions: 0,
    exceptionsForBob: 600,
  })
  expect(await assigned(h, h.calendarId)).toEqual({ alice: 0, bob: 600 })
}, 60_000)

test('a Member back in the Group before a step runs is not taken out', async () => {
  const h = await home()
  await seedEvents(h, h.calendarId, 3)
  await h.t.run(async (ctx) => {
    const membership = (
      await ctx.db
        .query('memberships')
        .withIndex('by_user', (q) => q.eq('userId', h.aliceId))
        .collect()
    ).find((m) => m.groupId === h.homeId)
    if (membership) await ctx.db.delete(membership._id)
  })
  await h.t.run((ctx) => seedMember(ctx, h.homeId, h.aliceId))

  await h.t.mutation(internal.cascade.detachMember, {
    userId: h.aliceId,
    groupId: h.homeId,
    cursor: { phase: 'reminders' },
  })
  expect(await assigned(h, h.calendarId)).toEqual({ alice: 3, bob: 3 })
})
