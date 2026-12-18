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
 * Mounted inside `GroupProvider`, so there always is a Current Group.
 */
import Constants from 'expo-constants'
import { useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'

import { writeWidgetSnapshot } from '../../../modules/home-widgets'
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
import { forgetHomeWidgets } from './forget-home-widgets'
import { homeSnapshot } from './widget-snapshot'

/** The variant's URL scheme, from `app.config.ts`. */
function appScheme(): string {
  const scheme = Constants.expoConfig?.scheme
  return (Array.isArray(scheme) ? scheme[0] : scheme) ?? 'gather'
}

/** Counts the app's returns to the foreground. */
function useForegrounds(): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setCount((n) => n + 1)
    })
    return () => subscription.remove()
  }, [])
  return count
}

export function HomeWidgetsSync() {
  const { group, groups } = useGroup()
  const { locale } = useI18n()
  const today = useGroupToday()
  const foregrounds = useForegrounds()
  // Groceries opens on the list last used here; read again on each return.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a return to the foreground re-reads it
  const groceryListId = useMemo(
    () => readPreference(lastGroceryListKey(group.slug)) ?? undefined,
    [group.slug, foregrounds],
  )
  const answer = useLiveQuery(api.widgets.snapshot, {
    groupSlug: group.slug,
    today,
    groceryListId,
  })

  // Another Group's day never stays up while this one's is on its way.
  useEffect(() => {
    if (readPreference(PREFERENCE_KEYS.widgetsGroup) !== group.slug)
      forgetHomeWidgets()
  }, [group.slug])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a return to the foreground writes a fresh "Updated" time
  useEffect(() => {
    if (answer === undefined) return
    if (answer === null) {
      forgetHomeWidgets()
      return
    }
    writePreference(PREFERENCE_KEYS.widgetsGroup, group.slug)
    void writeWidgetSnapshot(
      homeSnapshot({
        answer,
        group,
        groupCount: groups.length,
        locale,
        scheme: appScheme(),
        fetchedAt: Date.now(),
      }),
    )
  }, [answer, group, groups.length, locale, foregrounds])

  return null
}

/** Draws nothing. With no Group, the widgets have nothing to show. */
export function HomeWidgetsNeutral() {
  useEffect(forgetHomeWidgets, [])
  return null
}
