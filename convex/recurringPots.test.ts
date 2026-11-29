import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  alice,
  bob,
  carol,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Recurring costs booked into a pot (APP-327): the link and its refusals,
 * and the monthly job that posts an automatic expense with the cost's split
 * ratio, at most once per cost per month.
 */

// Mid-November 2026: links made now post from December.
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 15)))
})
afterEach(() => {
  vi.useRealTimers()
})

/** Alice and Carol share the Jansen household; Bob is in another Group. */
async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: 'Alice',
      email: alice.email,
    })
    const bobId = await ctx.db.insert('users', {
      clerkId: bob.subject,
      name: 'Bob',
      email: bob.email,
    })
    const carolId = await ctx.db.insert('users', {
      clerkId: carol.subject,
      name: 'Carol',
      email: carol.email,
    })
    const jansen = await seedGroup(ctx, {
      name: 'Jansen Household',
      slug: 'jansen',
      inviteCode: 'jansen',
    })
    const devries = await seedGroup(ctx, {
      name: 'De Vries Household',
      slug: 'de-vries',
      inviteCode: 'devries',
    })
    await seedMember(ctx, jansen, aliceId, 'admin')
    await seedMember(ctx, jansen, carolId, 'member')
    await seedMember(ctx, devries, bobId, 'admin')
    return { aliceId, bobId, carolId }
  })
  const as = t.withIdentity(alice)
  const potId = await as.mutation(api.pots.create, {
    groupSlug: 'jansen',
    name: 'Household',
    memberIds: [ids.carolId],
    guests: [],
  })
  const pot = await as.query(api.pots.get, { groupSlug: 'jansen', potId })
  if (!pot) throw new Error('no pot')
  const [a, c] = pot.participants.map((p) => p._id)
  return { t, as, ...ids, potId, a, c }
}

type Seeded = Awaited<ReturnType<typeof seed>>

async function energy(
  { as, aliceId, carolId }: Seeded,
  frequency: 'monthly' | 'quarterly' | 'weekly' = 'monthly',
) {
  return await as.mutation(api.recurringCosts.create, {
    groupSlug: 'jansen',
    name: 'Energy',
    amountCents: 14_801,
    frequency,
    category: 'utilities',
    split: [
      { userId: aliceId, percent: 50 },
      { userId: carolId, percent: 50 },
    ],
  })
}

/** Run the monthly job for `month` through; how many expenses it posted. */
async function postDue(s: Seeded, args: { month?: string } = {}) {
  const count = () =>
    s.t.run(
      async (ctx) =>
        (await ctx.db.query('potExpenses').collect()).filter((e) => e.recurring)
          .length,
    )
  const before = await count()
  const first = await s.t.mutation(internal.recurringCosts.postDue, args)
  await s.t.finishAllScheduledFunctions(vi.runAllTimers)
  return { ...first, posted: (await count()) - before }
}

async function automatic(s: Seeded) {
  const pot = await s.as.query(api.pots.get, {
    groupSlug: 'jansen',
    potId: s.potId,
  })
  return (pot?.expenses ?? []).filter((e) => e.recurringMonth !== null)
}

describe('linking a recurring cost to a pot', () => {
  test('stores the pot and the payer', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    const cost = await s.as.query(api.recurringCosts.get, {
      id,
      groupSlug: 'jansen',
    })
    expect(cost?.potLink).toEqual({
      potId: s.potId,
      payerParticipantId: s.a,
      since: '2026-11',
    })
  })

  test('refuses a cost without a split', async () => {
    const s = await seed()
    const id = await s.as.mutation(api.recurringCosts.create, {
      groupSlug: 'jansen',
      name: 'Netflix',
      amountCents: 1399,
      frequency: 'monthly',
      category: 'media',
    })
    await expect(
      s.as.mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'jansen',
        potId: s.potId,
        payerParticipantId: s.a,
      }),
    ).rejects.toThrow(/split/)
  })

  test('refuses a split that names a Member outside the pot', async () => {
    const s = await seed()
    const id = await energy(s)
    const soloPot = await s.as.mutation(api.pots.create, {
      groupSlug: 'jansen',
      name: 'Alice alone',
      memberIds: [],
      guests: [],
    })
    const solo = await s.as.query(api.pots.get, {
      groupSlug: 'jansen',
      potId: soloPot,
    })
    await expect(
      s.as.mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'jansen',
        potId: soloPot,
        payerParticipantId: solo?.participants[0]._id as Id<'potParticipants'>,
      }),
    ).rejects.toThrow(/has to be in the pot/)
  })

  test('refuses a payer from another pot, and a pot of another Group', async () => {
    const s = await seed()
    const id = await energy(s)
    const other = await s.as.mutation(api.pots.create, {
      groupSlug: 'jansen',
      name: 'Other',
      memberIds: [s.carolId],
      guests: [],
    })
    const otherPot = await s.as.query(api.pots.get, {
      groupSlug: 'jansen',
      potId: other,
    })
    await expect(
      s.as.mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'jansen',
        potId: s.potId,
        payerParticipantId: otherPot?.participants[0]
          ._id as Id<'potParticipants'>,
      }),
    ).rejects.toThrow(/Whoever pays/)

    const bobPot = await s.t.withIdentity(bob).mutation(api.pots.create, {
      groupSlug: 'de-vries',
      name: 'Bob’s',
      memberIds: [],
      guests: [],
    })
    await expect(
      s.as.mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'jansen',
        potId: bobPot,
        payerParticipantId: s.a,
      }),
    ).rejects.toThrow(/Pot not found/)
    // And Bob cannot link Alice's cost at all.
    await expect(
      s.t.withIdentity(bob).mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'de-vries',
        potId: bobPot,
        payerParticipantId: s.a,
      }),
    ).rejects.toThrow()
  })

  test('a linked cost keeps a split its pot can post', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    await expect(
      s.as.mutation(api.recurringCosts.update, {
        id,
        groupSlug: 'jansen',
        name: 'Energy',
        amountCents: 14_801,
        frequency: 'monthly',
        category: 'utilities',
        split: [],
      }),
    ).rejects.toThrow(/split/)
  })
})

describe('the monthly job', () => {
  test('posts an automatic expense with the cost’s split, once a month', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })

    const first = await postDue(s, {
      month: '2026-12',
    })
    expect(first).toMatchObject({ posted: 1, done: true })
    // Twice in the same month posts nothing new.
    const again = await postDue(s, {
      month: '2026-12',
    })
    expect(again.posted).toBe(0)

    const posts = await automatic(s)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      description: 'Energy',
      amountCents: 14_801,
      date: '2026-12-01',
      paidBy: s.a,
      category: 'other',
      recurringMonth: '2026-12',
      split: {
        mode: 'shares',
        // The rounding cent goes to Alice, who pays.
        parts: [
          { participantId: s.a, shares: 50, owedCents: 7401 },
          { participantId: s.c, shares: 50, owedCents: 7400 },
        ],
      },
    })
    const pot = await s.as.query(api.pots.get, {
      groupSlug: 'jansen',
      potId: s.potId,
    })
    expect(pot?.participants.map((p) => p.balanceCents)).toEqual([7400, -7400])

    const history = await s.as.query(api.pots.history, {
      groupSlug: 'jansen',
      potId: s.potId,
    })
    expect(history?.[0]).toMatchObject({
      kind: 'expenseAdded',
      by: 'Alice',
      summary: 'Energy',
    })

    // The next month posts again.
    await postDue(s, { month: '2027-01' })
    expect(await automatic(s)).toHaveLength(2)
  })

  test('skips a month a quarterly cost is not due', async () => {
    const s = await seed()
    const id = await energy(s, 'quarterly')
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.c,
    })
    const may = await postDue(s, {
      month: '2027-05',
    })
    expect(may.posted).toBe(0)
    const april = await postDue(s, {
      month: '2027-04',
    })
    expect(april.posted).toBe(1)
    expect((await automatic(s))[0]).toMatchObject({
      date: '2027-04-01',
      amountCents: 14_801,
    })
  })

  test('posts a weekly cost’s month', async () => {
    const s = await seed()
    const id = await energy(s, 'weekly')
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    await postDue(s, { month: '2027-02' })
    // €148.01 a week is €7,696.52 a year, €641.38 a month.
    expect((await automatic(s))[0].amountCents).toBe(64_138)
  })

  test('an automatic expense edits and deletes like any other', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    await postDue(s, { month: '2026-12' })
    const [post] = await automatic(s)

    await s.t.withIdentity(carol).mutation(api.pots.updateExpense, {
      groupSlug: 'jansen',
      expenseId: post._id,
      description: 'Energy (estimate)',
      amountCents: 15_000,
      date: post.date,
      paidBy: s.a,
      category: 'other',
      split: { mode: 'equal', parts: [{ participantId: s.a }, { participantId: s.c }] },
    })
    const [edited] = await automatic(s)
    expect(edited).toMatchObject({
      description: 'Energy (estimate)',
      amountCents: 15_000,
      recurringMonth: '2026-12',
    })
    // The cost itself is untouched.
    const cost = await s.as.query(api.recurringCosts.get, {
      id,
      groupSlug: 'jansen',
    })
    expect(cost?.amountCents).toBe(14_801)

    await s.as.mutation(api.pots.removeExpense, {
      groupSlug: 'jansen',
      expenseId: post._id,
    })
    expect(await automatic(s)).toHaveLength(0)
  })

  test('unlinking stops future posts and keeps past ones', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    await postDue(s, { month: '2026-12' })
    await s.as.mutation(api.recurringCosts.unlinkFromPot, {
      id,
      groupSlug: 'jansen',
    })
    const later = await postDue(s, {
      month: '2027-01',
    })
    expect(later.posted).toBe(0)
    const posts = await automatic(s)
    expect(posts.map((p) => p.recurringMonth)).toEqual(['2026-12'])
  })

  test('skips a closed pot, and deleting the pot unlinks the cost', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    await s.as.mutation(api.pots.close, { groupSlug: 'jansen', potId: s.potId })
    const closed = await postDue(s, {
      month: '2026-12',
    })
    expect(closed.posted).toBe(0)
    // Its cost still edits while the pot is closed.
    await s.as.mutation(api.recurringCosts.update, {
      id,
      groupSlug: 'jansen',
      name: 'Energy',
      amountCents: 15_000,
      frequency: 'monthly',
      category: 'utilities',
      split: [
        { userId: s.aliceId, percent: 50 },
        { userId: s.carolId, percent: 50 },
      ],
    })

    await s.as.mutation(api.pots.remove, { groupSlug: 'jansen', potId: s.potId })
    const cost = await s.as.query(api.recurringCosts.get, {
      id,
      groupSlug: 'jansen',
    })
    expect(cost?.potLink).toBeUndefined()
  })

  test('a Member of the split leaving unlinks the cost', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    const groupId = await s.t.run(
      async (ctx) => (await ctx.db.get(id))?.groupId as Id<'groups'>,
    )
    await s.t.withIdentity(carol).mutation(api.groups.leaveGroup, { groupId })
    const cost = await s.as.query(api.recurringCosts.get, {
      id,
      groupSlug: 'jansen',
    })
    expect(cost?.split).toBeUndefined()
    expect(cost?.potLink).toBeUndefined()
    const result = await postDue(s, {
      month: '2026-12',
    })
    expect(result.posted).toBe(0)
  })

  test('walks every cost a page at a time', async () => {
    const s = await seed()
    const ids: Id<'recurringCosts'>[] = []
    for (let i = 0; i < 105; i++) ids.push(await energy(s))
    // The first, and two past the first page.
    for (const id of [ids[0], ids[103], ids[104]])
      await s.as.mutation(api.recurringCosts.linkToPot, {
        id,
        groupSlug: 'jansen',
        potId: s.potId,
        payerParticipantId: s.a,
      })
    const first = await postDue(s, { month: '2026-12' })
    expect(first.done).toBe(false)
    expect(first.posted).toBe(3)
  })

  test('the default month is the current one', async () => {
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 1, 4, 23)))
    await postDue(s)
    expect((await automatic(s))[0].date).toBe('2026-12-01')
  })

  test('a cost linked on the 1st before the job waits for the next month', async () => {
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 1, 2, 0)))
    const s = await seed()
    const id = await energy(s)
    await s.as.mutation(api.recurringCosts.linkToPot, {
      id,
      groupSlug: 'jansen',
      potId: s.potId,
      payerParticipantId: s.a,
    })
    expect((await postDue(s, { month: '2026-12' })).posted).toBe(0)
    expect((await postDue(s, { month: '2027-01' })).posted).toBe(1)
  })
})
