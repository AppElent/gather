import { useEffect, useRef } from 'react'
import type { Id } from '../../../convex/_generated/dataModel'

/**
 * A note just deleted (APP-346), handed to the Notes list so it can say
 * "“…” deleted · Undo". A note's own page deletes and goes to the list, which
 * mounts after the delete: the note waits here until it does.
 */
export interface DeletedNote {
  _id: Id<'notes'>
  title: string
}
type Listener = (note: DeletedNote) => void

const listeners = new Set<Listener>()
let waiting: DeletedNote | null = null

export function announceDeleted(note: DeletedNote) {
  if (listeners.size === 0) {
    waiting = note
    return
  }
  for (const listener of listeners) listener(note)
}

/** Hears `announceDeleted`, and a note deleted just before this mounted. */
export function useDeletedNotice(onDeleted: Listener) {
  const latest = useRef(onDeleted)
  latest.current = onDeleted
  useEffect(() => {
    const listener: Listener = (note) => latest.current(note)
    listeners.add(listener)
    if (waiting) {
      const note = waiting
      waiting = null
      listener(note)
    }
    return () => {
      listeners.delete(listener)
    }
  }, [])
}
