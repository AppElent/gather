import { NOTE_KEEP_MS } from '@gather/core/notes'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, getDocumentSize, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  internalMutation,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server'
import { isConnectedApp, rejectConnectedApps } from './lib/connectedApps'
import { findInGroup, requireGroupBySlug, requireInGroup } from './lib/groupAccess'
import { createOnce, idempotencyKeyValidator } from './lib/idempotency'
import {
  destroyNoteImages,
  releaseFilesLater,
  releaseUnreferenced,
} from './lib/noteImages'
import {
  findNotes,
  insertNote,
  noteExcerpt,
  patchNote,
  takeNotes,
} from './lib/noteSearch'

/** How many notes the Drop picker offers before anything is typed. */
const PICKER_NOTES = 50

/**
 * The bytes one read of whole notes takes (APP-805), and at most one note more,
 * so a Group full of the longest notes stays inside a query's 16 MiB.
 */
const READ_BYTES = 8 * 1024 * 1024

const noteOutput = v.object({
  _id: v.id('notes'),
  title: v.string(),
  body: v.string(),
  pinned: v.boolean(),
  updatedAt: v.number(),
  /** The last editor's name; null when that account no longer exists. */
  updatedByName: v.union(v.string(), v.null()),
  updatedByMe: v.boolean(),
})

/** A note shows who last touched it, by name — never the id. */
function withEditors(ctx: QueryCtx, me: Id<'users'>) {
  const names = new Map<Id<'users'>, Promise<string | null>>()
  const nameOf = (id: Id<'users'>) => {
    const known = names.get(id)
    if (known) return known
    const name = ctx.db.get(id).then((user) => user?.name ?? null)
    names.set(id, name)
    return name
  }
  return async (note: Doc<'notes'>) => {
    const editor = note.updatedBy ?? note.createdBy
    return {
      _id: note._id,
      title: note.title,
      body: note.body,
      pinned: note.pinned ?? false,
      updatedAt: note.updatedAt,
      updatedByName: await nameOf(editor),
      updatedByMe: editor === me,
    }
  }
}

/**
 * A Group's notes, most recently changed first, deleted ones among them: read
 * it through `takeNotes` with `live`, which counts the deleted notes' bytes
 * against the bound while it leaves them out (APP-346).
 */
function newestNotes(ctx: QueryCtx, groupId: Id<'groups'>) {
  return ctx.db
    .query('notes')
    .withIndex('by_group_and_updatedAt', (q) => q.eq('groupId', groupId))
    .order('desc')
}

/**
 * A Group's pinned notes that are not deleted, most recently changed first
 * (APP-761): the index holds only those, so no other note is read.
 */
function pinnedNotes(ctx: QueryCtx, groupId: Id<'groups'>) {
  return ctx.db
    .query('notes')
    .withIndex('by_group_and_pinned_and_deletedAt_and_updatedAt', (q) =>
      q.eq('groupId', groupId).eq('pinned', true).eq('deletedAt', undefined),
    )
    .order('desc')
}

/**
 * A Group's deleted notes, most recently deleted first (APP-346); `before`
 * keeps those deleted earlier than it. Every deletion time is after 0, and a
 * note that is not deleted has none, which the index sorts before every number.
 */
function deletedNotes(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  before = Number.POSITIVE_INFINITY,
) {
  return ctx.db
    .query('notes')
    .withIndex('by_group_and_deletedAt', (q) =>
      q.eq('groupId', groupId).gt('deletedAt', 0).lt('deletedAt', before),
    )
    .order('desc')
}

/**
 * A deleted note in the addressed Group, or the same refusal as for a note
 * that is not there: a note that is not deleted cannot be destroyed from
 * Recently deleted, and one already purged is gone.
 */
async function requireDeleted(
  ctx: QueryCtx,
  groupSlug: string,
  noteId: Id<'notes'>,
) {
  const found = await requireInGroup(ctx, groupSlug, noteId, 'Note not found')
  if (found.doc.deletedAt === undefined)
    throw new ConvexError('Note not found')
  return found
}

/**
 * Deletes a note for good, with its photos (APP-349), and answers the files
 * they held, for the caller to release once its page is done. Every path that
 * destroys a note but the Group cascade comes here: deleting it for good,
 * emptying Recently deleted, and the daily purge.
 */
async function destroyNote(ctx: MutationCtx, note: Doc<'notes'>) {
  const files = await destroyNoteImages(ctx, note._id)
  await ctx.db.delete(note._id)
  return files
}

/** The most Recently deleted lists, and the most one Empty step destroys. */
const DELETED_PAGE = 200

/**
 * @deprecated Reads every note, up to `READ_BYTES` of the newest (APP-805). Kept
 * because installed phone builds from before APP-700 call it; nothing in this
 * repository does. Retire it once no supported build predates `listPage`.
 */
export const list = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const notes = await takeNotes(newestNotes(ctx, group._id), {
      live: true,
      bytes: READ_BYTES,
    })
    // A note shows who last touched it, by name — never the id.
    const names = new Map<Id<'users'>, string | null>()
    const nameOf = async (id: Id<'users'>) => {
      if (!names.has(id)) names.set(id, (await ctx.db.get(id))?.name ?? null)
      return names.get(id) ?? null
    }
    return await Promise.all(
      // `searchText` repeats title and body; those phones never read it.
      notes.map(async ({ searchText: _, ...note }) => {
        const editor = note.updatedBy ?? note.createdBy
        return {
          ...note,
          updatedByName: await nameOf(editor),
          updatedByMe: editor === user._id,
        }
      }),
    )
  },
})

/**
 * One page of a Group's notes, most recently changed first. `unpinnedOnly`
 * leaves out the pinned notes, so a page is full without them; `pinnedOnly`
 * answers those alone, read through their own index (APP-761). A page also
 * ends at `READ_BYTES` of the notes looked at, so it can be short, or empty,
 * and not be the last.
 */
export const listPage = query({
  args: {
    groupSlug: v.string(),
    unpinnedOnly: v.optional(v.boolean()),
    pinnedOnly: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(noteOutput),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(
      v.union(
        v.literal('SplitRecommended'),
        v.literal('SplitRequired'),
        v.null(),
      ),
    ),
  }),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    // `maximumBytesRead` counts the deleted notes the filter skips.
    const newest = newestNotes(ctx, group._id).filter((q) =>
      q.eq(q.field('deletedAt'), undefined),
    )
    const result = await (args.pinnedOnly
      ? pinnedNotes(ctx, group._id)
      : args.unpinnedOnly
        ? newest.filter((q) => q.neq(q.field('pinned'), true))
        : newest
    ).paginate({ ...args.paginationOpts, maximumBytesRead: READ_BYTES })
    return {
      ...result,
      page: await Promise.all(result.page.map(withEditors(ctx, user._id))),
    }
  },
})

/**
 * A Group's pinned notes, most recently changed first, up to `READ_BYTES` of
 * them (APP-805). It reads only the pinned notes (APP-761), so an old pinned
 * note is answered however many notes were changed since.
 *
 * @deprecated Installed phone builds from before APP-805 call it; nothing in
 * this repository does, because `listPage`'s `pinnedOnly` pages past the
 * bound. Retire it once no supported build predates `pinnedOnly`.
 */
export const listPinned = query({
  args: { groupSlug: v.string() },
  returns: v.array(noteOutput),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const notes = await takeNotes(pinnedNotes(ctx, group._id), {
      bytes: READ_BYTES,
    })
    return await Promise.all(notes.map(withEditors(ctx, user._id)))
  },
})

/**
 * One note, or null when it is not in the addressed Group or is gone: a screen
 * still open on a note somebody deletes must not throw. `noteId` is a route
 * segment, so any text is accepted.
 */
export const get = query({
  args: { groupSlug: v.string(), noteId: v.string() },
  returns: v.union(noteOutput, v.null()),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId('notes', args.noteId)
    if (!id) {
      await requireGroupBySlug(ctx, args.groupSlug)
      return null
    }
    const found = await findInGroup(ctx, args.groupSlug, id)
    // A deleted note is in Recently deleted only (APP-346).
    if (!found || found.doc.deletedAt !== undefined) return null
    return await withEditors(ctx, found.user._id)(found.doc)
  },
})

/**
 * The notes a Drop can be added to before anything is typed: the most recently
 * changed ones. `searchNotes` finds the rest.
 */
export const picker = query({
  args: { groupSlug: v.string() },
  returns: v.array(
    v.object({
      _id: v.id('notes'),
      title: v.string(),
      body: v.string(),
      // The version `body` is, so an append can send it as its base (APP-999).
      updatedAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const notes = await takeNotes(newestNotes(ctx, group._id), {
      live: true,
      count: PICKER_NOTES,
      bytes: READ_BYTES,
    })
    return notes.map(({ _id, title, body, updatedAt }) => ({
      _id,
      title,
      body,
      updatedAt,
    }))
  },
})

/**
 * The addressed Group's notes that match a search, best first. `search.group`
 * answers the phone's search screen from the same `findNotes`.
 */
export const searchNotes = query({
  args: { groupSlug: v.string(), query: v.string() },
  returns: v.array(
    v.object({
      _id: v.id('notes'),
      title: v.string(),
      body: v.string(),
      excerpt: v.string(),
      pinned: v.boolean(),
      createdBy: v.id('users'),
      updatedAt: v.number(),
      updatedByName: v.union(v.string(), v.null()),
      updatedByMe: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const notes = await findNotes(ctx, group._id, args.query)
    const withEditor = withEditors(ctx, user._id)
    return await Promise.all(
      notes.map(async (note) => ({
        ...(await withEditor(note)),
        excerpt: noteExcerpt(note.body),
        createdBy: note.createdBy,
      })),
    )
  },
})

export const create = mutation({
  args: {
    groupSlug: v.string(),
    title: v.string(),
    body: v.string(),
    /** Set by the phone's composer Pin chip (APP-588); unpinned when left out. */
    pinned: v.optional(v.boolean()),
    idempotencyKey: idempotencyKeyValidator,
  },
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const now = Date.now()
    return await createOnce(ctx, user._id, 'notes', args.idempotencyKey, () =>
      insertNote(ctx, {
        groupId: group._id,
        title: args.title,
        body: args.body,
        pinned: args.pinned ?? false,
        createdBy: user._id,
        updatedAt: now,
      }),
    )
  },
})

/**
 * Changes a note's title, body or pin.
 *
 * `baseUpdatedAt` is the `updatedAt` the edit started from (APP-347). When
 * another Member has edited the note since, nothing is written and the answer
 * is `conflict`, with the note as it is now, so the editor can choose.
 *
 * Without `checkOwnEdits`, the caller's own later edits never conflict: a
 * screen's saves overlap while it types. With it (APP-996), the same person's
 * newer save conflicts too, so their phone and the web, or two tabs, warn each
 * other. A client sends it only when its own saves cannot trip it: the web
 * sends one save per note at a time from the version the last one answered,
 * and the phone sends again from its own answered version when an overlapping
 * save of its own is what it met. Nothing about the session is stored.
 * Left out, the last write wins, as before: installed phones from before
 * APP-347 send none (`docs/migrations/README.md`). The web's note editor and
 * MCP `update_note` send it (APP-994), and so does the phone's Drop append
 * (APP-999).
 */
export const update = mutation({
  args: {
    groupSlug: v.string(),
    noteId: v.id('notes'),
    title: v.optional(v.string()),
    body: v.optional(v.string()),
    pinned: v.optional(v.boolean()),
    baseUpdatedAt: v.optional(v.number()),
    checkOwnEdits: v.optional(v.boolean()),
  },
  returns: v.union(
    v.object({ status: v.literal('saved'), updatedAt: v.number() }),
    v.object({
      status: v.literal('conflict'),
      note: v.object({
        title: v.string(),
        body: v.string(),
        updatedAt: v.number(),
        updatedByName: v.union(v.string(), v.null()),
        /** The caller's own save, from another device or tab (APP-996). */
        updatedByMe: v.boolean(),
      }),
    }),
  ),
  handler: async (ctx, args) => {
    const { doc, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.noteId,
      'Note not found',
    )
    // A deleted note takes no edits until it is restored (APP-346).
    if (doc.deletedAt !== undefined) throw new ConvexError('Note not found')
    // Only a changed title or body is an edit (APP-789). Pinning is not: it
    // leaves the note's place in Recent and its "edited by" line alone.
    const edited =
      (args.title !== undefined && args.title !== doc.title) ||
      (args.body !== undefined && args.body !== doc.body)
    const editor = doc.updatedBy ?? doc.createdBy
    if (
      edited &&
      args.baseUpdatedAt !== undefined &&
      args.baseUpdatedAt !== doc.updatedAt &&
      (args.checkOwnEdits === true || editor !== user._id)
    ) {
      return {
        status: 'conflict' as const,
        note: {
          title: doc.title,
          body: doc.body,
          updatedAt: doc.updatedAt,
          updatedByName: (await ctx.db.get(editor))?.name ?? null,
          updatedByMe: editor === user._id,
        },
      }
    }
    // Always later than the version it replaces, so two edits in one
    // millisecond still read as two versions.
    const updatedAt = edited
      ? Math.max(Date.now(), doc.updatedAt + 1)
      : doc.updatedAt
    await patchNote(ctx, doc, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.body !== undefined ? { body: args.body } : {}),
      ...(args.pinned !== undefined ? { pinned: args.pinned } : {}),
      ...(edited ? { updatedBy: user._id, updatedAt } : {}),
    })
    // A photo whose line this save took out goes, row and file (APP-349).
    // Not for a connected app, which deletes nothing (docs/runbooks/mcp.md):
    // the photo stays until its line is back or the note is destroyed.
    if (
      args.body !== undefined &&
      args.body !== doc.body &&
      !(await isConnectedApp(ctx))
    )
      await releaseUnreferenced(ctx, doc, doc.body, args.body)
    return { status: 'saved' as const, updatedAt }
  },
})

/**
 * Deletes a note into Recently deleted (APP-346): it is hidden everywhere else,
 * any Member can restore it for 30 days, and the daily purge then destroys it.
 * Deleting it again changes nothing, so a second tap keeps its first time.
 * Installed phones from before APP-346 call this too, and get the same.
 */
export const remove = mutation({
  args: { groupSlug: v.string(), noteId: v.id('notes') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { doc, user } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.noteId,
      'Note not found',
    )
    if (doc.deletedAt !== undefined) return null
    await patchNote(ctx, doc, { deletedAt: Date.now(), deletedBy: user._id })
    return null
  },
})

/**
 * Recently deleted (APP-346): the Group's deleted notes, most recently deleted
 * first, with who deleted each, by name. Every Member sees the same list.
 * Bounded at `DELETED_PAGE` notes and `READ_BYTES`; `more` says there are
 * others behind them.
 */
export const listDeleted = query({
  args: { groupSlug: v.string() },
  returns: v.object({
    notes: v.array(
      v.object({
        _id: v.id('notes'),
        title: v.string(),
        deletedAt: v.number(),
        /** Null when that account no longer exists. */
        deletedByName: v.union(v.string(), v.null()),
        deletedByMe: v.boolean(),
      }),
    ),
    more: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const notes = await takeNotes(deletedNotes(ctx, group._id), {
      count: DELETED_PAGE + 1,
      bytes: READ_BYTES,
    })
    const shown = notes.slice(0, DELETED_PAGE)
    // The byte bound can end the read before the count does; then there may
    // be more as well.
    const bytes = notes.reduce((sum, note) => sum + getDocumentSize(note), 0)
    const more = notes.length > shown.length || bytes >= READ_BYTES
    const names = new Map<Id<'users'>, Promise<string | null>>()
    const nameOf = (id: Id<'users'>) => {
      let name = names.get(id)
      if (!name) {
        name = ctx.db.get(id).then((found) => found?.name ?? null)
        names.set(id, name)
      }
      return name
    }
    return {
      notes: await Promise.all(
        shown.map(async (note) => ({
          _id: note._id,
          title: note.title,
          deletedAt: note.deletedAt ?? 0,
          deletedByName: note.deletedBy ? await nameOf(note.deletedBy) : null,
          deletedByMe: note.deletedBy === user._id,
        })),
      ),
      more,
    }
  },
})

/** Puts a deleted note back where it was, as it was (APP-346). */
export const restore = mutation({
  args: { groupSlug: v.string(), noteId: v.id('notes') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { doc } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.noteId,
      'Note not found',
    )
    if (doc.deletedAt === undefined) return null
    await patchNote(ctx, doc, { deletedAt: undefined, deletedBy: undefined })
    return null
  },
})

/**
 * Deletes one note in Recently deleted for good (APP-346). In the app only: a
 * connected app may delete a note, which can be restored, but never destroy one.
 */
export const deleteForGood = mutation({
  args: { groupSlug: v.string(), noteId: v.id('notes') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const { doc } = await requireDeleted(ctx, args.groupSlug, args.noteId)
    await releaseFilesLater(ctx, await destroyNote(ctx, doc))
    return null
  },
})

/**
 * Empties Recently deleted (APP-346): every note deleted before now, for good.
 * A page at a time; a Group with more goes on in `emptyDeletedStep`. In the app
 * only, as `deleteForGood`.
 */
export const emptyDeleted = mutation({
  args: { groupSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    await emptyPage(ctx, group._id, Date.now() + 1)
    return null
  },
})

export const emptyDeletedStep = internalMutation({
  args: { groupId: v.id('groups'), before: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.groupId))) return null
    await emptyPage(ctx, args.groupId, args.before)
    return null
  },
})

/**
 * Destroys one page of a Group's notes deleted before `before`. Whether the
 * count or the bytes ended the page, the next step reads on, until one finds
 * nothing.
 */
async function emptyPage(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  before: number,
) {
  const page = await takeNotes(deletedNotes(ctx, groupId, before), {
    count: DELETED_PAGE,
    bytes: READ_BYTES,
  })
  const files: Id<'_storage'>[] = []
  for (const note of page) files.push(...(await destroyNote(ctx, note)))
  await releaseFilesLater(ctx, files)
  if (page.length > 0)
    await ctx.scheduler.runAfter(0, internal.notes.emptyDeletedStep, {
      groupId,
      before,
    })
}

/**
 * Groups the daily purge looks at per step. Each look reads one note, up to
 * 1 MiB, so a step stays well under a mutation's 16 MiB of reads.
 */
const PURGE_GROUPS = 10

/**
 * The daily purge (APP-346), run by `crons.ts`: every note deleted more than
 * 30 days ago is destroyed. A page of Groups per step; a Group with expired
 * notes gets its own steps (`emptyDeletedStep`), so one large Group does not
 * hold up the rest. Running it again finds nothing more to do.
 */
export const purgeExpired = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const before = Date.now() - NOTE_KEEP_MS
    const page = await ctx.db
      .query('groups')
      .paginate({ cursor: args.cursor ?? null, numItems: PURGE_GROUPS })
    for (const group of page.page) {
      const expired = await deletedNotes(ctx, group._id, before).first()
      if (expired)
        await ctx.scheduler.runAfter(0, internal.notes.emptyDeletedStep, {
          groupId: group._id,
          before,
        })
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.notes.purgeExpired, {
        cursor: page.continueCursor,
      })
    return null
  },
})
