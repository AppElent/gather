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
import { DAILY_AI_CALLS } from './lib/aiUsage'
import { PHOTO_ADDRESS_KEYS_KEPT } from './lib/photoAddresses'

/**
 * A receipt photo on a pot's expense (APP-326): stored under the stored-files
 * contract, let go with the expense, the pot, the Group or the account, and
 * read by one AI call against the daily cap, as suggestions only.
 */

type Harness = ReturnType<typeof testConvex>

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
  const potId = await t.withIdentity(alice).mutation(api.pots.create, {
    groupSlug: 'jansen',
    name: 'Weekend Texel',
    memberIds: [ids.carolId],
    guests: [],
  })
  const pot = await t
    .withIdentity(alice)
    .query(api.pots.get, { groupSlug: 'jansen', potId })
  if (!pot) throw new Error('no pot')
  return { t, ...ids, potId, a: pot.participants[0]._id }
}

async function storeReceipt(t: Harness, type = 'image/jpeg') {
  return await t.run(
    async (ctx) => await ctx.storage.store(new Blob(['receipt'], { type })),
  )
}

async function exists(t: Harness, id: Id<'_storage'>) {
  return await t.run(async (ctx) => (await ctx.db.system.get(id)) !== null)
}

function expenseArgs(potId: Id<'expensePots'>, a: Id<'potParticipants'>) {
  return {
    groupSlug: 'jansen',
    potId,
    description: 'Albert Heijn',
    amountCents: 12640,
    date: '2026-11-14',
    paidBy: a,
    category: 'groceries' as const,
    split: { mode: 'equal' as const, parts: [{ participantId: a }] },
  }
}

async function addWithReceipt() {
  const seeded = await seed()
  const receiptId = await storeReceipt(seeded.t)
  const expenseId = await seeded.t
    .withIdentity(alice)
    .mutation(api.pots.addExpense, {
      ...expenseArgs(seeded.potId, seeded.a),
      receiptId,
    })
  return { ...seeded, receiptId, expenseId }
}

async function receiptOf(t: Harness, potId: Id<'expensePots'>) {
  const pot = await t
    .withIdentity(carol)
    .query(api.pots.get, { groupSlug: 'jansen', potId })
  return pot?.expenses[0]?.receipt
}

async function heldBy(t: Harness, expenseId: Id<'potExpenses'>) {
  return await t.run(
    async (ctx) => (await ctx.db.get(expenseId))?.receipt?.storageId ?? null,
  )
}

describe('a receipt on an expense', () => {
  test('is kept with the expense and shown to the Group', async () => {
    const { t, potId, receiptId, expenseId } = await addWithReceipt()
    expect(await heldBy(t, expenseId)).toBe(receiptId)
    const receipt = await receiptOf(t, potId)
    // The private route, never a `getUrl` address, and never the file id: a
    // file id would let a Member re-attach it elsewhere or read it by id.
    expect(receipt?.url.endsWith(`/pots/receipt?id=${expenseId}`)).toBe(true)
    expect(JSON.stringify(receipt)).not.toContain(receiptId)
  })

  test('an expense without one has none', async () => {
    const { t, potId, a } = await seed()
    await t
      .withIdentity(alice)
      .mutation(api.pots.addExpense, expenseArgs(potId, a))
    expect(await receiptOf(t, potId)).toBeNull()
  })

  test('replacing it lets the old photo go', async () => {
    const { t, potId, a, receiptId, expenseId } = await addWithReceipt()
    const next = await storeReceipt(t)
    const { potId: _, ...fields } = expenseArgs(potId, a)
    await t
      .withIdentity(alice)
      .mutation(api.pots.updateExpense, { ...fields, expenseId, receiptId: next })
    expect(await heldBy(t, expenseId)).toBe(next)
    expect(await exists(t, receiptId)).toBe(false)
  })

  test('a save that leaves it out keeps it; null takes it off', async () => {
    const { t, potId, a, receiptId, expenseId } = await addWithReceipt()
    const { potId: _, ...fields } = expenseArgs(potId, a)
    await t
      .withIdentity(alice)
      .mutation(api.pots.updateExpense, { ...fields, expenseId })
    expect(await heldBy(t, expenseId)).toBe(receiptId)

    await t
      .withIdentity(alice)
      .mutation(api.pots.updateExpense, { ...fields, expenseId, receiptId: null })
    expect(await receiptOf(t, potId)).toBeNull()
    expect(await exists(t, receiptId)).toBe(false)
  })

  test('something that is not a photo is refused', async () => {
    const { t, potId, a } = await seed()
    const pdf = await storeReceipt(t, 'application/pdf')
    await expect(
      t.withIdentity(alice).mutation(api.pots.addExpense, {
        ...expenseArgs(potId, a),
        receiptId: pdf,
      }),
    ).rejects.toThrow('A receipt has to be a photo')
  })

  test('a file a row already holds is refused', async () => {
    const { t, potId, a, receiptId, expenseId, jansen, aliceId } =
      await addWithReceipt()
    // Another expense's receipt cannot be borrowed.
    await expect(
      t.withIdentity(alice).mutation(api.pots.addExpense, {
        ...expenseArgs(potId, a),
        receiptId,
      }),
    ).rejects.toThrow('The receipt photo did not upload')
    // Nor another table's photo, even in the caller's own Group.
    const cardPhoto = await storeReceipt(t)
    await t.run(async (ctx) => {
      await ctx.db.insert('loyaltyCards', {
        groupId: jansen,
        createdByUserId: aliceId,
        storeName: 'Hema',
        cardNumber: '1',
        barcodeFormat: 'CODE_128',
        frontPhotoId: cardPhoto,
      } as never)
    })
    const { potId: _, ...fields } = expenseArgs(potId, a)
    await expect(
      t.withIdentity(alice).mutation(api.pots.updateExpense, {
        ...fields,
        expenseId,
        receiptId: cardPhoto,
      }),
    ).rejects.toThrow('The receipt photo did not upload')
    expect(await heldBy(t, expenseId)).toBe(receiptId)
    expect(await exists(t, cardPhoto)).toBe(true)
  })
})

describe('the photo goes', () => {
  test('with the expense', async () => {
    const { t, receiptId, expenseId } = await addWithReceipt()
    await t
      .withIdentity(alice)
      .mutation(api.pots.removeExpense, { groupSlug: 'jansen', expenseId })
    expect(await exists(t, receiptId)).toBe(false)
  })

  test('with the pot', async () => {
    const { t, potId, receiptId } = await addWithReceipt()
    await t
      .withIdentity(alice)
      .mutation(api.pots.remove, { groupSlug: 'jansen', potId })
    expect(await exists(t, receiptId)).toBe(false)
  })

  describe('with the Group or the account', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    test('when the Group is deleted', async () => {
      const { t, jansen, receiptId } = await addWithReceipt()
      await t
        .withIdentity(carol)
        .mutation(api.groups.leaveGroup, { groupId: jansen })
      await t
        .withIdentity(alice)
        .mutation(api.groups.deleteGroup, { groupId: jansen })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect(await exists(t, receiptId)).toBe(false)
      expect(
        await t.run(async (ctx) => ctx.db.query('potExpenses').collect()),
      ).toEqual([])
    })

    test('when the last Member deletes their account', async () => {
      const { t, jansen, receiptId } = await addWithReceipt()
      await t
        .withIdentity(carol)
        .mutation(api.groups.leaveGroup, { groupId: jansen })
      await t.withIdentity(alice).mutation(api.accounts.deleteAccount, {})
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect(await exists(t, receiptId)).toBe(false)
    })
  })
})

function aiReply(input: unknown) {
  return {
    ok: true,
    json: async () => ({
      content: [{ type: 'tool_use', name: 'read_receipt', input }],
    }),
  }
}

describe('reading a receipt', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  test('answers suggestions from one AI call against the cap, and saves nothing', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    const fetchMock = vi.fn().mockResolvedValue(
      aiReply({
        total: 126.4,
        date: '2026-11-14',
        shop: 'Albert Heijn Den Burg',
        category: 'groceries',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { t, potId, a } = await seed()
    // A new expense reads its receipt before it is saved.
    const receiptId = await storeReceipt(t)

    const result = await t
      .withIdentity(alice)
      .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: receiptId })
    expect(result).toEqual({
      status: 'read',
      used: 1,
      limit: DAILY_AI_CALLS,
      amountCents: 12640,
      date: '2026-11-14',
      shop: 'Albert Heijn Den Burg',
      category: 'groceries',
    })
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.messages[0].content[0].source).toMatchObject({
      type: 'base64',
      media_type: 'image/jpeg',
      data: btoa('receipt'),
    })
    expect(
      await t.run(async (ctx) => ctx.db.query('potExpenses').collect()),
    ).toEqual([])
    const expenseId = await t
      .withIdentity(alice)
      .mutation(api.pots.addExpense, { ...expenseArgs(potId, a), receiptId })
    // The saved receipt reads again for another Member of the Group, by its
    // expense; by its file id it is a held file now, and refused.
    expect(
      (
        await t
          .withIdentity(carol)
          .action(api.pots.readReceipt, { groupSlug: 'jansen', expenseId })
      ).status,
    ).toBe('read')
    await expect(
      t
        .withIdentity(carol)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: receiptId }),
    ).rejects.toThrow('Receipt not found')
  })

  test('over the daily cap, the AI is not asked', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { t, aliceId } = await seed()
    await t.run(async (ctx) => {
      await ctx.db.insert('aiUsage', {
        userId: aliceId,
        day: new Date().toISOString().slice(0, 10),
        count: DAILY_AI_CALLS,
      })
    })
    const receiptId = await storeReceipt(t)
    expect(
      await t
        .withIdentity(alice)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: receiptId }),
    ).toEqual({ status: 'limit', limit: DAILY_AI_CALLS })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('an answer with nothing usable is unreadable, and still counted', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    // A category alone is not a reading: one is always answered.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(aiReply({ total: -1, category: 'food' })),
    )
    const { t } = await seed()
    const receiptId = await storeReceipt(t)
    expect(
      await t
        .withIdentity(alice)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: receiptId }),
    ).toEqual({ status: 'unreadable' })
    expect(
      (await t.withIdentity(alice).query(api.aiUsage.today, {})).used,
    ).toBe(1)
  })

  test('without a key nothing is asked or counted', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { t } = await seed()
    const receiptId = await storeReceipt(t)
    expect(
      await t
        .withIdentity(alice)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: receiptId }),
    ).toEqual({ status: 'unreadable' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      (await t.withIdentity(alice).query(api.aiUsage.today, {})).used,
    ).toBe(0)
  })

  test('another Group’s receipt, or a file that is no receipt, is refused', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { t, receiptId, expenseId, jansen, aliceId } = await addWithReceipt()
    // Bob is not in the Jansen household, and his own Group holds no receipt.
    await expect(
      t
        .withIdentity(bob)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', expenseId }),
    ).rejects.toThrow()
    await expect(
      t
        .withIdentity(bob)
        .action(api.pots.readReceipt, { groupSlug: 'de-vries', expenseId }),
    ).rejects.toThrow('Receipt not found')
    await expect(
      t
        .withIdentity(bob)
        .action(api.pots.readReceipt, { groupSlug: 'de-vries', storageId: receiptId }),
    ).rejects.toThrow('Receipt not found')
    // A loyalty card's photo is not a receipt, even in the caller's own Group.
    const cardPhoto = await storeReceipt(t)
    await t.run(async (ctx) => {
      await ctx.db.insert('loyaltyCards', {
        groupId: jansen,
        createdByUserId: aliceId,
        storeName: 'Hema',
        cardNumber: '1',
        barcodeFormat: 'CODE_128',
        frontPhotoId: cardPhoto,
      } as never)
    })
    await expect(
      t
        .withIdentity(alice)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: cardPhoto }),
    ).rejects.toThrow('Receipt not found')
    const pdf = await storeReceipt(t, 'application/pdf')
    await expect(
      t
        .withIdentity(alice)
        .action(api.pots.readReceipt, { groupSlug: 'jansen', storageId: pdf }),
    ).rejects.toThrow('Receipt not found')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('a receipt is private to its Group', () => {
  const photo = (id: string) => `/pots/receipt?id=${id}`

  test('a Member gets the file', async () => {
    const { t, expenseId } = await addWithReceipt()
    const answer = await t.withIdentity(carol).fetch(photo(expenseId))
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe('receipt')
    expect(answer.headers.get('Cache-Control')).toContain('private')
  })

  test('signed out, outside the Group, or without a receipt: nothing', async () => {
    const { t, expenseId, potId, a } = await addWithReceipt()
    expect((await t.fetch(photo(expenseId))).status).toBe(404)
    expect((await t.withIdentity(bob).fetch(photo(expenseId))).status).toBe(404)
    expect((await t.withIdentity(alice).fetch(photo('nope'))).status).toBe(404)
    expect((await t.withIdentity(alice).fetch('/pots/receipt')).status).toBe(404)
    const bare = await t
      .withIdentity(alice)
      .mutation(api.pots.addExpense, expenseArgs(potId, a))
    expect((await t.withIdentity(alice).fetch(photo(bare))).status).toBe(404)
  })
})

describe('the web gets a signed receipt address (APP-1828)', () => {
  const rotate = (t: Harness) => t.action(internal.photoAddressKeys.rotate, {})

  async function signedOf(t: Harness, potId: Id<'expensePots'>) {
    return (await receiptOf(t, potId))?.signedUrl ?? null
  }

  /** The same address with one query parameter changed. */
  function withParam(address: string, name: string, value: string) {
    const url = new URL(address, 'https://site.test')
    url.searchParams.set(name, value)
    return `${url.pathname}${url.search}`
  }

  test('a Member gets one that serves the photo with no token', async () => {
    const { t, potId, receiptId, expenseId } = await addWithReceipt()
    await rotate(t)
    const address = await signedOf(t, potId)
    expect(address).toMatch(
      new RegExp(`^/pots/receipt\\?id=${expenseId}&k=[^&]+&s=[^&]+$`),
    )
    // The address names the expense, never the file.
    expect(address).not.toContain(receiptId)
    const answer = await t.fetch(address!)
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe('receipt')
    expect(answer.headers.get('Cache-Control')).toMatch(/^private,/)
  })

  test('before the first key there is none, and the phone address still works', async () => {
    const { t, potId, expenseId } = await addWithReceipt()
    expect(await signedOf(t, potId)).toBeNull()
    expect(
      (await t.withIdentity(carol).fetch(`/pots/receipt?id=${expenseId}`))
        .status,
    ).toBe(200)
  })

  test('signed out or outside the Group, nobody gets an address', async () => {
    const { t, potId } = await addWithReceipt()
    await rotate(t)
    await expect(
      t.query(api.pots.get, { groupSlug: 'jansen', potId }),
    ).rejects.toThrow()
    const bobs = await t
      .withIdentity(bob)
      .query(api.pots.get, { groupSlug: 'de-vries', potId })
      .catch(() => null)
    expect(bobs).toBeNull()
    await expect(
      t.withIdentity(bob).query(api.pots.get, { groupSlug: 'jansen', potId }),
    ).rejects.toThrow()
  })

  test('a changed or unsigned address is 404', async () => {
    const { t, potId, expenseId, a } = await addWithReceipt()
    await rotate(t)
    const address = (await signedOf(t, potId))!
    const signature = new URL(address, 'https://site.test').searchParams.get(
      's',
    )!
    const flipped = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
    expect((await t.fetch(withParam(address, 's', flipped))).status).toBe(404)
    expect((await t.fetch(withParam(address, 's', '!!'))).status).toBe(404)
    expect((await t.fetch(withParam(address, 'k', 'nope'))).status).toBe(404)
    expect((await t.fetch(`/pots/receipt?id=${expenseId}&k=x`)).status).toBe(
      404,
    )
    // A signature never falls back to the token: a Member's bad address is 404.
    expect(
      (await t.withIdentity(carol).fetch(withParam(address, 's', flipped)))
        .status,
    ).toBe(404)

    // Another expense's receipt under the same signature.
    const otherId = await t.withIdentity(alice).mutation(api.pots.addExpense, {
      ...expenseArgs(potId, a),
      receiptId: await storeReceipt(t),
    })
    expect((await t.fetch(withParam(address, 'id', otherId))).status).toBe(404)
  })

  test('a recipe photo signature does not open a receipt', async () => {
    const { t, potId, receiptId } = await addWithReceipt()
    await rotate(t)
    const recipe = (await t.query(internal.photoAddressKeys.addressOf, {
      storageId: receiptId,
    }))!
    const signed = new URL(recipe, 'https://site.test').searchParams
    const receipt = new URL((await signedOf(t, potId))!, 'https://site.test')
    receipt.searchParams.set('s', signed.get('s')!)
    expect((await t.fetch(`${receipt.pathname}${receipt.search}`)).status).toBe(
      404,
    )
  })

  test('replacing the receipt or deleting the expense ends the old address', async () => {
    const { t, potId, a, expenseId } = await addWithReceipt()
    await rotate(t)
    const before = (await signedOf(t, potId))!
    const { potId: _, ...fields } = expenseArgs(potId, a)
    await t.withIdentity(alice).mutation(api.pots.updateExpense, {
      ...fields,
      expenseId,
      receiptId: await storeReceipt(t),
    })
    expect((await t.fetch(before)).status).toBe(404)
    const after = (await signedOf(t, potId))!
    expect((await t.fetch(after)).status).toBe(200)

    await t
      .withIdentity(alice)
      .mutation(api.pots.removeExpense, { groupSlug: 'jansen', expenseId })
    expect((await t.fetch(after)).status).toBe(404)
  })

  test('an address stops working once its key is rotated out', async () => {
    const { t, potId } = await addWithReceipt()
    await rotate(t)
    const address = (await signedOf(t, potId))!
    for (let i = 0; i < PHOTO_ADDRESS_KEYS_KEPT - 1; i++) await rotate(t)
    expect((await t.fetch(address)).status).toBe(200)
    await rotate(t)
    expect((await t.fetch(address)).status).toBe(404)
  })
})
