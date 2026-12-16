/**
 * Every note write keeps `searchText` in step with title and body (APP-701).
 * The schema requires the field on an insert, but the compiler cannot say who
 * patches a note and leaves it stale: each path is run here, and a new one
 * around `lib/noteSearch.ts` fails the last test.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  alice as asAlice,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api } from './_generated/api'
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

  test('only lib/noteSearch.ts writes a note', () => {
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
    expect(writers.sort()).toEqual(['lib/noteSearch.ts'])
  })
})

test('the deprecated notes.list does not answer searchText', async () => {
  const { me } = await seed()
  await me.mutation(api.notes.create, { groupSlug: SLUG, title: 'a', body: 'b' })
  const [note] = await me.query(api.notes.list, { groupSlug: SLUG })
  expect(note).toMatchObject({ title: 'a', body: 'b' })
  expect(note).not.toHaveProperty('searchText')
})
