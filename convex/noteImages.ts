/**
 * Photos in a note (APP-349), under the stored-files contract.
 *
 * A photo is prepared on the phone (`notePhoto`), uploaded, and only then
 * becomes a row here, with the note it belongs to. The note's body shows it
 * as a line of its own, `![caption](note-image:<id>)`. `add` writes the row
 * and, for a Drop, that line too; the editor puts the line where the cursor is
 * and saves the body as any edit.
 *
 * A photo is private to its Group (stored-files contract, "Private files"):
 * `list` answers this deployment's `/notes/photo` route, which hands the file
 * only to a signed-in Member of the photo's Group (`fileOf`), never a
 * `getUrl` address that works for whoever holds it.
 *
 * A photo lives as long as its line: `notes.update` deletes the rows whose
 * line a save took out (`releaseUnreferenced`), and destroying a note deletes
 * every row it has (`destroyNoteImages`). A note in Recently deleted keeps its
 * photos, so restoring it brings them back.
 */
import { noteImageLine } from '@gather/core/note-markdown'
import { NOTE_MAX_PHOTOS } from '@gather/core/notes'
import { ConvexError, v } from 'convex/values'
import { internalQuery, mutation, query } from './_generated/server'
import {
  findInGroup,
  getMembership,
  requireGroupBySlug,
  requireInGroup,
} from './lib/groupAccess'
import { createOnce, idempotencyKeyValidator } from './lib/idempotency'
import { insertImage } from './lib/noteImages'
import { insertNote, patchNote } from './lib/noteSearch'
import { getCurrentUser } from './lib/sharing'
import { signedInUploadUrl } from './lib/storedFiles'

export const generateUploadUrl = mutation({
  args: {},
  handler: signedInUploadUrl,
})

/** Where a photo is fetched, with the caller's token, from `/notes/photo`. */
export function notePhotoUrl(id: string) {
  return `${process.env.CONVEX_SITE_URL ?? ''}/notes/photo?id=${id}`
}

const imageOutput = v.object({
  _id: v.id('noteImages'),
  /** Null when the file is gone. Answers only with the caller's token. */
  url: v.union(v.string(), v.null()),
  width: v.number(),
  height: v.number(),
})

/**
 * A note's photos, with their addresses. Empty when the note is not in the
 * addressed Group or is deleted, as `notes.get` answers null. `noteId` is a
 * route segment, so any text is accepted.
 */
export const list = query({
  args: { groupSlug: v.string(), noteId: v.string() },
  returns: v.array(imageOutput),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId('notes', args.noteId)
    if (!id) {
      await requireGroupBySlug(ctx, args.groupSlug)
      return []
    }
    const found = await findInGroup(ctx, args.groupSlug, id)
    if (!found || found.doc.deletedAt !== undefined) return []
    const rows = await ctx.db
      .query('noteImages')
      .withIndex('by_note', (q) => q.eq('noteId', id))
      .take(NOTE_MAX_PHOTOS * 2)
    return await Promise.all(
      rows.map(async (row) => ({
        _id: row._id,
        url: (await ctx.db.system.get(row.storageId))
          ? notePhotoUrl(row._id)
          : null,
        width: row.width,
        height: row.height,
      })),
    )
  },
})

const photoArgs = {
  storageId: v.id('_storage'),
  width: v.number(),
  height: v.number(),
}

/** The body with a photo's line at its end, as a Drop is appended. */
function appended(body: string, line: string) {
  return body.trim() === '' ? line : `${body.trimEnd()}\n${line}`
}

/**
 * Adds an uploaded photo to a note. `append` also puts its line at the end of
 * the body, in the same write, for a Drop (APP-349): an append has nothing to
 * choose between, so it needs no base version. Without it the caller puts the
 * line where the cursor is and saves the body itself.
 */
export const add = mutation({
  args: {
    groupSlug: v.string(),
    noteId: v.id('notes'),
    ...photoArgs,
    append: v.optional(v.boolean()),
  },
  returns: v.id('noteImages'),
  handler: async (ctx, args) => {
    const { doc, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.noteId,
      'Note not found',
    )
    if (doc.deletedAt !== undefined) throw new ConvexError('Note not found')
    const id = await insertImage(ctx, doc, user._id, args)
    if (args.append) {
      await patchNote(ctx, doc, {
        body: appended(doc.body, noteImageLine(id)),
        updatedBy: user._id,
        updatedAt: Math.max(Date.now(), doc.updatedAt + 1),
      })
    }
    return id
  },
})

/** A new note holding one photo: a photo Drop's "New note" (APP-349). */
export const createWithPhoto = mutation({
  args: {
    groupSlug: v.string(),
    title: v.string(),
    ...photoArgs,
    idempotencyKey: idempotencyKeyValidator,
  },
  returns: v.id('notes'),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    return await createOnce(
      ctx,
      user._id,
      'notes',
      args.idempotencyKey,
      async () => {
        const noteId = await insertNote(ctx, {
          groupId: group._id,
          title: args.title,
          body: '',
          pinned: false,
          createdBy: user._id,
          updatedAt: Date.now(),
        })
        const note = await ctx.db.get(noteId)
        if (!note) throw new ConvexError('Note not found')
        const id = await insertImage(ctx, note, user._id, args)
        await patchNote(ctx, note, { body: noteImageLine(id) })
        return noteId
      },
    )
  },
})

/**
 * The file behind `/notes/photo?id=`: only for a signed-in Member of the
 * photo's Group, and only while its note is not in Recently deleted. Every
 * other answer is null, so the route says the same "not found" to all.
 */
export const fileOf = internalQuery({
  args: { imageId: v.string() },
  returns: v.union(v.id('_storage'), v.null()),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId('noteImages', args.imageId)
    if (!id) return null
    const user = await getCurrentUser(ctx)
    if (!user) return null
    const row = await ctx.db.get(id)
    if (!row || !(await getMembership(ctx, row.groupId, user._id))) return null
    const note = await ctx.db.get(row.noteId)
    if (!note || note.deletedAt !== undefined) return null
    return row.storageId
  },
})
