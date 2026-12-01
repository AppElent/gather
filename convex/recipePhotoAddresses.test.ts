/**
 * A recipe's photo is private to the Groups that can see the recipe
 * (APP-1039, stored-files contract): every read hands out a short-lived
 * signed address on `/recipes/photo`, never a `getUrl` one, and only to a
 * caller the read has checked.
 */
import { describe, expect, test } from 'vitest'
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
import { PHOTO_ADDRESS_KEYS_KEPT } from './lib/photoAddresses'

type Harness = ReturnType<typeof testConvex>

const BYTES = 'jpeg-bytes'

async function household() {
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
    await ctx.db.insert('users', {
      clerkId: carol.subject,
      name: carol.name,
      email: carol.email,
    })
    const home = await seedGroup(ctx, { name: 'Home', slug: 'home' })
    const club = await seedGroup(ctx, { name: 'Club', slug: 'club' })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, home, bobId)
    await seedMember(ctx, club, aliceId, 'admin')
    const imageId = await ctx.storage.store(
      new Blob([BYTES], { type: 'image/jpeg' }),
    )
    const recipeId = await ctx.db.insert('recipes', {
      groupId: home,
      title: 'Snert',
      ingredients: [],
      steps: [],
      tags: [],
      sharedGroupIds: [],
      createdByUserId: aliceId,
      imageId,
    })
    return { home, club, imageId, recipeId }
  })
  return { t, ...ids }
}

const rotate = (t: Harness) => t.action(internal.photoAddressKeys.rotate, {})

async function addressOf(t: Harness, recipeId: Id<'recipes'>) {
  const recipe = await t
    .withIdentity(alice)
    .query(api.recipes.get, { id: recipeId, groupSlug: 'home' })
  return recipe?.imageUrl ?? null
}

/** The same address with one query parameter changed. */
function withParam(address: string, name: string, value: string) {
  const url = new URL(address, 'https://site.test')
  url.searchParams.set(name, value)
  return `${url.pathname}${url.search}`
}

describe('a recipe photo is private to its Groups', () => {
  test('a Member gets a short-lived address that serves the photo', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    const address = await addressOf(t, recipeId)
    expect(address).toMatch(/^\/recipes\/photo\?id=[^&]+&k=[^&]+&s=[^&]+$/)
    expect(address).not.toContain('/api/storage')

    const answer = await t.fetch(address!)
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe(BYTES)
    expect(answer.headers.get('Cache-Control')).toMatch(/^private,/)
  })

  test('signed out or outside the Group, nobody gets an address', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    await expect(
      t.query(api.recipes.get, { id: recipeId, groupSlug: 'home' }),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(carol).query(api.recipes.get, {
        id: recipeId,
        groupSlug: 'home',
      }),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(carol).query(api.recipes.list, { groupSlug: 'home' }),
    ).rejects.toThrow()
    // Alice, from a Group the recipe is not shared into.
    expect(
      await t
        .withIdentity(alice)
        .query(api.recipes.get, { id: recipeId, groupSlug: 'club' }),
    ).toBeNull()
  })

  test('an address that was not signed is 404', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    const address = (await addressOf(t, recipeId))!
    const signature = new URL(address, 'https://site.test').searchParams.get('s')!

    expect((await t.fetch('/recipes/photo')).status).toBe(404)
    const { imageId } = await t.run(async (ctx) => ({
      imageId: (await ctx.db.get(recipeId))!.imageId!,
    }))
    expect((await t.fetch(`/recipes/photo?id=${imageId}`)).status).toBe(404)
    const flipped = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
    expect((await t.fetch(withParam(address, 's', flipped))).status).toBe(404)
    expect((await t.fetch(withParam(address, 's', '!!'))).status).toBe(404)
    expect((await t.fetch(withParam(address, 's', 'abcde'))).status).toBe(404)
    expect((await t.fetch(withParam(address, 'k', 'nope'))).status).toBe(404)

    // Another file under the same signature.
    const other = await t.run((ctx) => ctx.storage.store(new Blob(['other'])))
    expect((await t.fetch(withParam(address, 'id', other))).status).toBe(404)
  })

  test('an address stops working once its key is rotated out', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    const first = (await addressOf(t, recipeId))!

    await rotate(t)
    const second = (await addressOf(t, recipeId))!
    expect(second).not.toBe(first)
    expect((await t.fetch(first)).status).toBe(200)

    for (let i = 1; i < PHOTO_ADDRESS_KEYS_KEPT; i++) await rotate(t)
    expect((await t.fetch(first)).status).toBe(404)
    expect((await t.fetch(second)).status).toBe(200)
    expect(
      await t.run(async (ctx) => (await ctx.db.query('photoAddressKeys').collect()).length),
    ).toBe(PHOTO_ADDRESS_KEYS_KEPT)
  })

  test('a replaced or deleted photo is gone from its address', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    const old = (await addressOf(t, recipeId))!
    const replacement = await t.run((ctx) =>
      ctx.storage.store(new Blob(['new'], { type: 'image/jpeg' })),
    )
    await t.withIdentity(alice).mutation(api.recipes.setPhoto, {
      id: recipeId,
      imageId: replacement,
    })
    expect((await t.fetch(old)).status).toBe(404)
    const current = (await addressOf(t, recipeId))!
    expect(await (await t.fetch(current)).text()).toBe('new')

    await t.withIdentity(alice).mutation(api.recipes.remove, { id: recipeId })
    expect((await t.fetch(current)).status).toBe(404)
  })

  test('before the first key exists a photo is missing, not public', async () => {
    const { t, recipeId } = await household()
    expect(await addressOf(t, recipeId)).toBeNull()
  })

  test('the list and the meal planner sign the same way', async () => {
    const { t, recipeId } = await household()
    await rotate(t)
    const address = await addressOf(t, recipeId)
    const [listed] = await t
      .withIdentity(bob)
      .query(api.recipes.list, { groupSlug: 'home' })
    expect(listed.imageUrl).toBe(address)
    const { recipes } = await t
      .withIdentity(bob)
      .query(api.mealPlan.candidates, { groupSlug: 'home' })
    expect(recipes[0].imageUrl).toBe(address)
  })
})
