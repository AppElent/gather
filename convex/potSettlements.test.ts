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

/**
 * Settling up a pot through its real functions (APP-325): the fewest
 * transfers, "Mark paid" and its undo, payment links, and closing.
 */

async function withPot() {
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
    return { aliceId, carolId, jansen }
  })
  const asAlice = t.withIdentity(alice)
  const potId = await asAlice.mutation(api.pots.create, {
    groupSlug: 'jansen',
    name: 'Weekend Texel',
    memberIds: [ids.carolId],
    guests: ['Noor'],
  })
  const start = await asAlice.query(api.pots.get, { groupSlug: 'jansen', potId })
  if (!start) throw new Error('no pot')
  const [a, c, n] = start.participants.map((p) => p._id)
  // Alice pays €90 for the three of them: Carol and Noor owe her €30 each.
  await asAlice.mutation(api.pots.addExpense, {
    groupSlug: 'jansen',
    potId,
    description: 'Cottage',
    amountCents: 9000,
    date: '2026-11-13',
    paidBy: a,
    category: 'stay',
    split: {
      mode: 'equal',
      parts: [{ participantId: a }, { participantId: c }, { participantId: n }],
    },
  })
  const get = (who = alice) =>
    t.withIdentity(who).query(api.pots.get, { groupSlug: 'jansen', potId })
  return { t, ...ids, potId, a, c, n, get }
}

describe('settling up a pot', () => {
  test('lists the fewest transfers to zero', async () => {
    const { get, a, c, n } = await withPot()
    const pot = await get()
    expect(pot?.transfers).toEqual([
      { from: c, to: a, amountCents: 3000 },
      { from: n, to: a, amountCents: 3000 },
    ])
    expect(pot?.settlements).toEqual([])
  })

  test('Mark paid records a settlement, moves the balances, and can be undone', async () => {
    const { t, get, potId, a, c } = await withPot()
    const id = await t.withIdentity(carol).mutation(api.pots.settle, {
      groupSlug: 'jansen',
      potId,
      from: c,
      to: a,
      amountCents: 3000,
    })
    let pot = await get()
    expect(pot?.participants.map((p) => p.balanceCents)).toEqual([3000, 0, -3000])
    expect(pot?.transfers).toHaveLength(1)
    expect(pot?.settlements).toMatchObject([
      { _id: id, from: c, to: a, amountCents: 3000, by: 'Carol', byMe: false },
    ])
    expect(
      (await t.withIdentity(alice).query(api.pots.list, { groupSlug: 'jansen' }))[0]
        .myBalanceCents,
    ).toBe(3000)

    await t
      .withIdentity(alice)
      .mutation(api.pots.undoSettlement, { groupSlug: 'jansen', settlementId: id })
    pot = await get()
    expect(pot?.settlements).toEqual([])
    expect(pot?.participants.map((p) => p.balanceCents)).toEqual([6000, -3000, -3000])

    const lines = await t
      .withIdentity(alice)
      .query(api.pots.history, { groupSlug: 'jansen', potId })
    expect(lines?.slice(0, 2).map((l) => [l.kind, l.summary, l.by])).toEqual([
      ['settlementUndone', 'Carol → Alice', 'Alice'],
      ['settled', 'Carol → Alice', 'Carol'],
    ])
  })

  test('a transfer cannot be marked paid twice or past zero', async () => {
    const { t, potId, a, c } = await withPot()
    const settle = (amountCents: number) =>
      t.withIdentity(alice).mutation(api.pots.settle, {
        groupSlug: 'jansen',
        potId,
        from: c,
        to: a,
        amountCents,
      })
    await expect(settle(3001)).rejects.toThrow(/already been settled/)
    await settle(3000)
    await expect(settle(3000)).rejects.toThrow(/already been settled/)
    await expect(
      t.withIdentity(alice).mutation(api.pots.settle, {
        groupSlug: 'jansen',
        potId,
        from: a,
        to: a,
        amountCents: 100,
      }),
    ).rejects.toThrow(/two people/)
  })

  test('another Group cannot settle or undo', async () => {
    const { t, potId, a, c } = await withPot()
    await expect(
      t.withIdentity(bob).mutation(api.pots.settle, {
        groupSlug: 'de-vries',
        potId,
        from: c,
        to: a,
        amountCents: 3000,
      }),
    ).rejects.toThrow(/not found/)
  })

  test('a pot link and a Member default both show, https only', async () => {
    const { t, get, a, c, n } = await withPot()
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: n,
      link: 'https://tikkie.me/pay/Noor/7Hk2',
      everywhere: false,
    })
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: a,
      link: 'https://tikkie.me/pay/Alice/1',
      everywhere: true,
    })
    let pot = await get(carol)
    expect(
      pot?.participants.map((p) => [p.paymentLink, p.linkEverywhere]),
    ).toEqual([
      ['https://tikkie.me/pay/Alice/1', true],
      [null, false],
      ['https://tikkie.me/pay/Noor/7Hk2', false],
    ])

    // Alice's default reaches her other pots too.
    const other = await asAlice.mutation(api.pots.create, {
      groupSlug: 'jansen',
      name: 'Household',
      memberIds: [],
      guests: [],
    })
    expect(
      (
        await asAlice.query(api.pots.get, { groupSlug: 'jansen', potId: other })
      )?.participants[0].paymentLink,
    ).toBe('https://tikkie.me/pay/Alice/1')

    await expect(
      asAlice.mutation(api.pots.setPaymentLink, {
        groupSlug: 'jansen',
        participantId: n,
        link: 'http://tikkie.me/pay/x',
        everywhere: false,
      }),
    ).rejects.toThrow(/https/)
    // Money owed to Carol goes where Carol says: only she sets her link.
    for (const everywhere of [false, true]) {
      await expect(
        asAlice.mutation(api.pots.setPaymentLink, {
          groupSlug: 'jansen',
          participantId: c,
          link: 'https://tikkie.me/pay/Alice/1',
          everywhere,
        }),
      ).rejects.toThrow(/Only they/)
    }

    // Clearing the pot link of a guest.
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: n,
      link: '',
      everywhere: false,
    })
    pot = await get()
    expect(pot?.participants[2].paymentLink).toBeNull()

    // Alice switches her default off here: it stays in this pot only.
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: a,
      link: 'https://tikkie.me/pay/Alice/1',
      everywhere: false,
    })
    expect((await get())?.participants[0]).toMatchObject({
      paymentLink: 'https://tikkie.me/pay/Alice/1',
      linkEverywhere: false,
    })
    expect(
      (
        await asAlice.query(api.pots.get, { groupSlug: 'jansen', potId: other })
      )?.participants[0].paymentLink,
    ).toBeNull()
  })

  test('removing your default link removes it everywhere', async () => {
    const { t, get, a } = await withPot()
    const asAlice = t.withIdentity(alice)
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: a,
      link: 'https://tikkie.me/pay/Alice/1',
      everywhere: true,
    })
    await asAlice.mutation(api.pots.setPaymentLink, {
      groupSlug: 'jansen',
      participantId: a,
      link: '',
      everywhere: false,
    })
    expect((await get())?.participants[0].paymentLink).toBeNull()
  })

  test('a pot closes only at zero, is then read-only, and reopens', async () => {
    const { t, get, potId, a, c, n } = await withPot()
    const asAlice = t.withIdentity(alice)
    await expect(
      asAlice.mutation(api.pots.close, { groupSlug: 'jansen', potId }),
    ).rejects.toThrow(/Settle up first/)

    for (const from of [c, n]) {
      await asAlice.mutation(api.pots.settle, {
        groupSlug: 'jansen',
        potId,
        from,
        to: a,
        amountCents: 3000,
      })
    }
    expect((await get())?.transfers).toEqual([])
    await asAlice.mutation(api.pots.close, { groupSlug: 'jansen', potId })
    const closed = await get()
    expect(closed?.status).toBe('closed')
    expect(closed?.closedAt).toEqual(expect.any(Number))

    const settlementId = closed?.settlements[0]._id
    if (!settlementId) throw new Error('no settlement')
    await expect(
      asAlice.mutation(api.pots.undoSettlement, {
        groupSlug: 'jansen',
        settlementId,
      }),
    ).rejects.toThrow(/closed/)
    await expect(
      asAlice.mutation(api.pots.setPaymentLink, {
        groupSlug: 'jansen',
        participantId: n,
        link: 'https://tikkie.me/pay/x',
        everywhere: false,
      }),
    ).rejects.toThrow(/closed/)

    await asAlice.mutation(api.pots.reopen, { groupSlug: 'jansen', potId })
    expect((await get())?.status).toBe('open')
    expect((await get())?.closedAt).toBeNull()
  })

  test('deleting the pot removes its settlements', async () => {
    const { t, potId, a, c } = await withPot()
    await t.withIdentity(alice).mutation(api.pots.settle, {
      groupSlug: 'jansen',
      potId,
      from: c,
      to: a,
      amountCents: 3000,
    })
    await t.withIdentity(alice).mutation(api.pots.remove, {
      groupSlug: 'jansen',
      potId,
    })
    expect(
      await t.run((ctx) => ctx.db.query('potSettlements').collect()),
    ).toEqual([])
  })
})
