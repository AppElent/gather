// @vitest-environment jsdom
/**
 * Adding a photo to a note (APP-349): picked, uploaded, a row of the note,
 * and only then a line of the body where the cursor was. A refusal is said,
 * and nothing goes in the body.
 */
import { noteRefusal } from '@gather/core/refusals'
import { ConvexError } from 'convex/values'
import { act } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount, settle } from '../../testing/dom'
import type { NoteEditor } from './NoteBody'
import { useNotePhotos } from './NotePhotos'

const state = vi.hoisted(() => ({
  picked: null as unknown,
  added: [] as unknown[],
  addFails: null as unknown,
  alerts: [] as string[],
  reported: [] as unknown[],
  images: new Map<string, unknown>(),
}))

vi.mock('react-native', () => ({
  Pressable: () => null,
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: () => null,
  View: () => null,
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0 }),
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('../../ui/modal', () => ({ Modal: () => null }))
vi.mock('../../theme/palette', () => ({ NEUTRALS: { dark: {} } }))
vi.mock('../../theme/tokens', () => ({
  TYPE: new Proxy({}, { get: () => ({}) }),
}))
vi.mock('../../convex/ClerkConvexAuth', () => ({
  useConvexToken: () => 'token-1',
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: { itemSaved: () => {}, actionFailed: () => {}, selectionChanged: () => {} },
}))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: () => {},
}))
vi.mock('../../i18n', async () => {
  const { en: t } = await import('../../i18n/messages/en')
  return { useI18n: () => ({ t, locale: 'en' }) }
})
vi.mock('../../observability/native-presentation', () => ({
  showAlert: (message: string) => state.alerts.push(message),
}))
vi.mock('../../observability/report', () => ({
  reportError: (error: unknown) => state.reported.push(error),
}))
vi.mock('../../photo/pickPhoto', () => ({
  pickPhoto: async () => state.picked,
  uploadPhoto: async () => 'storage-1',
}))
vi.mock('./store', () => ({
  useNoteImages: () => state.images,
  useNoteActions: () => ({
    photoUploadUrl: async () => 'https://upload',
    addPhoto: async (noteId: string, photo: unknown) => {
      if (state.addFails) throw state.addFails
      state.added.push([noteId, photo])
      return 'img-1'
    },
  }),
}))

const inserted: [number, string][] = []
const editor = {
  caretLine: () => 2,
  done: () => {},
  insertImage: (line: number, id: string) => inserted.push([line, id]),
  removeImage: () => {},
} as unknown as NoteEditor

let photos: ReturnType<typeof useNotePhotos>
function Harness() {
  photos = useNotePhotos('n1', editor)
  return null
}

beforeEach(() => {
  state.picked = { uri: 'file:///a.jpg', width: 2048, height: 1536 }
  state.added.length = 0
  state.addFails = null
  state.alerts.length = 0
  state.reported.length = 0
  inserted.length = 0
})

test('a picked photo is uploaded, added to the note, and put after the cursor’s line', async () => {
  mount(<Harness />)
  await act(() => photos.add('library'))
  expect(state.added).toEqual([
    ['n1', { storageId: 'storage-1', width: 2048, height: 1536 }],
  ])
  expect(inserted).toEqual([[2, 'img-1']])
  // The local file shows until the note's own address loads.
  expect(photos.photos.sourceOf('img-1')?.uri).toBe('file:///a.jpg')
  expect(photos.photos.pending).toBeNull()
})

test('a cancelled pick does nothing; a refused permission says what it needs', async () => {
  mount(<Harness />)
  state.picked = null
  await act(() => photos.add('camera'))
  state.picked = 'denied'
  await act(() => photos.add('camera'))
  expect(state.added).toEqual([])
  expect(inserted).toEqual([])
  expect(state.alerts).toEqual([en.notes.photos.denied])
})

test('a full note says why, and the body is left alone', async () => {
  mount(<Harness />)
  state.addFails = new ConvexError(noteRefusal('too-many-photos'))
  await act(() => photos.add('library'))
  await settle()
  expect(inserted).toEqual([])
  expect(state.alerts).toEqual([en.notes.refusals['notes:too-many-photos']])
  expect(state.reported).toEqual([])
})

test('any other failure is reported and said plainly', async () => {
  mount(<Harness />)
  state.addFails = new Error('offline')
  await act(() => photos.add('library'))
  expect(state.alerts).toEqual([en.notes.photos.failed])
  expect(state.reported).toHaveLength(1)
})

test('a photo of the note is asked for with the token, and kept by its id', () => {
  state.images = new Map([
    ['img-9', { url: 'https://site/notes/photo?id=img-9', width: 4, height: 3 }],
  ])
  mount(<Harness />)
  expect(photos.photos.sourceOf('img-9')).toEqual({
    uri: 'https://site/notes/photo?id=img-9',
    width: 4,
    height: 3,
    headers: { Authorization: 'Bearer token-1' },
    cacheKey: 'note-image:img-9',
  })
  state.images = new Map()
})
