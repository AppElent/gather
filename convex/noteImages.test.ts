/**
 * Photos in a note (APP-349): stored under the stored-files contract, shown by
 * a line of the body, and gone with that line, the note, the Group or the
 * account, file included. Exported with the Group.
 */
import { collectExport } from '@gather/core/data-export'
import { NOTE_KEEP_MS, NOTE_MAX_PHOTOS } from '@gather/core/notes'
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

const NOW = Date.UTC(2026, 10, 29, 12)
const groupSlug = 'photo-home'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

type Harness = ReturnType<typeof testConvex>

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
    const solo = await seedGroup(ctx, { name: 'Solo', slug: 'photo-solo' })
    const other = await seedGroup(ctx, { name: 'Other', slug: 'photo-other' })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, home, bobId)
    await seedMember(ctx, solo, aliceId, 'admin')
    await seedMember(ctx, other, bobId, 'admin')
    return { aliceId, bobId, home, solo, other }
  })
  const asAlice = t.withIdentity(alice)
  const asBob = t.withIdentity(bob)
  const note = (slug = groupSlug, title = 'Texel') =>
    asAlice.mutation(api.notes.create, {
      groupSlug: slug,
      title,
      body: 'Packing',
      idempotencyKey: `key-${slug}-${title}`,
    })
  return { t, asAlice, asBob, note, ...ids }
}

const upload = (t: Harness) =>
  t.run(async (ctx) => await ctx.storage.store(new Blob(['jpg'])))

const fileExists = (t: Harness, id: Id<'_storage'>) =>
  t.run(async (ctx) => (await ctx.storage.getUrl(id)) !== null)

const rows = (t: Harness) =>
  t.run(async (ctx) => await ctx.db.query('noteImages').collect())

const body = (t: Harness, id: Id<'notes'>) =>
  t.run(async (ctx) => (await ctx.db.get(id))?.body)

async function settle(t: Harness) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

async function addPhoto(
  h: Awaited<ReturnType<typeof household>>,
  noteId: Id<'notes'>,
  append = true,
  slug = groupSlug,
) {
  const storageId = await upload(h.t)
  const id = await h.asAlice.mutation(api.noteImages.add, {
    groupSlug: slug,
    noteId,
    storageId,
    width: 2048,
    height: 1536,
    append,
  })
  return { id, storageId }
}

describe('adding a photo', () => {
  test('appends its line for a Drop, and the note lists it', async () => {
    const h = await household()
    const noteId = await h.note()
    const { id } = await addPhoto(h, noteId)
    expect(await body(h.t, noteId)).toBe(`Packing\n![](note-image:${id})`)
    const listed = await h.asBob.query(api.noteImages.list, {
      groupSlug,
      noteId,
    })
    expect(listed).toEqual([
      { _id: id, url: expect.any(String), width: 2048, height: 1536 },
    ])
  })

  test('from the editor writes the row only; the body is the editor’s', async () => {
    const h = await household()
    const noteId = await h.note()
    await addPhoto(h, noteId, false)
    expect(await body(h.t, noteId)).toBe('Packing')
    expect(await rows(h.t)).toHaveLength(1)
  })

  test('a photo Drop’s New note holds the photo', async () => {
    const h = await household()
    const storageId = await upload(h.t)
    const args = {
      groupSlug,
      title: '',
      storageId,
      width: 10,
      height: 20,
      idempotencyKey: 'drop-photo-1',
    }
    const noteId = await h.asAlice.mutation(api.noteImages.createWithPhoto, args)
    // A retry answers with the same note.
    expect(
      await h.asAlice.mutation(api.noteImages.createWithPhoto, args),
    ).toBe(noteId)
    const [row] = await rows(h.t)
    expect(row.noteId).toBe(noteId)
    expect(await body(h.t, noteId)).toBe(`![](note-image:${row._id})`)
  })

  test('refuses a note outside the Group, a file another row holds, and a 21st', async () => {
    const h = await household()
    const noteId = await h.note()
    const elsewhere = await h.asBob.mutation(api.notes.create, {
      groupSlug: 'photo-other',
      title: 'Bob’s',
      body: '',
      idempotencyKey: 'bob-note',
    })
    const storageId = await upload(h.t)
    await expect(
      h.asAlice.mutation(api.noteImages.add, {
        groupSlug,
        noteId: elsewhere,
        storageId,
        width: 1,
        height: 1,
      }),
    ).rejects.toThrow('Note not found')
    const { storageId: taken } = await addPhoto(h, noteId)
    await expect(
      h.asAlice.mutation(api.noteImages.add, {
        groupSlug,
        noteId,
        storageId: taken,
        width: 1,
        height: 1,
      }),
    ).rejects.toThrow('Photo not found')
    for (let i = 1; i < NOTE_MAX_PHOTOS; i += 1) await addPhoto(h, noteId)
    await expect(addPhoto(h, noteId)).rejects.toThrow(
      'notes:too-many-photos',
    )
  })
})

describe('a photo goes with its line', () => {
  test('a save that takes the line out deletes the row and the file', async () => {
    const h = await household()
    const noteId = await h.note()
    const kept = await addPhoto(h, noteId)
    const gone = await addPhoto(h, noteId)
    const current = (await body(h.t, noteId)) ?? ''
    await h.asBob.mutation(api.notes.update, {
      groupSlug,
      noteId,
      body: current
        .split('\n')
        .filter((line) => !line.includes(gone.id))
        .join('\n'),
    })
    expect((await rows(h.t)).map((row) => row._id)).toEqual([kept.id])
    expect(await fileExists(h.t, gone.storageId)).toBe(false)
    expect(await fileExists(h.t, kept.storageId)).toBe(true)
  })

  test('a photo with no line yet survives a save from before it', async () => {
    const h = await household()
    const noteId = await h.note()
    const { storageId } = await addPhoto(h, noteId, false)
    await h.asAlice.mutation(api.notes.update, {
      groupSlug,
      noteId,
      body: 'Packing, still typing',
    })
    expect(await rows(h.t)).toHaveLength(1)
    expect(await fileExists(h.t, storageId)).toBe(true)
  })

  test('a connected app’s save without the line deletes nothing', async () => {
    const h = await household()
    const noteId = await h.note()
    const { storageId } = await addPhoto(h, noteId)
    await h.t
      .withIdentity({
        ...alice,
        client_id: 'client_claude',
        scope: 'gather:read gather:write',
      })
      .mutation(api.notes.update, { groupSlug, noteId, body: 'Rewritten' })
    expect(await body(h.t, noteId)).toBe('Rewritten')
    expect(await rows(h.t)).toHaveLength(1)
    expect(await fileExists(h.t, storageId)).toBe(true)
  })

  test('a line naming another note’s photo deletes nothing of it', async () => {
    const h = await household()
    const first = await h.note(groupSlug, 'First')
    const second = await h.note(groupSlug, 'Second')
    const { id, storageId } = await addPhoto(h, first)
    await h.asAlice.mutation(api.notes.update, {
      groupSlug,
      noteId: second,
      body: `![](note-image:${id})`,
    })
    await h.asAlice.mutation(api.notes.update, {
      groupSlug,
      noteId: second,
      body: '',
    })
    expect(await rows(h.t)).toHaveLength(1)
    expect(await fileExists(h.t, storageId)).toBe(true)
  })
})

describe('the cascade', () => {
  test('a note in Recently deleted keeps its photos, and lists none', async () => {
    const h = await household()
    const noteId = await h.note()
    const { storageId } = await addPhoto(h, noteId)
    await h.asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    expect(
      await h.asAlice.query(api.noteImages.list, { groupSlug, noteId }),
    ).toEqual([])
    await h.asAlice.mutation(api.notes.restore, { groupSlug, noteId })
    expect(
      await h.asAlice.query(api.noteImages.list, { groupSlug, noteId }),
    ).toHaveLength(1)
    expect(await fileExists(h.t, storageId)).toBe(true)
  })

  test('deleting a note for good deletes its photos and files', async () => {
    const h = await household()
    const noteId = await h.note()
    const { storageId } = await addPhoto(h, noteId)
    await h.asAlice.mutation(api.notes.remove, { groupSlug, noteId })
    await h.asAlice.mutation(api.notes.deleteForGood, { groupSlug, noteId })
    await settle(h.t)
    expect(await rows(h.t)).toEqual([])
    expect(await fileExists(h.t, storageId)).toBe(false)
  })

  test('emptying Recently deleted and the daily purge delete them too', async () => {
    const h = await household()
    const emptied = await h.note(groupSlug, 'Emptied')
    const purged = await h.note(groupSlug, 'Purged')
    const a = await addPhoto(h, emptied)
    const b = await addPhoto(h, purged)
    await h.asAlice.mutation(api.notes.remove, { groupSlug, noteId: emptied })
    await h.asAlice.mutation(api.notes.emptyDeleted, { groupSlug })
    await settle(h.t)
    expect(await fileExists(h.t, a.storageId)).toBe(false)

    await h.asAlice.mutation(api.notes.remove, { groupSlug, noteId: purged })
    vi.setSystemTime(Date.now() + NOTE_KEEP_MS + 60_000)
    await h.t.mutation(internal.notes.purgeExpired, {})
    await settle(h.t)
    expect(await rows(h.t)).toEqual([])
    expect(await fileExists(h.t, b.storageId)).toBe(false)
  })

  test('deleting the Group deletes its photos and files, and no other Group’s', async () => {
    const h = await household()
    const noteId = await h.note('photo-solo')
    const { storageId } = await addPhoto(h, noteId, true, 'photo-solo')
    const otherNote = await h.asBob.mutation(api.notes.create, {
      groupSlug: 'photo-other',
      title: 'Bob’s',
      body: '',
      idempotencyKey: 'bob-note',
    })
    const otherFile = await upload(h.t)
    await h.asBob.mutation(api.noteImages.add, {
      groupSlug: 'photo-other',
      noteId: otherNote,
      storageId: otherFile,
      width: 1,
      height: 1,
    })
    await h.asAlice.mutation(api.groups.deleteGroup, { groupId: h.solo })
    await settle(h.t)
    expect((await rows(h.t)).map((row) => row.noteId)).toEqual([otherNote])
    expect(await fileExists(h.t, storageId)).toBe(false)
    expect(await fileExists(h.t, otherFile)).toBe(true)
  })

  test('deleting the account deletes the photos of its own Groups', async () => {
    const h = await household()
    const soloNote = await h.note('photo-solo')
    const solo = await addPhoto(h, soloNote, true, 'photo-solo')
    const sharedNote = await h.note()
    const shared = await addPhoto(h, sharedNote)
    await h.asAlice.mutation(api.accounts.deleteAccount, {})
    await settle(h.t)
    expect(await fileExists(h.t, solo.storageId)).toBe(false)
    // The shared household keeps its note and photo; Bob is still in it.
    expect(await fileExists(h.t, shared.storageId)).toBe(true)
    expect((await rows(h.t)).map((row) => row.noteId)).toEqual([sharedNote])
  })
})

test('the data export includes the photos, without their files', async () => {
  const h = await household()
  const noteId = await h.note()
  const { id } = await addPhoto(h, noteId)
  const file = await collectExport(
    {
      manifest: () => h.asAlice.query(api.dataExport.manifest, {}),
      page: (request) => h.asAlice.query(api.dataExport.page, request),
    },
    { now: new Date(NOW) },
  )
  const home = file?.groups.find(
    (group: { slug?: string }) => group.slug === groupSlug,
  )
  const [row] = home?.tables.noteImages ?? []
  expect(row).toEqual(
    expect.objectContaining({
      id,
      noteId,
      width: 2048,
      height: 1536,
      createdBy: alice.name,
    }),
  )
  // Private to the Group: no file address leaves (APP-349).
  expect(row).not.toHaveProperty('storageUrl')
  expect(row).not.toHaveProperty('storageId')
})

describe('a photo is private to its Group', () => {
  const photo = (id: string) => `/notes/photo?id=${id}`

  test('a Member gets the file; the list names the private route', async () => {
    const h = await household()
    const noteId = await h.note()
    const { id } = await addPhoto(h, noteId)
    const [listed] = await h.asBob.query(api.noteImages.list, {
      groupSlug,
      noteId,
    })
    expect(listed.url?.endsWith(photo(id))).toBe(true)
    const answer = await h.asBob.fetch(photo(id))
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe('jpg')
    expect(answer.headers.get('Cache-Control')).toContain('private')
  })

  test('signed out, outside the Group, or in Recently deleted: nothing', async () => {
    const h = await household()
    const noteId = await h.note('photo-solo')
    const { id } = await addPhoto(h, noteId, true, 'photo-solo')
    // Signed out.
    expect((await h.t.fetch(photo(id))).status).toBe(404)
    // Bob is not in Alice's Solo group.
    expect((await h.asBob.fetch(photo(id))).status).toBe(404)
    expect((await h.asAlice.fetch(photo(id))).status).toBe(200)
    // Not an id, or no id.
    expect((await h.asAlice.fetch(photo('nope'))).status).toBe(404)
    expect((await h.asAlice.fetch('/notes/photo')).status).toBe(404)
    await h.asAlice.mutation(api.notes.remove, {
      groupSlug: 'photo-solo',
      noteId,
    })
    expect((await h.asAlice.fetch(photo(id))).status).toBe(404)
  })
})
