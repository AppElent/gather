/**
 * Draws nothing. Keeps the iPhone widgets' snapshot (APP-1256) on what the
 * Current Group holds while Gather is open: on every change Convex sends,
 * which covers the app's own writes, and each time the app comes back to the
 * foreground. `widgets.snapshot` reads it; `widget-snapshot.ts` shapes it.
 *
 * The widgets show their neutral state rather than another Group's day: a
 * switch clears the snapshot before the new Group's answer arrives, and so
 * does an answer that refuses the Group. Signing out and the no-Group state
 * clear it too (`forget-home-widgets.ts`).
 *
 * While Gather is closed, `background-refresh.ts` refreshes the same snapshot
 * when iOS lets it (APP-1839); mounting here schedules it.
 *
 * Mounted inside `GroupProvider`, so there always is a Current Group.
 */
import { useConvexAuth, useConvexConnectionState } from 'convex/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'

import {
  homeWidgetsSupported,
  writeWidgetSnapshot,
} from '../../../modules/home-widgets'
import { api } from '../../convex/api'
import { useLiveQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { useI18n } from '../../i18n'
import { useGroupToday } from '../../modules/tasks/store'
import {
  lastGroceryListKey,
  PREFERENCE_KEYS,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'
import { appScheme } from './app-scheme'
import { scheduleHomeWidgetsRefresh } from './background-refresh'
import { forgetHomeWidgets } from './forget-home-widgets'
import { homeSnapshot } from './widget-snapshot'

/** Counts the app's comings and goings: to the foreground and away from it. */
function useAppStateChanges(): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', () => {
      setCount((n) => n + 1)
    })
    return () => subscription.remove()
  }, [])
  return count
}

/** Only where a widget can draw it: elsewhere the read would feed nothing. */
export function HomeWidgetsSync() {
  return homeWidgetsSupported ? <Sync /> : null
}

function Sync() {
  const { group, groups } = useGroup()
  const { locale } = useI18n()
  const today = useGroupToday()
  const comings = useAppStateChanges()
  const online = useConvexConnectionState().isWebSocketConnected
  // Groceries opens on the list last used here; read again on each coming and
  // going, so a list picked in the app is the one the Home Screen shows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of app state re-reads it
  const groceryListId = useMemo(
    () => readPreference(lastGroceryListKey(group.slug)) ?? undefined,
    [group.slug, comings],
  )
  // While a token is recovered, Convex would answer as nobody: the null
  // that clears the widgets is kept for a real refusal (as `GroupProvider`).
  const { isAuthenticated } = useConvexAuth()
  const answer = useLiveQuery(
    api.widgets.snapshot,
    isAuthenticated
      ? { groupSlug: group.slug, today, groceryListId }
      : 'skip',
  )

  useEffect(() => {
    void scheduleHomeWidgetsRefresh()
  }, [])

  // Another Group's day never stays up while this one's is on its way.
  useEffect(() => {
    if (readPreference(PREFERENCE_KEYS.widgetsGroup) !== group.slug)
      forgetHomeWidgets()
  }, [group.slug])

  // "Updated" is when the day was last known current: while connected, or
  // when the answer changed since the last write (the app's own write offline).
  // Data shown offline keeps its time, so it can go stale; a launch offline
  // leaves the widgets on the snapshot they already have.
  const stamp = useRef<{
    slug: string
    answer: typeof answer
    at: number
  } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of app state writes a fresh "Updated" time
  useEffect(() => {
    if (answer === undefined) return
    if (answer === null) {
      forgetHomeWidgets()
      return
    }
    const mine = stamp.current?.slug === group.slug ? stamp.current : null
    if (online || (mine && mine.answer !== answer))
      stamp.current = { slug: group.slug, answer, at: Date.now() }
    else if (!mine) return
    writePreference(PREFERENCE_KEYS.widgetsGroup, group.slug)
    void writeWidgetSnapshot(
      homeSnapshot({
        answer,
        group,
        groupCount: groups.length,
        locale,
        scheme: appScheme(),
        fetchedAt: (stamp.current as { at: number }).at,
      }),
    )
  }, [answer, group, groups.length, locale, comings, online])

  return null
}

/** Draws nothing. With no Group, the widgets have nothing to show. */
export function HomeWidgetsNeutral() {
  useEffect(forgetHomeWidgets, [])
  return null
}
