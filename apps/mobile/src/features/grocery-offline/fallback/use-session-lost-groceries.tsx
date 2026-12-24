/**
 * Groceries when the session goes mid-trip (APP-1255, ADR-0057): the
 * connection took the Convex session with it while the app ran (a token it
 * could not refresh), so the session gate closes over the grocery screens.
 * The lists kept on the phone stand in for the gate's wait, writing to the
 * same outbox; `undefined` when there is nothing to show. Read again when
 * the gate shows it: the grocery screens could still queue changes between
 * the connection going and the session going with it.
 */
import { useAuth } from '@clerk/expo'
import { type ReactNode, useLayoutEffect } from 'react'

import { useAvailability } from '../../../availability/AvailabilityProvider'
import { GroupPending } from '../../../components/GroupPending'
import { OfflineCopyBoundary } from '../../loyalty-cards/offline/offline-loyalty-cards'
import { OfflineGroceries } from './offline-groceries'
import { useOfflineGroceries } from './use-offline-groceries'

export function useSessionLostGroceries(): ReactNode | undefined {
  const { userId } = useAuth()
  const { mode, retry, retrying } = useAvailability()
  const lost = mode === 'connection-lost'
  const groceries = useOfflineGroceries(mode, userId, lost)
  if (!lost || (groceries.copy?.lists.length ?? 0) === 0) return undefined
  return (
    <OfflineCopyBoundary fallback={<GroupPending />}>
      <ReadOnShow reload={groceries.reload} />
      <OfflineGroceries offline={groceries} onRetry={retry} retrying={retrying} />
    </OfflineCopyBoundary>
  )
}

/** Mounted only once the session gate draws the fallback. */
function ReadOnShow({ reload }: { reload: () => void }) {
  useLayoutEffect(() => reload(), [reload])
  return null
}
