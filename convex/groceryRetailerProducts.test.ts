import { groceryKey } from '@gather/core/groceries'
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
 * The store product a Group chose for a grocery name (APP-1185): kept per
 * Group under the name's `groceryKey`, for every list, by any Member.
 */

const SLUG = 'jansen'
const AH = 'albert-heijn' as const
const MILK = {
  itemTitle: 'Halfvolle melk',
  productId: 1525,
  title: 'AH Halfvolle melk',
  unitSize: '1 l',
}

/** Alice and Bob share a household; Carol has one of her own. */
async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const [aliceId, bobId, carolId] = await Promise.all(
      [alice, bob, carol].map((person) =>
        ctx.db.insert('users', {
          clerkId: person.subject,
          name: person.name,
          email: person.email,
        }),
      ),
    )
    const groupId = await seedGroup(ctx, { name: SLUG, slug: SLUG })
    await seedMember(ctx, groupId, aliceId, 'admin')
    await seedMember(ctx, groupId, bobId)
    const otherId = await seedGroup(ctx, { name: 'other', slug: 'other' })
    await seedMember(ctx, otherId, carolId, 'admin')
    return { aliceId, bobId, groupId, otherId }
  })
  const person = (who: typeof alice, groupSlug = SLUG) => {
    const as = t.withIdentity(who)
    return {
      get: (...titles: string[]) =>
        as.query(api.groceryRetailerProducts.get, {
          groupSlug,
          retailer: AH,
          titles,
        }),
      set: (product: Partial<typeof MILK> = {}) =>
        as.mutation(api.groceryRetailerProducts.set, {
          groupSlug,
          retailer: AH,
          ...MILK,
          ...product,
        }),
      remove: (itemTitle: string) =>
        as.mutation(api.groceryRetailerProducts.remove, {
          groupSlug,
          retailer: AH,
          itemTitle,
        }),
    }
  }
  return { t, person, ...ids }
}

describe('a chosen product', () => {
  test('is the whole Group’s, under every spelling of the name', async () => {
    const { person } = await seed()
    await person(alice).set()
    await expect(person(bob).get('halfvolle  MELK', 'brood')).resolves.toEqual([
      {
        name: groceryKey('Halfvolle melk'),
        productId: 1525,
        title: 'AH Halfvolle melk',
        unitSize: '1 l',
        chosenBy: 'Alice',
      },
    ])
    // Two items with one name get one answer.
    await expect(
      person(bob).get('Halfvolle melk', 'halfvolle melk'),
    ).resolves.toHaveLength(1)
    await expect(person(bob).get('brood')).resolves.toEqual([])
  })

  test('a later choice replaces it, by whoever made that one', async () => {
    const { t, person, bobId } = await seed()
    await person(alice).set()
    await person(bob).set({ productId: 9, title: 'Campina melk', unitSize: '' })
    const rows = await t.run((ctx) =>
      ctx.db.query('groceryRetailerProducts').collect(),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      productId: 9,
      title: 'Campina melk',
      unitSize: '',
      updatedBy: bobId,
    })
  })

  test('goes back to text, also when nothing was chosen', async () => {
    const { person } = await seed()
    await person(alice).set()
    await person(bob).remove('halfvolle melk')
    await person(bob).remove('halfvolle melk')
    await expect(person(alice).get(MILK.itemTitle)).resolves.toEqual([])
  })

  test('says nobody when the account that chose it is gone', async () => {
    const { t, person, aliceId } = await seed()
    await person(alice).set()
    await t.run((ctx) => ctx.db.delete(aliceId))
    await expect(person(bob).get(MILK.itemTitle)).resolves.toMatchObject([
      { chosenBy: null },
    ])
  })

  test.each([
    ['no name', { itemTitle: ' ' }],
    ['no title', { title: ' ' }],
    ['a fraction', { productId: 1.5 }],
    ['zero', { productId: 0 }],
    ['an endless title', { title: 'x'.repeat(301) }],
  ])('refuses %s', async (_, product) => {
    const { person } = await seed()
    await expect(person(alice).set(product)).rejects.toThrow(
      'That is not a product',
    )
  })
})

describe('another Group', () => {
  test('sees and changes only its own', async () => {
    const { person } = await seed()
    await person(alice).set()
    const hers = person(carol, 'other')
    await expect(hers.get(MILK.itemTitle)).resolves.toEqual([])
    await hers.set({ productId: 2 })
    await hers.remove(MILK.itemTitle)
    await expect(person(alice).get(MILK.itemTitle)).resolves.toMatchObject([
      { productId: 1525 },
    ])
  })

  test('a person outside the Group, or signed out, is refused', async () => {
    const { t, person } = await seed()
    const outside = person(carol)
    await expect(outside.get(MILK.itemTitle)).rejects.toThrow()
    await expect(outside.set()).rejects.toThrow()
    await expect(outside.remove(MILK.itemTitle)).rejects.toThrow()
    await expect(
      t.query(api.groceryRetailerProducts.get, {
        groupSlug: SLUG,
        retailer: AH,
        titles: [],
      }),
    ).rejects.toThrow()
  })
})
