/**
 * Deleting a note, the same from both Notes screens.
 *
 * A deleted note goes to Recently deleted for 30 days (APP-346), so deleting
 * asks nothing: the Notes list says "“…” deleted · Undo" instead. The index's
 * hold menu deletes there; the note's own ⋯ deletes and closes, and hands the
 * bar to the list underneath through `announceDeleted`.
 */
import { useEffect, useRef } from 'react'
import type { Note } from './store'

type Deleted = Pick<Note, 'id' | 'title'>
type Listener = (note: Deleted) => void

const listeners = new Set<Listener>()

/** Says a note was just deleted, to the Notes list when it is open. */
export function announceDeleted(note: Deleted) {
  for (const listener of listeners) listener(note)
}

/** Hears `announceDeleted` while the screen is mounted. */
export function useDeletedNotice(onDeleted: Listener) {
  const latest = useRef(onDeleted)
  latest.current = onDeleted
  useEffect(() => {
    const listener: Listener = (note) => latest.current(note)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])
}
