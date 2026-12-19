/**
 * What this phone remembers of cooking one recipe (APP-1257): the servings or
 * multiplier, the check-offs and the running step timers.
 *
 * Kept in the preference store under `cookStateKey`, so a relaunch finds
 * them, and forgotten 12 hours after the last change (`readCookState`). Never
 * synced and never written to the recipe: scaling is a view.
 *
 * A timer starts at once. The notification that ends it in the background is
 * asked for and scheduled after, so iOS's question never delays the clock.
 * Its id is written to the store as soon as it exists, so Stop can cancel it
 * even when the screen closed while iOS was asking (APP-1827). A screen
 * opened again before iOS answered never holds that id, so its writes keep
 * the stored one and Stop looks it up there (APP-1848).
 */
import {
  type CookMultiplier,
  type CookState,
  cookStateKey,
  isEmptyCookState,
  readCookState,
  toggleDone,
  withNotificationId,
  withStoredNotificationIds,
  writeCookState,
} from '@gather/core/recipe-cooking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Platform } from 'react-native'
import {
  cancelCookTimer,
  scheduleCookTimer,
} from '../../features/notifications/cook-timer'
import { usePushPermission } from '../../features/notifications/use-push-permission'
import { haptics } from '../../feedback/haptics'
import { fmt, useI18n } from '../../i18n'
import {
  clearPreference,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'

export interface Cook {
  state: CookState
  /** Now, to the second while a timer runs. */
  now: number
  setServings: (servings: number | undefined) => void
  setMultiplier: (multiplier: CookMultiplier) => void
  toggle: (key: string) => void
  startTimer: (step: number, label: string, seconds: number) => void
  stopTimer: (step: number) => void
  /**
   * A timer ends only in the app: iOS refused notifications, or the person
   * said "Not now" when a timer asked.
   */
  notificationsOff: boolean
}

export function useCook(recipe: {
  id: string
  title: string
  groupSlug: string
}): Cook {
  const { t } = useI18n()
  const { ask, permission } = usePushPermission()
  // A timer asked and got no yes ("Not now", or no answer to give).
  const [refused, setRefused] = useState(false)
  const key = cookStateKey(recipe.id)
  const [state, setState] = useState(() =>
    readCookState(readPreference(key), Date.now()),
  )
  // The state as read back, and the key it belongs to. The router keeps this
  // screen mounted when a link opens another recipe, so a new key reads that
  // recipe's own state before anything is written under it.
  const [loaded, setLoaded] = useState(state)
  const [loadedKey, setLoadedKey] = useState(key)
  // Steps whose timer has run out here; one that ended while the recipe
  // was closed is never buzzed or announced.
  const ended = useRef(endedSteps(state))
  if (loadedKey !== key) {
    const read = readCookState(readPreference(key), Date.now())
    setLoadedKey(key)
    setLoaded(read)
    setState(read)
    // The other recipe's timers that ended while it was closed stay quiet.
    ended.current = endedSteps(read)
  }
  const [now, setNow] = useState(Date.now)
  const latest = useRef(state)
  latest.current = state

  // Written on every change, not on the first read: opening the recipe again
  // does not restart its 12 hours.
  // A notification id another screen stored for one of these timers stays.
  useEffect(() => {
    if (loadedKey !== key || state === loaded) return
    if (isEmptyCookState(state)) clearPreference(key)
    else {
      const now = Date.now()
      const stored = readCookState(readPreference(key), now)
      writePreference(
        key,
        writeCookState(withStoredNotificationIds(state, stored), now),
      )
    }
  }, [key, loadedKey, loaded, state])

  // The notification to cancel with a step's timer: its own id, or the one
  // the store got after this screen read it.
  const notificationOf = useCallback(
    (step: number) => {
      const current = latest.current
      const stored = readCookState(readPreference(key), Date.now())
      return withStoredNotificationIds(current, stored).timers.find(
        (t) => t.step === step,
      )?.notificationId
    },
    [key],
  )

  const running = state.timers.some((timer) => timer.endsAt > now)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])

  // A buzz, and a word for VoiceOver, when a timer runs out on screen; not
  // for one that ended while the recipe was closed.
  useEffect(() => {
    for (const timer of state.timers) {
      if (timer.endsAt > now || ended.current.has(timer.step)) continue
      ended.current.add(timer.step)
      haptics.itemCompleted()
      AccessibilityInfo.announceForAccessibility(
        fmt(t.recipes.cook.timerDone, { step: timer.step }),
      )
    }
  }, [now, state.timers, t])

  const setServings = useCallback((servings: number | undefined) => {
    haptics.selectionChanged()
    setState((current) => {
      const { servings: _, ...rest } = current
      return servings ? { ...rest, servings } : rest
    })
  }, [])

  const setMultiplier = useCallback((multiplier: CookMultiplier) => {
    haptics.selectionChanged()
    setState((current) => {
      const { multiplier: _, ...rest } = current
      return multiplier === 1 ? rest : { ...rest, multiplier }
    })
  }, [])

  const toggle = useCallback((key: string) => {
    haptics.selectionChanged()
    setState((current) => toggleDone(current, key))
  }, [])

  const stopTimer = useCallback(
    (step: number) => {
      void cancelCookTimer(notificationOf(step))
      setState((current) => ({
        ...current,
        timers: current.timers.filter((t) => t.step !== step),
      }))
    },
    [notificationOf],
  )

  const words = t.recipes.cook
  const startTimer = useCallback(
    (step: number, label: string, seconds: number) => {
      haptics.selectionChanged()
      // One timer per step: a step's other duration replaces the running
      // one, and its notification goes with it.
      void cancelCookTimer(notificationOf(step))
      const startedAt = Date.now()
      const endsAt = startedAt + seconds * 1000
      ended.current.delete(step)
      setNow(startedAt)
      setState((current) => ({
        ...current,
        timers: [
          ...current.timers.filter((timer) => timer.step !== step),
          { step, label, endsAt },
        ],
      }))
      if (Platform.OS !== 'ios') return
      void (async () => {
        const allowed = await ask('timer').catch(() => false)
        if (!allowed) setRefused(true)
        const left = (endsAt - Date.now()) / 1000
        if (!allowed || left < 1) return
        const notificationId = await scheduleCookTimer({
          seconds: left,
          title: words.notificationTitle,
          body: fmt(words.notificationBody, { step, title: recipe.title }),
          groupSlug: recipe.groupSlug,
          recipeId: recipe.id,
        })
        if (!notificationId) return
        const timer = { step, endsAt }
        // Stopped while iOS was asking: the notification goes too.
        if (!withNotificationId(latest.current, timer, notificationId)) {
          void cancelCookTimer(notificationId)
          return
        }
        // Straight to the store as well as to the screen: if the recipe
        // closed while iOS was asking, the screen's write never happens and
        // a later Stop would find no id to cancel.
        const stored = withNotificationId(
          readCookState(readPreference(key), Date.now()),
          timer,
          notificationId,
        )
        // Stopped on a screen opened again while iOS was asking: that Stop
        // had no id to cancel, so this one cancels it.
        if (!stored) {
          void cancelCookTimer(notificationId)
          return
        }
        writePreference(key, writeCookState(stored, Date.now()))
        setState(
          (current) =>
            withNotificationId(current, timer, notificationId) ?? current,
        )
      })()
    },
    [ask, key, notificationOf, recipe.groupSlug, recipe.id, recipe.title, words],
  )

  return {
    state,
    now,
    setServings,
    setMultiplier,
    toggle,
    startTimer,
    stopTimer,
    notificationsOff:
      Platform.OS === 'ios' &&
      permission !== 'granted' &&
      (permission === 'denied' || refused),
  }
}

/** The steps whose timers have already run out. */
function endedSteps(state: CookState): Set<number> {
  return new Set(
    state.timers
      .filter((timer) => timer.endsAt <= Date.now())
      .map((timer) => timer.step),
  )
}
