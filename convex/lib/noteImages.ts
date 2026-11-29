/**
 * The rules of a note's photos (APP-349), shared by `noteImages.ts` and
 * `notes.ts`: which file a row may take, and when a row and its file go.
 */
import { noteImageIds } from '@gather/core/note-markdown'
import { NOTE_MAX_PHOTOS } from '@gather/core/notes'
import { noteRefusal } from '@gather/core/refusals'
import { ConvexError } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { deleteStoredFile } from './storedFiles'

/**
 * The row for an uploaded file. The file must be one nothing holds yet: an id
 * is handed back by every read, and taking one some other row holds would let
 * deleting this photo destroy that one's.
 */
export async function insertImage(
  ctx: MutationCtx,
  note: Doc<'notes'>,
  user: Id<'users'>,
  photo: { storageId: Id<'_storage'>; width: number; height: number },
) {
  if (!(await ctx.db.system.get(photo.storageId)))
    throw new ConvexError('Photo not found')
  const held = await ctx.db
    .query('noteImages')
    .withIndex('by_storageId', (q) => q.eq('storageId', photo.storageId))
    .first()
  if (held) throw new ConvexError('Photo not found')
  const count = (
    await ctx.db
      .query('noteImages')
      .withIndex('by_note', (q) => q.eq('noteId', note._id))
      .take(NOTE_MAX_PHOTOS)
  ).length
  if (count >= NOTE_MAX_PHOTOS)
    throw new ConvexError(noteRefusal('too-many-photos'))
  if (
    !Number.isFinite(photo.width) ||
    !Number.isFinite(photo.height) ||
    photo.width <= 0 ||
    photo.height <= 0
  )
    throw new ConvexError('Photo not found')
  return await ctx.db.insert('noteImages', {
    groupId: note.groupId,
    noteId: note._id,
    storageId: photo.storageId,
    width: Math.round(photo.width),
    height: Math.round(photo.height),
    createdBy: user,
  })
}

/**
 * After a save of `note`'s body from `before` to `after`: the photos whose
 * line it took out are deleted, row and file. Only lines it took out: a photo
 * added since the editor's last save has no line yet and is kept.
 */
export async function releaseUnreferenced(
  ctx: MutationCtx,
  note: Doc<'notes'>,
  before: string,
  after: string,
) {
  const kept = new Set(noteImageIds(after))
  for (const raw of noteImageIds(before)) {
    if (kept.has(raw)) continue
    const id = ctx.db.normalizeId('noteImages', raw)
    const row = id ? await ctx.db.get(id) : null
    // A line can name any id; only this note's own photos are its to delete.
    if (!row || row.noteId !== note._id) continue
    await ctx.db.delete(row._id)
    await deleteStoredFile(ctx, row.storageId)
  }
}

/**
 * Deletes a destroyed note's photos, and schedules their files' release, as
 * the Group cascade does, so a page of notes stays inside one transaction.
 */
export async function destroyNoteImages(
  ctx: MutationCtx,
  noteId: Id<'notes'>,
): Promise<Id<'_storage'>[]> {
  const rows = await ctx.db
    .query('noteImages')
    .withIndex('by_note', (q) => q.eq('noteId', noteId))
    .collect()
  for (const row of rows) await ctx.db.delete(row._id)
  return rows.map((row) => row.storageId)
}

/** Lets the files of destroyed notes go, after the rows that held them. */
export async function releaseFilesLater(
  ctx: MutationCtx,
  storageIds: Id<'_storage'>[],
) {
  if (storageIds.length === 0) return
  await ctx.scheduler.runAfter(0, internal.cascade.releaseFiles, {
    storageIds,
  })
}
