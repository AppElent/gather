// @vitest-environment jsdom
/**
 * A photo Drop aimed at Notes (APP-349): stored as a note's photo, and either
 * a new note holding it or the last line of the note picked.
 */
import { beforeEach, expect, test, vi } from 'vitest'
import { mount } from '../testing/dom'
import type { Drop } from './drop'
import { dropTargetById } from './dropTargets'
import { useDropCommit } from './useDropCommit'

const calls = vi.hoisted(() => [] as [string, unknown][])

vi.mock('convex/react', () => ({
  useConvex: () => ({}),
  useMutation:
    (name: string) =>
    async (args: unknown) => {
      calls.push([name, args])
      if (name === 'noteImages.generateUploadUrl') return 'https://upload'
      if (name === 'noteImages.createWithPhoto') return 'note-9'
      return 'id'
    },
}))
vi.mock('../convex/api', () => ({
  // Each function reference is its own name, so a call says what it was.
  api: new Proxy(
    {},
    {
      get: (_, module) =>
        new Proxy({}, { get: (__, fn) => `${String(module)}.${String(fn)}` }),
    },
  ),
}))
vi.mock('../photo/pickPhoto', () => ({
  preparePhoto: async (uri: string) => ({
    uri: `${uri}.prepared`,
    width: 2048,
    height: 1536,
  }),
  uploadPhoto: async () => 'storage-7',
}))
vi.mock('../ui/composer-drafts', () => ({ newSaveKey: () => 'save-key-1' }))
vi.mock('../prefs/localPreference', () => ({}))
vi.mock('../modules/baby/selectedChild', () => ({}))

const drop: Drop = { kind: 'image', uri: 'file:///shared.jpg', mimeType: 'image/jpeg' }
const group = { slug: 'home' } as Parameters<
  ReturnType<typeof useDropCommit>
>[0]['group']

let commit: ReturnType<typeof useDropCommit>
function Harness() {
  commit = useDropCommit()
  return null
}

beforeEach(() => {
  calls.length = 0
  mount(<Harness />)
})

test('a photo kept as a new note is that note’s photo', async () => {
  const result = await commit({ target: dropTargetById('note-new'), drop, group })
  expect(calls).toContainEqual([
    'noteImages.createWithPhoto',
    {
      groupSlug: 'home',
      title: '',
      storageId: 'storage-7',
      width: 2048,
      height: 1536,
      idempotencyKey: 'save-key-1',
    },
  ])
  expect(calls.map(([name]) => name)).not.toContain('notes.create')
  expect(result).toMatchObject({ ok: true })
})

test('a photo added to a note goes at its end, in the same write', async () => {
  await commit({
    target: dropTargetById('note-append'),
    drop,
    group,
    pick: { id: 'note-1', body: 'Packing', updatedAt: 5 },
  })
  expect(calls).toContainEqual([
    'noteImages.add',
    {
      groupSlug: 'home',
      noteId: 'note-1',
      storageId: 'storage-7',
      width: 2048,
      height: 1536,
      append: true,
    },
  ])
  expect(calls.map(([name]) => name)).not.toContain('notes.update')
})
