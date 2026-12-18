import { describe, expect, test } from 'vitest'

import {
  alice,
  bob,
  carol,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { detachFromGroup } from './lib/groupCascade'

/**
 * Expense pots through their real functions (APP-324): Group access, the
 * server working out the split itself, balances derived on read, and the
 * history line every write leaves.
 */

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
    return { aliceId, bobId, carolId, jansen, devries }
  })
  return { t, ...ids }
}

async function withPot() {
  const seeded = await seed()
  const potId = await seeded.t
    .withIdentity(alice)
    .mutation(api.pots.create, {
      groupSlug: 'jansen',
      name: 'Weekend Texel',
      memberIds: [seeded.carolId],
      guests: ['Noor'],
    })
  const pot = await seeded.t
    .withIdentity(alice)
    .query(api.pots.get, { groupSlug: 'jansen', potId })
  if (!pot) throw new Error('no pot')
  const [a, c, n] = pot.participants.map((p) => p._id)
  return { ...seeded, potId, a, c, n }
}

function expense(
  potId: Id<'expensePots'>,
  paidBy: Id<'potParticipants'>,
  amountCents: number,
  split: {
    mode: 'equal' | 'shares' | 'exact'
    parts: {
      participantId: Id<'potParticipants'>
      shares?: number
      owedCents?: number
    }[]
  },
) {
  return {
    groupSlug: 'jansen',
    potId,
    description: 'Groceries',
    amountCents,
    date: '2026-11-14',
    paidBy,
    category: 'groceries' as const,
    split,
  }
}

describe('pots', () => {
  test('a new pot holds its maker, the chosen Members and guests', async () => {
    const { t, potId } = await withPot()
    const pot = await t
      .withIdentity(carol)
      .query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.participants.map((p) => [p.name, p.guest])).toEqual([
      ['Alice', false],
      ['Carol', false],
      ['Noor', true],
    ])
    expect(pot?.myParticipantId).toBe(pot?.participants[1]._id)
  })

  test('another Group cannot read or write it', async () => {
    const { t, potId, a } = await withPot()
    await expect(
      t.withIdentity(bob).query(api.pots.get, { groupSlug: 'jansen', potId }),
    ).rejects.toThrow()
    expect(
      await t
        .withIdentity(bob)
        .query(api.pots.get, { groupSlug: 'de-vries', potId }),
    ).toBeNull()
    await expect(
      t.withIdentity(bob).mutation(api.pots.addExpense, {
        ...expense(potId, a, 1000, {
          mode: 'equal',
          parts: [{ participantId: a }],
        }),
        groupSlug: 'de-vries',
      }),
    ).rejects.toThrow(/not found/)
  })

  test('only Members of the Group can join', async () => {
    const { t, bobId } = await seed()
    await expect(
      t.withIdentity(alice).mutation(api.pots.create, {
        groupSlug: 'jansen',
        name: 'Trip',
        memberIds: [bobId],
        guests: [],
      }),
    ).rejects.toThrow(/Members/)
  })

  test('the server works out the split and the balances follow', async () => {
    const { t, potId, a, c, n } = await withPot()
    const as = t.withIdentity(alice)
    // €10.00 equally over three, Carol paid: Carol takes the rounding cent.
    await as.mutation(
      api.pots.addExpense,
      expense(potId, c, 1000, {
        mode: 'equal',
        // A client's owedCents for an equal split is ignored.
        parts: [
          { participantId: a, owedCents: 0 },
          { participantId: c },
          { participantId: n },
        ],
      }),
    )
    // €1.00 by shares 2:1, Alice paid.
    await as.mutation(
      api.pots.addExpense,
      expense(potId, a, 100, {
        mode: 'shares',
        parts: [
          { participantId: c, shares: 2 },
          { participantId: a, shares: 1 },
        ],
      }),
    )
    // €3.00 exactly, Noor paid.
    await as.mutation(
      api.pots.addExpense,
      expense(potId, n, 300, {
        mode: 'exact',
        parts: [
          { participantId: a, owedCents: 100 },
          { participantId: n, owedCents: 200 },
        ],
      }),
    )

    const pot = await t
      .withIdentity(carol)
      .query(api.pots.get, { groupSlug: 'jansen', potId })
    // Newest first: on one date, the last one added leads.
    const parts = pot?.expenses.map((e) =>
      e.split.parts.map((p) => p.owedCents),
    )
    expect(parts).toEqual([
      [100, 200],
      [66, 34],
      [333, 334, 333],
    ])
    const balance = Object.fromEntries(
      pot?.participants.map((p) => [p.name, p.balanceCents]) ?? [],
    )
    expect(balance).toEqual({
      Alice: -333 + 100 - 34 - 100,
      Carol: 1000 - 334 - 66,
      Noor: -333 + 300 - 200,
    })
    expect(Object.values(balance).reduce((x, y) => x + y, 0)).toBe(0)

    const list = await t
      .withIdentity(carol)
      .query(api.pots.list, { groupSlug: 'jansen' })
    expect(list[0]).toMatchObject({
      expenseCount: 3,
      totalCents: 1400,
      myBalanceCents: 600,
    })
  })

  test('exact amounts that do not add up are refused', async () => {
    const { t, potId, a, c } = await withPot()
    await expect(
      t.withIdentity(alice).mutation(
        api.pots.addExpense,
        expense(potId, a, 12_640, {
          mode: 'exact',
          parts: [
            { participantId: a, owedCents: 6000 },
            { participantId: c, owedCents: 6200 },
          ],
        }),
      ),
    ).rejects.toThrow(/add up/)
  })

  test('a participant from another pot is refused', async () => {
    const { t, potId, a } = await withPot()
    const other = await t.withIdentity(alice).mutation(api.pots.create, {
      groupSlug: 'jansen',
      name: 'Household',
      memberIds: [],
      guests: [],
    })
    await expect(
      t.withIdentity(alice).mutation(
        api.pots.addExpense,
        expense(other, a, 1000, {
          mode: 'equal',
          parts: [{ participantId: a }],
        }),
      ),
    ).rejects.toThrow(/in the pot/)
    expect(potId).not.toBe(other)
  })

  test('editing and deleting recalculate and leave history', async () => {
    const { t, potId, a, c } = await withPot()
    const as = t.withIdentity(alice)
    const id = await as.mutation(
      api.pots.addExpense,
      expense(potId, a, 1000, {
        mode: 'equal',
        parts: [{ participantId: a }, { participantId: c }],
      }),
    )
    const { potId: _, ...rest } = expense(potId, c, 2000, {
      mode: 'equal',
      parts: [{ participantId: a }, { participantId: c }],
    })
    await t
      .withIdentity(carol)
      .mutation(api.pots.updateExpense, { ...rest, expenseId: id })
    let pot = await as.query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.participants[0].balanceCents).toBe(-1000)

    await as.mutation(api.pots.removeExpense, {
      groupSlug: 'jansen',
      expenseId: id,
    })
    pot = await as.query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.expenses).toEqual([])
    expect(pot?.participants.every((p) => p.balanceCents === 0)).toBe(true)

    const lines = await as.query(api.pots.history, {
      groupSlug: 'jansen',
      potId,
    })
    expect(lines?.map((l) => [l.by, l.kind])).toEqual([
      ['Alice', 'expenseDeleted'],
      ['Carol', 'expenseChanged'],
      ['Alice', 'expenseAdded'],
      ['Alice', 'potCreated'],
    ])
  })

  test('a guest and a Member can be added later, once', async () => {
    const { t, potId, carolId } = await withPot()
    const as = t.withIdentity(alice)
    await as.mutation(api.pots.addParticipant, {
      groupSlug: 'jansen',
      potId,
      guest: 'Sam',
    })
    await expect(
      as.mutation(api.pots.addParticipant, {
        groupSlug: 'jansen',
        potId,
        userId: carolId,
      }),
    ).rejects.toThrow(/Already/)
    const pot = await as.query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.participants.map((p) => p.name)).toEqual([
      'Alice',
      'Carol',
      'Noor',
      'Sam',
    ])
  })

  test('a Member who leaves keeps their name, and the balance still adds up', async () => {
    const { t, potId, a, c, carolId, jansen } = await withPot()
    await t.withIdentity(alice).mutation(
      api.pots.addExpense,
      expense(potId, c, 1000, {
        mode: 'equal',
        parts: [{ participantId: a }, { participantId: c }],
      }),
    )
    await t.withIdentity(carol).mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: c,
      link: 'https://tikkie.me/pay/Carol/1',
      everywhere: false,
    })
    await t.run((ctx) => detachFromGroup(ctx, carolId, jansen))
    const pot = await t
      .withIdentity(alice)
      .query(api.pots.get, { groupSlug: 'jansen', potId })
    const carolRow = pot?.participants.find((p) => p._id === c)
    expect(carolRow).toMatchObject({
      name: 'Carol',
      userId: null,
      balanceCents: 500,
      // The link she set could name her or her bank: it goes with her.
      paymentLink: null,
    })
  })

  test('deleting a pot removes its rows', async () => {
    const { t, potId, a } = await withPot()
    const as = t.withIdentity(alice)
    await as.mutation(
      api.pots.addExpense,
      expense(potId, a, 1000, {
        mode: 'equal',
        parts: [{ participantId: a }],
      }),
    )
    await as.mutation(api.pots.remove, { groupSlug: 'jansen', potId })
    const left = await t.run(async (ctx) => ({
      pots: (await ctx.db.query('expensePots').collect()).length,
      participants: (await ctx.db.query('potParticipants').collect()).length,
      expenses: (await ctx.db.query('potExpenses').collect()).length,
      history: (await ctx.db.query('potHistory').collect()).length,
    }))
    expect(left).toEqual({ pots: 0, participants: 0, expenses: 0, history: 0 })
  })

  test('"Where it went" counts expenses, never settlements', async () => {
    const { t, potId, a, c } = await withPot()
    const as = t.withIdentity(alice)
    const everyone = {
      mode: 'equal' as const,
      parts: [{ participantId: a }, { participantId: c }],
    }
    await as.mutation(api.pots.addExpense, {
      ...expense(potId, a, 6000, everyone),
      date: '2026-11-14',
      category: 'groceries',
    })
    await as.mutation(api.pots.addExpense, {
      ...expense(potId, a, 2500, everyone),
      date: '2026-12-02',
      category: 'food',
    })
    const get = () => as.query(api.pots.get, { groupSlug: 'jansen', potId })
    const expected = {
      categories: [
        { key: 'groceries', cents: 6000 },
        { key: 'food', cents: 2500 },
      ],
      months: [
        { key: '2026-12', cents: 2500 },
        { key: '2026-11', cents: 6000 },
      ],
    }
    expect((await get())?.spend).toEqual(expected)
    await t.withIdentity(carol).mutation(api.pots.settle, {
      groupSlug: 'jansen',
      potId,
      from: c,
      to: a,
      amountCents: 4250,
    })
    const settled = await get()
    expect(settled?.settlements).toHaveLength(1)
    expect(settled?.spend).toEqual(expected)
  })

  test('"Where it went" has no months when every expense is in one month', async () => {
    const { t, potId, a } = await withPot()
    const as = t.withIdentity(alice)
    const mine = { mode: 'equal' as const, parts: [{ participantId: a }] }
    await as.mutation(api.pots.addExpense, expense(potId, a, 1000, mine))
    await as.mutation(api.pots.addExpense, {
      ...expense(potId, a, 500, mine),
      date: '2026-11-30',
      category: 'transport',
    })
    const pot = await as.query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.spend).toEqual({
      categories: [
        { key: 'groceries', cents: 1000 },
        { key: 'transport', cents: 500 },
      ],
      months: [],
    })
  })
})
