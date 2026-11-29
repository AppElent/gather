/**
 * What a note screen's edit is built on, and whether another Member's save
 * since then is a real conflict (APP-347). Pure, so the rules are tested
 * without a phone.
 */
import type { NoteText } from './noteText'

/** The saved version this screen's text started from. */
export interface NoteBase extends NoteText {
  updatedAt: number
}

/**
 * The newer version, as `notes.update` answers a conflict with it: another
 * Member's, or this person's own from another device (APP-996).
 */
export interface TheirNote extends NoteText {
  updatedAt: number
  updatedByName: string | null
  updatedByMe?: boolean
}

/**
 * Whether `theirs` changed a field this edit writes. When they changed only
 * the other one (a title here, the body there), the edit is sent again from
 * their version and nobody is asked.
 */
export function overlaps(
  patch: Partial<NoteText>,
  base: NoteText,
  theirs: NoteText,
): boolean {
  return (['title', 'body'] as const).some(
    (field) => patch[field] !== undefined && theirs[field] !== base[field],
  )
}

/**
 * The version the screen is built on now: the note as it is, once every field
 * shows it. While a field still holds unsaved text the old base stays, so a
 * save of it is checked against what it was typed over.
 */
export function nextBase(
  base: NoteBase | null,
  note: NoteBase,
  shown: NoteText,
): NoteBase {
  if (base === null) return note
  if (shown.title === note.title && shown.body === note.body)
    return note.updatedAt >= base.updatedAt ? note : base
  return base
}

/**
 * The versions this phone's own saves made, per note, with the text each wrote
 * (APP-996). The server answers this phone's save over one of them as a
 * conflict too; it is no conflict, so it is sent again from it. Kept past the
 * screen, so a save that lands after the note was closed and opened again
 * still counts. A version counts only with the same text: a save that changed
 * nothing answers the version it found, which may be somebody else's.
 */
const ownVersions = new Map<string, Map<number, NoteText>>()
/** Enough for the saves one screen has in flight at a time. */
const KEPT_VERSIONS = 8

export function rememberOwnSave(
  noteId: string,
  updatedAt: number,
  text: NoteText,
) {
  const versions = ownVersions.get(noteId) ?? new Map<number, NoteText>()
  versions.set(updatedAt, text)
  for (const old of versions.keys())
    if (versions.size > KEPT_VERSIONS) versions.delete(old)
  ownVersions.set(noteId, versions)
}

export function isOwnSave(noteId: string, theirs: NoteBase): boolean {
  const text = ownVersions.get(noteId)?.get(theirs.updatedAt)
  return text?.title === theirs.title && text.body === theirs.body
}
