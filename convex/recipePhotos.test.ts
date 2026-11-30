// @vitest-environment node
// `sharp` is native code, which the edge runtime cannot load; Convex runs this
// action in Node too.
import sharp from 'sharp'
import { describe, expect, test } from 'vitest'
import { alice, bob, seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { photoChunks, RECIPE_PHOTO_MAX_BYTES } from './lib/recipePhotoLimits'

/**
 * A recipe photo sent as bytes through the Gather MCP server (APP-1031):
 * prepared as the app prepares one (ADR-0010), then kept on the recipe like
 * any other recipe photo.
 */

type Harness = ReturnType<typeof testConvex>

async function seed() {
  const t = testConvex()
  await t.run(async (ctx) => {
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
    const jansen = await seedGroup(ctx, { name: 'Jansen', slug: 'jansen' })
    const devries = await seedGroup(ctx, { name: 'De Vries', slug: 'de-vries' })
    await seedMember(ctx, jansen, aliceId, 'admin')
    await seedMember(ctx, devries, bobId, 'admin')
  })
  const recipeId = await t.withIdentity(alice).mutation(api.recipes.create, {
    groupSlug: 'jansen',
    title: 'Snert',
    ingredients: [],
    steps: [],
    tags: [],
    idempotencyKey: '7f9c2ba4-e88f-11ee-b9d1-0242ac120002',
  })
  return { t, recipeId }
}

/** A phone-sized JPEG taken sideways, with a GPS position in its EXIF. */
async function phonePhoto() {
  return new Uint8Array(
    await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#c33' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExif({
        IFD0: { Make: 'Phone' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 22/1 0/1' },
      })
      .toBuffer(),
  )
}

async function imageIdOf(t: Harness, recipeId: Id<'recipes'>) {
  return await t.run(
    async (ctx) => (await ctx.db.get(recipeId))?.imageId ?? null,
  )
}

async function storedCount(t: Harness) {
  return await t.run(
    async (ctx) => (await ctx.db.system.query('_storage').collect()).length,
  )
}

async function storedBytes(t: Harness, id: Id<'_storage'>) {
  const buffer = await t.run(async (ctx) => {
    const blob = await ctx.storage.get(id)
    if (!blob) throw new Error('no file')
    return await blob.arrayBuffer()
  })
  return new Uint8Array(buffer)
}

describe('recipePhotos.attach', () => {
  test('stores the photo prepared: upright, at most 1600px, JPEG, no EXIF', async () => {
    const { t, recipeId } = await seed()
    const sent = await phonePhoto()
    const before = await sharp(sent).metadata()
    // The photo sent carries EXIF (with a GPS position) and a sideways tag.
    expect(before.orientation).toBe(6)
    expect(before.exif?.includes(Buffer.from('Phone'))).toBe(true)
    await t.withIdentity(alice).action(api.recipePhotos.attach, {
      id: recipeId,
      chunks: photoChunks(sent),
    })
    const imageId = await imageIdOf(t, recipeId)
    expect(imageId).not.toBeNull()
    const stored = await sharp(await storedBytes(t, imageId!)).metadata()
    expect(stored.format).toBe('jpeg')
    // Orientation 6 is a quarter turn: 3000×2000 stands up as 2000×3000.
    expect([stored.width, stored.height]).toEqual([1067, 1600])
    expect(stored.exif).toBeUndefined()
    expect(stored.orientation).toBeUndefined()
  })

  test('never enlarges a small photo, and turns a PNG into a JPEG', async () => {
    const { t, recipeId } = await seed()
    const png = await sharp({
      create: {
        width: 300,
        height: 200,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer()
    await t.withIdentity(alice).action(api.recipePhotos.attach, {
      id: recipeId,
      chunks: photoChunks(new Uint8Array(png)),
    })
    const bytes = await storedBytes(t, (await imageIdOf(t, recipeId))!)
    const stored = await sharp(bytes).metadata()
    expect([stored.format, stored.width, stored.height]).toEqual(['jpeg', 300, 200])
    // Transparent became white, not black.
    const { data } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
    expect(data[0]).toBeGreaterThan(240)
  })

  test('replaces the previous photo and deletes its file', async () => {
    const { t, recipeId } = await seed()
    const chunks = photoChunks(await phonePhoto())
    await t.withIdentity(alice).action(api.recipePhotos.attach, { id: recipeId, chunks })
    const first = (await imageIdOf(t, recipeId))!
    await t.withIdentity(alice).action(api.recipePhotos.attach, { id: recipeId, chunks })
    const second = await imageIdOf(t, recipeId)
    expect(second).not.toBe(first)
    expect(await storedCount(t)).toBe(1)
  })

  test('refuses bytes that are not an image, and stores nothing', async () => {
    const { t, recipeId } = await seed()
    await expect(
      t.withIdentity(alice).action(api.recipePhotos.attach, {
        id: recipeId,
        chunks: photoChunks(new TextEncoder().encode('not a photo at all')),
      }),
    ).rejects.toThrow(/recipes:photo-unreadable/)
    expect(await storedCount(t)).toBe(0)
  })

  test('refuses a small file that would decode to too many pixels', async () => {
    const { t, recipeId } = await seed()
    // 60 MP of one colour compresses to a few kilobytes.
    const png = await sharp({
      create: { width: 10_000, height: 6_000, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer()
    expect(png.length).toBeLessThan(RECIPE_PHOTO_MAX_BYTES)
    await expect(
      t.withIdentity(alice).action(api.recipePhotos.attach, {
        id: recipeId,
        chunks: photoChunks(new Uint8Array(png)),
      }),
    ).rejects.toThrow(/recipes:photo-unreadable/)
    expect(await storedCount(t)).toBe(0)
  })

  test('refuses an empty photo and one over the limit', async () => {
    const { t, recipeId } = await seed()
    await expect(
      t.withIdentity(alice).action(api.recipePhotos.attach, { id: recipeId, chunks: [] }),
    ).rejects.toThrow(/recipes:photo-empty/)
    await expect(
      t.withIdentity(alice).action(api.recipePhotos.attach, {
        id: recipeId,
        chunks: photoChunks(new Uint8Array(RECIPE_PHOTO_MAX_BYTES + 1)),
      }),
    ).rejects.toThrow(/recipes:photo-too-large/)
  })

  test('outside the Group it reads as missing and keeps no file', async () => {
    const { t, recipeId } = await seed()
    await expect(
      t.withIdentity(bob).action(api.recipePhotos.attach, {
        id: recipeId,
        chunks: photoChunks(await phonePhoto()),
      }),
    ).rejects.toThrow(/Recipe not found/)
    expect(await imageIdOf(t, recipeId)).toBeNull()
    expect(await storedCount(t)).toBe(0)
  })

  test('refuses a read-only connected app before preparing anything', async () => {
    const { t, recipeId } = await seed()
    await expect(
      t
        .withIdentity({ ...alice, client_id: 'claude', scope: 'gather:read' })
        .action(api.recipePhotos.attach, {
          id: recipeId,
          chunks: photoChunks(await phonePhoto()),
        }),
    ).rejects.toThrow(/read-only access/)
    expect(await storedCount(t)).toBe(0)
  })

  test('a write connected app may, and the photo goes with the recipe', async () => {
    const { t, recipeId } = await seed()
    await t.action(internal.photoAddressKeys.rotate, {})
    await t
      .withIdentity({ ...alice, client_id: 'claude', scope: 'gather:read gather:write' })
      .action(api.recipePhotos.attach, {
        id: recipeId,
        chunks: photoChunks(await phonePhoto()),
      })
    const recipe = await t
      .withIdentity(alice)
      .query(api.recipes.get, { groupSlug: 'jansen', id: recipeId })
    // A short-lived address, not a `getUrl` one (APP-1039).
    expect(recipe?.imageUrl).toMatch(/\/recipes\/photo\?id=/)
    await t.withIdentity(alice).mutation(api.recipes.remove, { id: recipeId })
    expect(await storedCount(t)).toBe(0)
  })
})
