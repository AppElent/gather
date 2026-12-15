/**
 * Every note write keeps `searchText` in step with title and body (APP-701).
 * The field is optional in the schema, so the compiler cannot say who forgets
 * it: each path is run here, and a new one around `lib/noteSearch.ts` fails
 * the last test.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import migrations from '@convex-dev/migrations/test'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice as asAlice,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { applySample, ensureSeedUser } from './lib/seed/apply'

const SLUG = 'note-writes'

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      clerkId: asAlice.subject,
      name: asAlice.name,
      email: asAlice.email,
    })
    const groupId = await seedGroup(ctx, { name: 'Home', slug: SLUG })
    await seedMember(ctx, groupId, userId, 'admin')
    return { userId, groupId }
  })
  const stored = async (id: Id<'notes'>) =>
    (await t.run((ctx) => ctx.db.get(id)))?.searchText
  return { t, me: t.withIdentity(asAlice), stored, ...ids }
}

describe('a note write sets searchText', () => {
  test('notes.create, which MCP create_note and a Drop call too', async () => {
    const { me, stored } = await seed()
    const id = await me.mutation(api.notes.create, {
      groupSlug: SLUG,
      title: 'Wifi',
      body: 'hunter2',
      idempotencyKey: '6f1f2a44-7c0a-4a53-9a3e-0d5c0e0a7011',
    })
    expect(await stored(id)).toBe('Wifi\nhunter2')
  })

  test.each([
    [{ title: 'Router' }, 'Router\nhunter2'],
    [{ body: 'changed' }, 'Wifi\nchanged'],
    [{ title: 'Router', body: '' }, 'Router\n'],
    [{ pinned: true }, 'Wifi\nhunter2'],
  ])('notes.update with %j', async (patch, expected) => {
    const { me, stored } = await seed()
    const noteId = await me.mutation(api.notes.create, {
      groupSlug: SLUG,
      title: 'Wifi',
      body: 'hunter2',
    })
    await me.mutation(api.notes.update, { groupSlug: SLUG, noteId, ...patch })
    expect(await stored(noteId)).toBe(expected)
  })

  test('notes.update on a note the backfill has not reached', async () => {
    const { t, me, stored, groupId, userId } = await seed()
    const noteId = await t.run((ctx) =>
      ctx.db.insert('notes', {
        groupId,
        title: 'Wifi',
        body: 'hunter2',
        createdBy: userId,
        updatedAt: 1,
      }),
    )
    await me.mutation(api.notes.update, {
      groupSlug: SLUG,
      noteId,
      body: 'changed',
    })
    expect(await stored(noteId)).toBe('Wifi\nchanged')
  })

  test('the Sample household', async () => {
    const t = testConvex()
    const notes = await t.run(async (ctx) => {
      const owner = await ensureSeedUser(ctx, 'clerk_o', 'Owner', 'o@example.test')
      await applySample(ctx, owner, Date.now())
      return await ctx.db.query('notes').collect()
    })
    expect(notes.length).toBeGreaterThan(0)
    for (const note of notes)
      expect(note.searchText).toBe(`${note.title}\n${note.body}`)
  })

  test('only lib/noteSearch.ts and the backfill write a note', () => {
    const root = path.dirname(new URL(import.meta.url).pathname)
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory())
          return entry.name === '_generated' ? [] : sources(full)
        return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
          ? [full]
          : []
      })
    // An insert names the table; a patch or replace names the note's id, which
    // every caller calls a note (`args.noteId`, `note._id`), or follows a
    // `requireInGroup` on one. An id under another name is not seen.
    const write =
      /\.insert\(\s*['"]notes['"]|\.(patch|replace)\(\s*(['"]notes['"]|[\w.!]*note(Id)?\b)|requireInGroup[\s\S]*args\.noteId[\s\S]*\.(patch|replace)\(/i
    const writers = sources(root)
      .filter((file) => write.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file))
    expect(writers.sort()).toEqual(['lib/noteSearch.ts', 'migrations.ts'])
  })
})

test('the deprecated notes.list does not answer searchText', async () => {
  const { me } = await seed()
  await me.mutation(api.notes.create, { groupSlug: SLUG, title: 'a', body: 'b' })
  const [note] = await me.query(api.notes.list, { groupSlug: SLUG })
  expect(note).toMatchObject({ title: 'a', body: 'b' })
  expect(note).not.toHaveProperty('searchText')
})

describe('migrations:backfillNoteSearchText', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function legacyNotes(count: number) {
    const seeded = await seed()
    await seeded.t.run(async (ctx) => {
      for (let index = 0; index < count; index += 1)
        await ctx.db.insert('notes', {
          groupId: seeded.groupId,
          title: `Note ${index}`,
          body: `Body ${index}`,
          createdBy: seeded.userId,
          updatedAt: index,
        })
    })
    const all = () => seeded.t.run((ctx) => ctx.db.query('notes').collect())
    return { t: seeded.t, all }
  }

  test('resumes across batches, repairs stale text and skips completed work', async () => {
    const { t, all } = await legacyNotes(12)
    migrations.register(t)
    await t.run(async (ctx) => {
      const first = await ctx.db.query('notes').first()
      if (first) await ctx.db.patch(first._id, { searchText: 'stale' })
    })
    const before = await all()
    const { runAll, status, noteSearchReport } = internal.migrations
    expect(await t.query(noteSearchReport, { cursor: null })).toEqual({
      missing: 12,
      unfillable: [],
      cursor: null,
    })
    expect(await all()).toEqual(before)
    await t.mutation(runAll, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const once = await all()
    expect(once).toEqual(
      before.map((note) => ({
        ...note,
        searchText: `${note.title}\n${note.body}`,
      })),
    )
    expect(await t.query(status, {})).toMatchObject([
      { state: 'success', isDone: true, processed: 12 },
    ])
    await t.mutation(runAll, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all()).toEqual(once)
    expect(await t.query(noteSearchReport, { cursor: null })).toEqual({
      missing: 0,
      unfillable: [],
      cursor: null,
    })
  })
})
