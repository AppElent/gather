/**
 * Recently deleted (APP-346): deleting a note keeps it 30 days, hidden from
 * every read but its own list; any Member restores it or deletes it for good,
 * and a daily purge takes what is older.
 */
import { NOTE_KEEP_MS } from '@gather/core/notes'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { CONNECTED_APP_REFUSED } from './lib/connectedApps'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 10, 28, 12)
const groupSlug = 'deleted-home'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

type Harness = ReturnType<typeof testConvex>

/** Alice and Bob share a household, with notes; Carol's Group is elsewhere. */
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
    const home = await seedGroup(ctx, { name: 'Home', slug: groupSlug })
    const other = await seedGroup(ctx, { name: 'Other', slug: 'deleted-other' })
    const solo = await seedGroup(ctx, { name: 'Solo', slug: 'deleted-solo' })
    await seedMember(ctx, solo, aliceId, 'admin')
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, home, bobId)
    await seedMember(ctx, other, bobId, 'admin')
    return { aliceId, bobId, home, other, solo }
  })
  const asAlice = t.withIdentity(alice)
  const asBob = t.withIdentity(bob)
  const add = (title: string, pinned = false, slug = groupSlug) =>
    asAlice.mutation(api.notes.create, {
      groupSlug: slug,
      title,
      body: `${title} body`,
      pinned,
      idempotencyKey: `key-${title}`,
    })
  return { t, asAlice, asBob, add, ...ids }
}

const stored = (t: Harness, id: Id<'notes'>) => t.run((ctx) => ctx.db.get(id))

async function settle(t: Harness) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

describe('deleting a note', () => {
  test('keeps it, with when and by whom, and hides it from every read', async () => {
    const { t, asAlice, asBob, add, bobId } = await household()
    const wifi = await add('Wifi code', true)
    const boiler = await add('Boiler')
    await asBob.mutation(api.notes.remove, { groupSlug, noteId: wifi })

    // convex-test's clock moves on a millisecond per call.
    expect(await stored(t, wifi)).toMatchObject({
      deletedAt: expect.closeTo(NOW, -2),
      deletedBy: bobId,
    })
    const page = (args: { pinnedOnly?: boolean; unpinnedOnly?: boolean }) =>
      asAlice
        .query(api.notes.listPage, {
          groupSlug,
          ...args,
          paginationOpts: { numItems: 50, cursor: null },
        })
        .then((result) => result.page.map((note) => note._id))
    expect(await page({})).toEqual([boiler])
    expect(await page({ pinnedOnly: true })).toEqual([])
    expect(await page({ unpinnedOnly: true })).toEqual([boiler])
    // Installed phones' reads, from before `listPage`.
    expect(
      (await asAlice.query(api.notes.list, { groupSlug })).map((n) => n._id),
    ).toEqual([boiler])
    expect(await asAlice.query(api.notes.listPinned, { groupSlug })).toEqual([])
    expect(
      await asAlice.query(api.notes.get, { groupSlug, noteId: wifi }),
    ).toBeNull()
    expect(
      (await asAlice.query(api.notes.picker, { groupSlug })).map((n) => n._id),
    ).toEqual([boiler])
    expect(
      await asAlice.query(api.notes.searchNotes, { groupSlug, query: 'wifi' }),
    ).toEqual([])
    const found = await asAlice.query(api.search.group, {
      groupSlug,
      query: 'wifi',
    })
    expect(JSON.stringify(found)).not.toContain(wifi)
  })

  test('takes no edits until it is restored', async () => {
    const { asAlice, add } = await household()
    const noteId = await add('Wifi code')
    await asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    await expect(
      asAlice.mutation(api.notes.update, { groupSlug, noteId, body: 'new' }),
    ).rejects.toThrow(/Note not found/)
    await expect(
      asAlice.mutation(api.notes.update, { groupSlug, noteId, pinned: true }),
    ).rejects.toThrow(/Note not found/)
  })

  test('a second delete keeps the first time and the first person', async () => {
    const { t, asAlice, asBob, add, aliceId } = await household()
    const noteId = await add('Wifi code')
    await asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    const first = (await stored(t, noteId))?.deletedAt
    vi.setSystemTime(NOW + DAY)
    await asBob.mutation(api.notes.remove, { groupSlug, noteId })
    expect(await stored(t, noteId)).toMatchObject({
      deletedAt: first,
      deletedBy: aliceId,
    })
  })

  test('is refused in another Group', async () => {
    const { t, asBob, add } = await household()
    const noteId = await add('Wifi code')
    await expect(
      asBob.mutation(api.notes.remove, {
        groupSlug: 'deleted-other',
        noteId,
      }),
    ).rejects.toThrow(/Note not found/)
    expect((await stored(t, noteId))?.deletedAt).toBeUndefined()
  })
})

describe('Recently deleted', () => {
  test('lists the deleted notes newest first, saying who deleted each', async () => {
    const { t, asAlice, asBob, add } = await household()
    const first = await add('First')
    const second = await add('Second')
    await add('Kept')
    await asAlice.mutation(api.notes.remove, { groupSlug, noteId: first })
    vi.setSystemTime(NOW + DAY)
    await asBob.mutation(api.notes.remove, { groupSlug, noteId: second })

    const listed = await asAlice.query(api.notes.listDeleted, { groupSlug })
    expect(listed).toEqual({
      more: false,
      notes: [
        {
          _id: second,
          title: 'Second',
          deletedAt: expect.closeTo(NOW + DAY, -2),
          deletedByName: 'Bob',
          deletedByMe: false,
        },
        {
          _id: first,
          title: 'First',
          deletedAt: expect.closeTo(NOW, -2),
          deletedByName: 'Alice',
          deletedByMe: true,
        },
      ],
    })
    // Every Member sees the same list.
    const forBob = await asBob.query(api.notes.listDeleted, { groupSlug })
    expect(forBob.notes.map((note) => note._id)).toEqual([second, first])
    // An account that is gone leaves no name.
    await t.run(async (ctx) => {
      const bobRow = await ctx.db
        .query('users')
        .withIndex('by_clerkId', (q) => q.eq('clerkId', bob.subject))
        .unique()
      if (bobRow) await ctx.db.delete(bobRow._id)
    })
    const afterBob = await asAlice.query(api.notes.listDeleted, { groupSlug })
    expect(afterBob.notes[0].deletedByName).toBeNull()
  })

  test("is the addressed Group's only", async () => {
    const { asBob, add } = await household()
    const noteId = await add('Wifi code')
    await asBob.mutation(api.notes.remove, { groupSlug, noteId })
    expect(
      await asBob.query(api.notes.listDeleted, { groupSlug: 'deleted-other' }),
    ).toEqual({ notes: [], more: false })
  })

  test('restoring puts the note back as it was, where it was', async () => {
    const { t, asAlice, asBob, add } = await household()
    const noteId = await add('Wifi code', true)
    const before = await stored(t, noteId)
    await asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    await asBob.mutation(api.notes.restore, { groupSlug, noteId })

    const after = await stored(t, noteId)
    expect(after).toEqual(before)
    expect(
      await asAlice.query(api.notes.get, { groupSlug, noteId }),
    ).toMatchObject({ title: 'Wifi code', pinned: true })
    expect(
      (await asAlice.query(api.notes.listDeleted, { groupSlug })).notes,
    ).toEqual([])
    // Restoring a note that is not deleted changes nothing.
    await asBob.mutation(api.notes.restore, { groupSlug, noteId })
    expect(await stored(t, noteId)).toEqual(before)
  })

  test('deleting for good takes only a deleted note', async () => {
    const { t, asAlice, add } = await household()
    const noteId = await add('Wifi code')
    await expect(
      asAlice.mutation(api.notes.deleteForGood, { groupSlug, noteId }),
    ).rejects.toThrow(/Note not found/)
    expect(await stored(t, noteId)).not.toBeNull()

    await asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    await asAlice.mutation(api.notes.deleteForGood, { groupSlug, noteId })
    expect(await stored(t, noteId)).toBeNull()
    await expect(
      asAlice.mutation(api.notes.restore, { groupSlug, noteId }),
    ).rejects.toThrow(/Note not found/)
  })

  test('a connected app may delete and restore, but never destroy', async () => {
    const { t, add } = await household()
    const noteId = await add('Wifi code')
    const app = t.withIdentity({
      ...alice,
      client_id: 'mcp-client',
      scope: 'gather:read gather:write',
    })
    await app.mutation(api.notes.remove, { groupSlug, noteId })
    await expect(
      app.mutation(api.notes.deleteForGood, { groupSlug, noteId }),
    ).rejects.toThrow(CONNECTED_APP_REFUSED)
    await expect(
      app.mutation(api.notes.emptyDeleted, { groupSlug }),
    ).rejects.toThrow(CONNECTED_APP_REFUSED)
    expect(await stored(t, noteId)).not.toBeNull()
    await app.mutation(api.notes.restore, { groupSlug, noteId })
    expect((await stored(t, noteId))?.deletedAt).toBeUndefined()
  })

  test('emptying destroys every deleted note, page after page, and no other', async () => {
    const { t, asAlice, asBob, home, aliceId } = await household()
    const many = 450
    const kept = await t.run(async (ctx) => {
      for (let i = 0; i < many; i++)
        await ctx.db.insert('notes', {
          groupId: home,
          title: `Old ${i}`,
          body: '',
          createdBy: aliceId,
          updatedAt: i,
          deletedAt: NOW - i,
          deletedBy: aliceId,
        })
      return await ctx.db.insert('notes', {
        groupId: home,
        title: 'Kept',
        body: '',
        createdBy: aliceId,
        updatedAt: 1,
      })
    })
    const listed = await asAlice.query(api.notes.listDeleted, { groupSlug })
    expect(listed.notes).toHaveLength(200)
    expect(listed.more).toBe(true)

    await asBob.mutation(api.notes.emptyDeleted, { groupSlug })
    await settle(t)
    const left = await t.run((ctx) => ctx.db.query('notes').collect())
    expect(left.map((note) => note._id)).toEqual([kept])
  })
})

describe('the daily purge', () => {
  test('destroys notes deleted more than 30 days ago, in every Group', async () => {
    const { t, home, other, aliceId, bobId } = await household()
    const insert = (
      groupId: Id<'groups'>,
      title: string,
      deletedAt?: number,
    ) =>
      t.run((ctx) =>
        ctx.db.insert('notes', {
          groupId,
          title,
          body: '',
          createdBy: aliceId,
          updatedAt: 0,
          ...(deletedAt === undefined
            ? {}
            : { deletedAt, deletedBy: bobId }),
        }),
      )
    const live = await insert(home, 'Live')
    const recent = await insert(home, 'Recent', NOW - NOTE_KEEP_MS + DAY)
    const oldHome = await insert(home, 'Old', NOW - NOTE_KEEP_MS - 1)
    const oldOther = await insert(other, 'Old other', NOW - 90 * DAY)

    await t.mutation(internal.notes.purgeExpired, {})
    await settle(t)
    expect(await stored(t, live)).not.toBeNull()
    expect(await stored(t, recent)).not.toBeNull()
    expect(await stored(t, oldHome)).toBeNull()
    expect(await stored(t, oldOther)).toBeNull()

    // A day later the next one is due, and a second run finds the rest.
    vi.setSystemTime(NOW + 2 * DAY)
    await t.mutation(internal.notes.purgeExpired, {})
    await settle(t)
    expect(await stored(t, recent)).toBeNull()
    expect(await stored(t, live)).not.toBeNull()
  })

  test('reaches every Group, page after page of them', async () => {
    const { t, aliceId } = await household()
    const old = await t.run(async (ctx) => {
      const ids: Id<'notes'>[] = []
      for (let i = 0; i < 25; i++) {
        const groupId = await seedGroup(ctx, {
          name: `Purge ${i}`,
          slug: `purge-${i}`,
        })
        ids.push(
          await ctx.db.insert('notes', {
            groupId,
            title: `Old ${i}`,
            body: '',
            createdBy: aliceId,
            updatedAt: 0,
            deletedAt: NOW - 40 * DAY,
            deletedBy: aliceId,
          }),
        )
      }
      return ids
    })
    await t.mutation(internal.notes.purgeExpired, {})
    await settle(t)
    for (const id of old) expect(await stored(t, id)).toBeNull()
  })

  test('is in the cron list', async () => {
    const crons = (await import('./crons')).default as unknown as {
      crons: Record<string, { name: string; args: unknown[] }>
    }
    expect(crons.crons['purge deleted notes']).toMatchObject({
      name: 'jobFailures:runCron',
      args: [{ fn: 'notes:purgeExpired', args: {} }],
    })
  })
})

describe('deleting the Group', () => {
  test('takes its deleted notes too', async () => {
    const { t, asAlice, add, solo } = await household()
    const deleted = await add('Deleted', false, 'deleted-solo')
    await add('Live', false, 'deleted-solo')
    await asAlice.mutation(api.notes.remove, {
      groupSlug: 'deleted-solo',
      noteId: deleted,
    })
    await asAlice.mutation(api.groups.deleteGroup, { groupId: solo })
    await settle(t)
    const left = await t.run((ctx) =>
      ctx.db
        .query('notes')
        .withIndex('by_group', (q) => q.eq('groupId', solo))
        .collect(),
    )
    expect(left).toEqual([])
  })
})
