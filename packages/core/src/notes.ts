/**
 * The most a note holds, title and body together (APP-805), counted as
 * JavaScript counts a string, so the phone and the server agree.
 *
 * A note is stored twice, as itself and as `searchText`; at three bytes a
 * character that is 600 kB, inside the 1 MiB a Convex document may be.
 */
export const NOTE_MAX_CHARS = 100_000

/**
 * The most photos one note holds (APP-349), so destroying a page of notes
 * stays inside one transaction.
 */
export const NOTE_MAX_PHOTOS = 20

export function noteLength(note: { title: string; body: string }): number {
  return note.title.length + note.body.length
}

export function isNoteTooLong(note: { title: string; body: string }): boolean {
  return noteLength(note) > NOTE_MAX_CHARS
}

const DAY_MS = 24 * 60 * 60 * 1000

/** How long a deleted note stays in Recently deleted (APP-346). */
export const NOTE_KEEP_DAYS = 30
export const NOTE_KEEP_MS = NOTE_KEEP_DAYS * DAY_MS

/** Under this many days left, Recently deleted says so in the danger colour. */
export const NOTE_FEW_DAYS_LEFT = 3

/**
 * The whole days a deleted note has left before the daily purge takes it:
 * 30 on the day it is deleted, and never under 1 while it is still there,
 * because the purge runs once a day.
 */
export function noteDaysLeft(deletedAt: number, now: number): number {
  return Math.max(1, Math.ceil((deletedAt + NOTE_KEEP_MS - now) / DAY_MS))
}
