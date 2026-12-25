/**
 * A note's most characters, reads of whole notes that stay inside a query's
 * 16 MiB (APP-805), and deleting a Group full of them (APP-826). The backend
 * here refuses what Convex would.
 */

import { NOTE_MAX_CHARS } from '@gather/core/notes'
import type { PaginationResult } from 'convex/server'
import { ConvexError } from 'convex/values'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  seedGroup,
  seedMember,
  seedNote,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

const groupSlug = 'note-limits'
/** Three bytes in UTF-8, so a note of these is as large as one gets. */
const WIDE = '語'
/** A body that, with `searchText` repeating it, almost fills a 1 MiB document. */
const LARGEST = 520_000

async function seed() {
  const t = testConvexWithLimits()
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const groupId = await seedGroup(ctx, { name: 'Home', slug: groupSlug })
    await seedMember(ctx, groupId, userId, 'admin')
    return { userId, groupId }
  })
  /** Straight into the table, past the limit, as older notes got there. */
  const add = (note: {
    title: string
    body: string
    pinned?: boolean
    updatedAt?: number
  }) =>
    t.run((ctx) =>
      seedNote(ctx, {
        groupId: ids.groupId,
        createdBy: ids.userId,
        updatedAt: 1,
        ...note,
      }),
    )
  const stored = (id: Id<'notes'>) => t.run((ctx) => ctx.db.get(id))
  return { t, me: t.withIdentity(alice), add, stored, ...ids }
}

async function kindOf(write: Promise<unknown>) {
  const error = await write.then(
    () => null,
    (caught: unknown) => caught,
  )
  if (error === null) return null
  expect(error).toBeInstanceOf(ConvexError)
  const { data } = error as ConvexError<string | { kind: string }>
  return (typeof data === 'string' ? JSON.parse(data) : data).kind as string
}

const TOO_LONG = 'notes:too-long'

describe('the most a note holds', () => {
  test('create takes title and body of 100,000 characters, and no more', async () => {
    const { t, me } = await seed()
    const body = WIDE.repeat(NOTE_MAX_CHARS - 4)
    const idempotencyKey = '6f1f2a44-7c0a-4a53-9a3e-0d5c0e0a7011'
    const create = (title: string) =>
      me.mutation(api.notes.create, { groupSlug, title, body, idempotencyKey })
    expect(await kindOf(create('12345'))).toBe(TOO_LONG)
    // Nothing written: no note, and the key is still free.
    expect(
      await t.run(async (ctx) => [
        ...(await ctx.db.query('notes').collect()),
        ...(await ctx.db.query('idempotencyKeys').collect()),
      ]),
    ).toEqual([])
    expect(await kindOf(create('1234'))).toBe(null)
  })

  test('update refuses a title or body that makes it too long, and writes nothing', async () => {
    const { me, stored } = await seed()
    const noteId = await me.mutation(api.notes.create, {
      groupSlug,
      title: 'x',
      body: 'a'.repeat(NOTE_MAX_CHARS - 1),
    })
    const before = await stored(noteId)
    for (const patch of [
      { title: 'xy' },
      { body: 'a'.repeat(NOTE_MAX_CHARS) },
      { title: 'xy', pinned: true },
    ])
      expect(
        await kindOf(
          me.mutation(api.notes.update, { groupSlug, noteId, ...patch }),
        ),
      ).toBe(TOO_LONG)
    expect(await stored(noteId)).toEqual(before)
  })

  test.each([
    ['a little', 150_000],
    ['as large as a document holds', LARGEST],
  ])('a note over the limit (%s) opens, pins, shrinks and is deleted', async (_, size) => {
    const { me, add, stored } = await seed()
    const body = 'a'.repeat(size)
    const noteId = await add({ title: 'Old', body })
    const update = (patch: { title?: string; body?: string; pinned?: boolean }) =>
      me.mutation(api.notes.update, { groupSlug, noteId, ...patch })
    expect(await me.query(api.notes.get, { groupSlug, noteId })).toMatchObject({
      body,
    })
    await update({ pinned: true })
    // Saving the same text with the pin is not an edit either.
    await update({ title: 'Old', body, pinned: true })
    expect(await stored(noteId)).toMatchObject({ pinned: true, updatedAt: 1 })
    await update({ pinned: false })

    expect(await kindOf(update({ title: 'O' }))).toBe(TOO_LONG)
    expect(await kindOf(update({ body: 'a'.repeat(size - 1) }))).toBe(TOO_LONG)
    expect(await stored(noteId)).toMatchObject({ title: 'Old', body })

    await update({ body: 'short' })
    expect(await stored(noteId)).toMatchObject({
      body: 'short',
      searchText: 'Old\nshort',
    })
    await me.mutation(api.notes.remove, { groupSlug, noteId })
    expect((await stored(noteId))?.deletedAt).toEqual(expect.any(Number))
  })

  test('a note over the limit can be deleted, restored and destroyed as it is', async () => {
    const { me, add, stored } = await seed()
    const noteId = await add({ title: 'Old', body: 'a'.repeat(LARGEST) })
    await me.mutation(api.notes.remove, { groupSlug, noteId })
    await me.mutation(api.notes.restore, { groupSlug, noteId })
    expect((await stored(noteId))?.deletedAt).toBeUndefined()
    await me.mutation(api.notes.remove, { groupSlug, noteId })
    await me.mutation(api.notes.deleteForGood, { groupSlug, noteId })
    expect(await stored(noteId)).toBe(null)
  })
})

describe('reads of a Group full of the longest notes', () => {
  const NOTES = 60
  async function full({
    pinned = () => false,
  }: { pinned?: (index: number) => boolean } = {}) {
    const seeded = await seed()
    const body = `kaart ${WIDE.repeat(NOTE_MAX_CHARS - 20)}`
    for (let index = 0; index < NOTES; index += 1)
      await seeded.add({
        title: `Kaart ${index}`,
        body,
        pinned: pinned(index),
        updatedAt: index,
      })
    return seeded
  }

  test('the seed is more than any one read may take', async () => {
    const { t } = await full()
    await expect(
      t.run(async (ctx) => (await ctx.db.query('notes').collect()).length),
    ).rejects.toThrow(/Read too much data/)
  })

  test('picker and search', async () => {
    const { me } = await full({ pinned: () => true })
    for (const read of [
      () => me.query(api.notes.picker, { groupSlug }),
      () => me.query(api.notes.searchNotes, { groupSlug, query: 'kaart' }),
      () => me.query(api.notes.searchNotes, { groupSlug, query: 'aart 語' }),
      () => me.query(api.search.group, { groupSlug, query: 'kaart' }),
    ])
      expect((await read()).length).toBeGreaterThan(0)
    const newest = await me.query(api.notes.listPage, {
      groupSlug,
      paginationOpts: { numItems: 100, cursor: null },
    })
    expect(newest.page[0].title).toBe(`Kaart ${NOTES - 1}`)
    // Every note is pinned, so `pinnedOnly` meets the bound too.
    const pinned = await me.query(api.notes.listPage, {
      groupSlug,
      pinnedOnly: true,
      paginationOpts: { numItems: 100, cursor: null },
    })
    expect(pinned.page.length).toBeGreaterThan(0)
    expect(pinned.page[0].title).toBe(`Kaart ${NOTES - 1}`)
    expect(pinned.isDone).toBe(false)
  })

  test.each([
    ['every note', {}, NOTES],
    ['the unpinned', { unpinnedOnly: true }, NOTES - 2],
  ])('listPage reaches %s, a bounded page at a time', async (_, args, count) => {
    const { me } = await full({ pinned: (index) => index < 2 })
    const seen: string[] = []
    let cursor: string | null = null
    let pages = 0
    for (;;) {
      const result: PaginationResult<{ title: string }> = await me.query(
        api.notes.listPage,
        { groupSlug, ...args, paginationOpts: { numItems: 100, cursor } },
      )
      pages += 1
      seen.push(...result.page.map((note) => note.title))
      if (result.isDone) break
      cursor = result.continueCursor
    }
    expect(pages).toBeGreaterThan(1)
    expect(new Set(seen).size).toBe(count)
    expect(seen).toHaveLength(count)
  })

  // The two oldest are pinned: past the newest bytes any one read may take,
  // and still found at once, because only pinned notes are read (APP-761).
  test('the old pinned notes come in one read, past every unpinned one', async () => {
    const { me } = await full({ pinned: (index) => index < 2 })
    const result = await me.query(api.notes.listPage, {
      groupSlug,
      pinnedOnly: true,
      paginationOpts: { numItems: 100, cursor: null },
    })
    expect(result.page.map((note) => note.title)).toEqual(['Kaart 1', 'Kaart 0'])
    expect(result.isDone).toBe(true)
  })

  test('a client cannot raise the bound', async () => {
    const { me } = await full()
    const result = await me.query(api.notes.listPage, {
      groupSlug,
      paginationOpts: {
        numItems: 100,
        cursor: null,
        maximumBytesRead: 1024 ** 3,
      },
    })
    expect(result.page.length).toBeLessThan(20)
    expect(result.isDone).toBe(false)
  })
})

/**
 * Thirty notes of 1 MiB are what push search past its 16 MiB read, so the seed
 * stays this size; writing them is what takes the time (APP-2164).
 */
test('search reads notes of 1 MiB, from before the limit', { timeout: 60_000 }, async () => {
  const { me, add } = await seed()
  for (let index = 0; index < 30; index += 1)
    await add({
      title: `Kaart ${index}`,
      body: 'a'.repeat(LARGEST),
      updatedAt: index,
    })
  for (const query of ['kaart', 'aart'])
    expect(
      (await me.query(api.notes.searchNotes, { groupSlug, query })).length,
    ).toBeGreaterThan(0)
  const pinned = await me.query(api.notes.listPage, {
    groupSlug,
    pinnedOnly: true,
    paginationOpts: { numItems: 100, cursor: null },
  })
  expect(pinned.page).toHaveLength(0)
})

describe('deleting a Group full of notes (APP-826)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** The seeded Group is Alice's alone; she shares another with Bob. */
  async function households() {
    const seeded = await seed()
    const sharedId = await seeded.t.run(async (ctx) => {
      const bobId = await ctx.db.insert('users', {
        clerkId: bob.subject,
        name: bob.name,
        email: bob.email,
      })
      const groupId = await seedGroup(ctx, { name: 'Club', slug: 'club' })
      await seedMember(ctx, groupId, seeded.userId, 'member')
      await seedMember(ctx, groupId, bobId, 'admin')
      for (const author of [seeded.userId, bobId])
        await seedNote(ctx, {
          groupId,
          title: 'Kept',
          body: 'x',
          createdBy: author,
          updatedAt: 1,
        })
      return groupId
    })
    return { ...seeded, sharedId }
  }

  async function settle(t: ReturnType<typeof testConvexWithLimits>) {
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const steps = await t.run((ctx) =>
      ctx.db.system.query('_scheduled_functions').collect(),
    )
    expect(steps.every((step) => step.state.kind === 'success')).toBe(true)
    return steps.filter((step) => step.name.includes('purgeGroup')).length
  }

  type Households = Awaited<ReturnType<typeof households>>
  const longest = async ({ add }: Households) => {
    for (let index = 0; index < 60; index += 1)
      await add({ title: 'Kaart', body: WIDE.repeat(NOTE_MAX_CHARS - 5) })
  }
  const older = async ({ add }: Households) => {
    for (let index = 0; index < 30; index += 1)
      await add({ title: 'Kaart', body: 'a'.repeat(LARGEST) })
  }
  const short = async ({ add }: Households) => {
    for (let index = 0; index < 1_200; index += 1)
      await add({ title: 'Kaart', body: 'x' })
  }
  const deleteGroup = ({ me, groupId }: Households) =>
    me.mutation(api.groups.deleteGroup, { groupId })
  const deleteAccount = ({ me }: Households) =>
    me.mutation(api.accounts.deleteAccount, {})

  test.each([
    ['the Group', 'the longest notes', longest, deleteGroup, 10],
    ['the Group', 'notes of 1 MiB, from before the limit', older, deleteGroup, 9],
    ['the Group', 'many short notes', short, deleteGroup, 2],
    ['the account', 'the longest notes', longest, deleteAccount, 10],
  ])('%s, with %s', async (_, __, fill, remove, atLeast) => {
    const home = await households()
    const { t, groupId, sharedId } = home
    await fill(home)
    await remove(home)
    expect(await settle(t)).toBeGreaterThanOrEqual(atLeast)

    expect(await t.run((ctx) => ctx.db.get(groupId))).toBe(null)
    const left = await t.run((ctx) => ctx.db.query('notes').collect())
    expect(left.map((note) => [note.groupId, note.title])).toEqual([
      [sharedId, 'Kept'],
      [sharedId, 'Kept'],
    ])
    const user = await t.run((ctx) => ctx.db.get(home.userId))
    expect(user === null).toBe(remove === deleteAccount)
  }, 60_000)

  test('notes that fit one page go with the Group itself', async () => {
    const home = await households()
    const noteId = await home.add({ title: 'Wifi', body: 'hunter2' })
    await deleteGroup(home)
    expect(await home.stored(noteId)).toBe(null)
    expect(await settle(home.t)).toBe(0)
  })

  test('a note waiting for its step is out of reach', async () => {
    const home = await households()
    await longest(home)
    const noteId = await home.add({ title: 'Wifi', body: 'hunter2' })
    await deleteGroup(home)
    expect(await home.stored(noteId)).not.toBe(null)
    await expect(
      home.me.query(api.notes.get, { groupSlug, noteId }),
    ).rejects.toThrow()
    await expect(
      home.me.mutation(api.notes.update, { groupSlug, noteId, title: 'x' }),
    ).rejects.toThrow()
    // Through a Group she is still in, too.
    expect(
      await home.me.query(api.notes.get, { groupSlug: 'club', noteId }),
    ).toBe(null)
    await settle(home.t)
    expect(await home.stored(noteId)).toBe(null)
  })
})
