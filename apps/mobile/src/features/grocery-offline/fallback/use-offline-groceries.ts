/**
 * The gate's offline groceries (APP-1255, ADR-0057): the copy and the outbox
 * of the account Clerk restored, while Gather cannot be reached at all, so
 * the app opened without signal still shows the shopping list.
 *
 * Read afresh when the gate becomes unavailable, for that account only (the
 * last-known store answers only the confirmed account). A change made here
 * goes straight into the stored outbox, which the running app's provider
 * sends once Convex is back. While Try again sends the gate back to the
 * splash, the copy last shown stays, so the list does not blink away.
 *
 * `sessionLost` opens it too while the app runs: Convex lost the account's
 * session with the connection (a token it could not refresh), so the session
 * gate closed over the grocery screens mid-trip.
 */
import { todayIn } from '@gather/core/civil-date'
import { useCallback, useMemo, useState } from 'react'

import type { AvailabilityMode } from '../../../availability/state'
import { newSaveKey } from '../../../ui/composer-drafts'
import type { NewChange } from '../sync/grocery-offline-context'
import { type GroceryCopy, readCopy, readOutbox, writeOutbox } from '../sync/grocery-offline-store'
import { type OutboxChange, refusedOffline, withChange } from '../sync/grocery-outbox'

export type OfflineGroceries = {
  copy: GroceryCopy | undefined
  changes: readonly OutboxChange[]
  retrying: boolean
  /** Queues a change; false when the phone could not keep it. */
  enqueue: (change: NewChange) => boolean
}

type Shown = {
  account: string | null | undefined
  copy: GroceryCopy | undefined
  changes: readonly OutboxChange[]
}

const NONE: readonly OutboxChange[] = []

export function useOfflineGroceries(
  mode: AvailabilityMode,
  account: string | null | undefined,
  sessionLost = false,
): OfflineGroceries {
  const unavailable = mode === 'unavailable' || sessionLost
  const read = useMemo(
    () =>
      unavailable && account
        ? { copy: readCopy(account), changes: readOutbox(account) }
        : undefined,
    [unavailable, account],
  )
  const [shown, setShown] = useState<Shown>({ account, copy: undefined, changes: NONE })
  if (read && (shown.account !== account || shown.copy !== read.copy))
    setShown({ account, copy: read.copy, changes: read.changes })
  if (!unavailable && mode !== 'splash' && shown.copy)
    setShown({ account, copy: undefined, changes: NONE })

  const enqueue = useCallback(
    (change: NewChange) => {
      if (!account || !shown.copy) return false
      const { groupId, timeZone } = shown.copy
      // The stored outbox, not the state: it is the one the app sends.
      const stored = readOutbox(account)
      const made = {
        ...change,
        id: newSaveKey(),
        groupId,
        today: todayIn(timeZone),
        at: Date.now(),
      }
      if (refusedOffline(stored, made)) return false
      const next = withChange(stored, made)
      if (!writeOutbox(account, next)) return false
      setShown((current) => ({ ...current, changes: next }))
      return true
    },
    [account, shown.copy],
  )

  const held = shown.account === account ? shown : undefined
  if (unavailable)
    return { copy: held?.copy, changes: held?.changes ?? NONE, retrying: false, enqueue }
  if (mode === 'splash' && held?.copy)
    return { copy: held.copy, changes: held.changes, retrying: true, enqueue }
  return { copy: undefined, changes: NONE, retrying: false, enqueue }
}
