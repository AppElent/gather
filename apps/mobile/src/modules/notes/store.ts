import { useMutation } from 'convex/react'
import { useEffect, useMemo } from 'react'
import { api, type Id } from '../../convex/api'
import { usePaginatedQuery, useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { newSaveKey } from '../../ui/composer-drafts'

export interface Note {
  id: string
  title: string
  body: string
  pinned: boolean
  updatedAt: number
  /** The last editor's name; null when that account no longer exists. */
  updatedByName: string | null
  updatedByMe: boolean
}

const PAGE = 50

function toNote({
  _id,
  ...note
}: Omit<Note, 'id'> & { _id: Id<'notes'> }): Note {
  return { id: _id, ...note }
}

/**
 * The Current Group's notes as the list shows them, each half most recently
 * changed first: every pinned note, and the rest a page at a time. A page stops
 * at a number of bytes (APP-805), so the pinned notes can take several, and a
 * page of the rest can be empty with more after it.
 */
export function useNotesList() {
  const { group } = useGroup()
  const pinned = usePaginatedQuery(
    api.notes.listPage,
    { groupSlug: group.slug, pinnedOnly: true },
    { initialNumItems: PAGE },
  )
  const morePinned = pinned.status === 'CanLoadMore'
  const loadPinned = pinned.loadMore
  useEffect(() => {
    if (morePinned) loadPinned(PAGE)
  }, [morePinned, loadPinned])
  const { results, status, loadMore } = usePaginatedQuery(
    api.notes.listPage,
    { groupSlug: group.slug, unpinnedOnly: true },
    { initialNumItems: PAGE },
  )
  const restEmpty = results.length === 0 && status === 'CanLoadMore'
  useEffect(() => {
    if (restEmpty) loadMore(PAGE)
  }, [restEmpty, loadMore])
  // Nothing to show is only "no notes" once both halves have been looked through.
  const searching =
    pinned.results.length + results.length === 0 &&
    !(pinned.status === 'Exhausted' && status === 'Exhausted')
  return {
    loading:
      pinned.status === 'LoadingFirstPage' ||
      status === 'LoadingFirstPage' ||
      searching,
    pinned: pinned.results.map(toNote),
    rest: results.map(toNote),
    hasMore: status === 'CanLoadMore' || status === 'LoadingMore',
    loadingMore: status === 'LoadingMore',
    loadMore: () => loadMore(PAGE),
  }
}

/** A note in Recently deleted (APP-346). */
export interface DeletedNote {
  id: string
  title: string
  deletedAt: number
  /** Who deleted it; null when that account no longer exists. */
  deletedByName: string | null
  deletedByMe: boolean
}

/**
 * The Current Group's Recently deleted, most recently deleted first;
 * undefined while it loads. `more` says there are others behind these.
 */
export function useDeletedNotes():
  | { notes: DeletedNote[]; more: boolean }
  | undefined {
  const { group } = useGroup()
  const deleted = useQuery(api.notes.listDeleted, { groupSlug: group.slug })
  return (
    deleted && {
      notes: deleted.notes.map(({ _id, ...note }) => ({ id: _id, ...note })),
      more: deleted.more,
    }
  )
}

/** One note; undefined while it loads, null when the Group has no such note. */
export function useNote(noteId: string): Note | null | undefined {
  const { group } = useGroup()
  const note = useQuery(api.notes.get, { groupSlug: group.slug, noteId })
  return note && toNote(note)
}

/** A photo in a note (APP-349), as its line shows it. */
export interface NoteImage {
  id: string
  /** Null when the file is gone. */
  url: string | null
  width: number
  height: number
}

/** A note's photos by id; undefined while they load. */
export function useNoteImages(
  noteId: string,
): ReadonlyMap<string, NoteImage> | undefined {
  const { group } = useGroup()
  const images = useQuery(api.noteImages.list, {
    groupSlug: group.slug,
    noteId,
  })
  return useMemo(
    () =>
      images &&
      new Map(images.map(({ _id, ...image }) => [_id, { id: _id, ...image }])),
    [images],
  )
}

export function useNoteActions() {
  const { group } = useGroup()
  const groupSlug = group.slug
  const create = useMutation(api.notes.create)
  const update = useMutation(api.notes.update)
  const remove = useMutation(api.notes.remove)
  const restore = useMutation(api.notes.restore)
  const destroy = useMutation(api.notes.deleteForGood)
  const empty = useMutation(api.notes.emptyDeleted)
  const photoUploadUrl = useMutation(api.noteImages.generateUploadUrl)
  const addImage = useMutation(api.noteImages.add)

  return {
    /**
     * A note from the composer (APP-588). `saveKey` is the draft's: a retry,
     * or a second Return, answers with the note already made.
     */
    addComposedNote: (
      note: { title: string; body: string; pinned: boolean },
      saveKey: string,
    ) =>
      create({
        groupSlug,
        title: note.title,
        body: note.body,
        // Sent only when set: a backend from before APP-588 refuses the field,
        // and an unpinned note is its default.
        ...(note.pinned ? { pinned: true } : {}),
        idempotencyKey: saveKey,
      }),
    /**
     * `baseUpdatedAt` is the version the edit started from (APP-347): when
     * another Member saved since, nothing is written and the answer is
     * `conflict`, with their version. So is this person's own save from
     * another device (APP-996). The screen's own overlapping saves meet each
     * other too, and the screen sends again from its own answered version:
     * answers come in the order sent, and it changed nothing else.
     */
    editNote: (
      id: string,
      patch: { title?: string; body?: string },
      baseUpdatedAt: number,
    ) =>
      update({
        noteId: id as Id<'notes'>,
        groupSlug,
        ...patch,
        baseUpdatedAt,
        checkOwnEdits: true,
      }),
    /** A copy of this person's text, as a note of its own. */
    copyNote: (note: { title: string; body: string }) =>
      create({
        groupSlug,
        title: note.title,
        body: note.body,
        idempotencyKey: newSaveKey(),
      }),
    togglePin: (note: Note) =>
      update({
        noteId: note.id as Id<'notes'>,
        groupSlug,
        pinned: !note.pinned,
      }),
    /** Into Recently deleted (APP-346), where it can be restored for 30 days. */
    deleteNote: (id: string) =>
      remove({ noteId: id as Id<'notes'>, groupSlug }),
    restoreNote: (id: string) =>
      restore({ noteId: id as Id<'notes'>, groupSlug }),
    deleteForGood: (id: string) =>
      destroy({ noteId: id as Id<'notes'>, groupSlug }),
    emptyDeleted: () => empty({ groupSlug }),
    /** The upload door for a note's photo (APP-349). */
    photoUploadUrl: () => photoUploadUrl({}),
    /**
     * An uploaded photo, as a row of this note. Its line is the editor's to
     * place and save, so nothing is appended here.
     */
    addPhoto: (
      id: string,
      photo: { storageId: string; width: number; height: number },
    ) =>
      addImage({
        groupSlug,
        noteId: id as Id<'notes'>,
        storageId: photo.storageId as Id<'_storage'>,
        width: photo.width,
        height: photo.height,
      }),
  }
}
