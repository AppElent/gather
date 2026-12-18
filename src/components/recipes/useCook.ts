/**
 * What this browser remembers of cooking one recipe (APP-1257): the servings
 * or multiplier, the check-offs and the running step timers, the web twin of
 * the phone's `useCook`.
 *
 * Kept in `localStorage` under `cookStateKey` and forgotten 12 hours after
 * the last change (`readCookState`). Read after the first render, because the
 * server renders the page without it. Never synced and never written to the
 * recipe: scaling is a view.
 *
 * While a timer runs the page holds a Screen Wake Lock, so the screen does
 * not dim mid-simmer, and lets it go once none does. A browser without the
 * API just dims as it always did.
 *
 * A timer that ends while the tab is in the background says so (APP-1827):
 * a notification once the person allowed it (`cookAlerts`), and the tab's
 * title until they come back, which needs no permission at all.
 */
import {
  type CookMultiplier,
  type CookState,
  cookStateKey,
  EMPTY_COOK_STATE,
  isEmptyCookState,
  readCookState,
  toggleDone,
  writeCookState,
} from '@gather/core/recipe-cooking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fmt, useI18n } from '../../lib/i18n'
import {
  type CookAlerts,
  declineCookAlerts,
  readCookAlerts,
  requestCookAlerts,
  showCookAlert,
} from './cookAlerts'

export interface Cook {
  state: CookState
  /** Now, to the second while a timer runs. */
  now: number
  setServings: (servings: number | undefined) => void
  setMultiplier: (multiplier: CookMultiplier) => void
  toggle: (key: string) => void
  startTimer: (step: number, label: string, seconds: number) => void
  stopTimer: (step: number) => void
  /** What a screen reader hears when a timer ends; empty until one does. */
  announcement: string
  /** Whether a timer that ends in a background tab can notify. */
  alerts: CookAlerts
  enableAlerts: () => void
  declineAlerts: () => void
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function useCook(recipeId: string, recipeTitle: string): Cook {
  const { messages } = useI18n()
  const words = messages.recipes.cook
  const key = cookStateKey(recipeId)
  const [state, setState] = useState<CookState>(EMPTY_COOK_STATE)
  const [now, setNow] = useState(() => Date.now())
  // The state as read back, so reading it does not count as a change, and
  // the key it was read for: until the read has rendered, `state` is still
  // the empty first one and must not be written over what is stored.
  const loaded = useRef<CookState | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  // Timers already seen to end, as `step:endsAt`: one that ended while the
  // page was closed is not announced when it opens.
  const ended = useRef(new Set<string>())

  useEffect(() => {
    const read = readCookState(storage()?.getItem(key) ?? null, Date.now())
    ended.current = new Set(
      read.timers
        .filter((timer) => timer.endsAt <= Date.now())
        .map((timer) => `${timer.step}:${timer.endsAt}`),
    )
    loaded.current = read
    setState(read)
    setLoadedKey(key)
    setNow(Date.now())
  }, [key])

  useEffect(() => {
    if (loadedKey !== key || state === loaded.current) return
    try {
      if (isEmptyCookState(state)) storage()?.removeItem(key)
      else storage()?.setItem(key, writeCookState(state, Date.now()))
    } catch {
      // Full or refused: this browser forgets, which is the fallback.
    }
  }, [key, loadedKey, state])

  const running = state.timers.some((timer) => timer.endsAt > now)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  useWakeLock(running)

  // A background tab runs the one-second tick late (Chrome: once a minute
  // after five), so each timer also wakes the page at its own end.
  useEffect(() => {
    const timeouts = state.timers
      .filter((timer) => timer.endsAt > Date.now())
      .map((timer) =>
        setTimeout(() => setNow(Date.now()), timer.endsAt - Date.now()),
      )
    return () => {
      for (const id of timeouts) clearTimeout(id)
    }
  }, [state.timers])

  const [alerts, setAlerts] = useState<CookAlerts>('unsupported')
  useEffect(() => setAlerts(readCookAlerts()), [])
  // The step whose timer last ended while the tab was hidden, until the
  // person comes back to it.
  const [away, setAway] = useState<number>()
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    for (const timer of state.timers) {
      const id = `${timer.step}:${timer.endsAt}`
      if (timer.endsAt > now || ended.current.has(id)) continue
      ended.current.add(id)
      setAnnouncement(fmt(words.timerDone, { step: timer.step }))
      if (document.visibilityState !== 'hidden') continue
      setAway(timer.step)
      void showCookAlert({
        title: words.notificationTitle,
        body: fmt(words.notificationBody, {
          step: timer.step,
          title: recipeTitle,
        }),
        // One per ending: a restarted step's second end is its own banner.
        tag: `cook-timer:${recipeId}:${timer.step}:${timer.endsAt}`,
        url: window.location.pathname + window.location.search,
      })
    }
  }, [now, state.timers, words, recipeId, recipeTitle])

  useEffect(() => {
    if (away === undefined) return
    const back = () => {
      if (document.visibilityState === 'visible') setAway(undefined)
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [away])
  useTabTitle(
    away === undefined ? undefined : fmt(words.tabTitleDone, { step: away }),
  )

  const enableAlerts = useCallback(() => {
    void requestCookAlerts().then(setAlerts)
  }, [])
  const declineAlerts = useCallback(() => {
    declineCookAlerts()
    setAlerts('off')
  }, [])

  const setServings = useCallback((servings: number | undefined) => {
    setState((current) => {
      const { servings: _, ...rest } = current
      return servings ? { ...rest, servings } : rest
    })
  }, [])

  const setMultiplier = useCallback((multiplier: CookMultiplier) => {
    setState((current) => {
      const { multiplier: _, ...rest } = current
      return multiplier === 1 ? rest : { ...rest, multiplier }
    })
  }, [])

  const toggle = useCallback((key: string) => {
    setState((current) => toggleDone(current, key))
  }, [])

  const startTimer = useCallback(
    (step: number, label: string, seconds: number) => {
      const startedAt = Date.now()
      setNow(startedAt)
      setState((current) => ({
        ...current,
        timers: [
          ...current.timers.filter((timer) => timer.step !== step),
          { step, label, endsAt: startedAt + seconds * 1000 },
        ],
      }))
    },
    [],
  )

  const stopTimer = useCallback((step: number) => {
    // Dismissing is not news: the next timer to end announces itself.
    setAnnouncement('')
    setState((current) => ({
      ...current,
      timers: current.timers.filter((timer) => timer.step !== step),
    }))
  }, [])

  return {
    state,
    now,
    setServings,
    setMultiplier,
    toggle,
    startTimer,
    stopTimer,
    announcement,
    alerts,
    enableAlerts,
    declineAlerts,
  }
}

/** Shows `title` in the tab while set, and puts the page's own back after. */
function useTabTitle(title: string | undefined) {
  useEffect(() => {
    if (title === undefined) return
    const original = document.title
    document.title = title
    return () => {
      if (document.title === title) document.title = original
    }
  }, [title])
}

interface WakeLockSentinelLike {
  released: boolean
  release: () => Promise<void>
}

/**
 * Holds the screen on while `active`. The browser drops the lock when the
 * tab is hidden, so it is asked for again when the tab comes back.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined') return
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
      }
    ).wakeLock
    if (!wakeLock) return
    let sentinel: WakeLockSentinelLike | null = null
    let done = false
    const request = () => {
      if (done || document.visibilityState !== 'visible') return
      if (sentinel && !sentinel.released) return
      wakeLock
        .request('screen')
        .then((lock) => {
          if (done) void lock.release().catch(() => {})
          else sentinel = lock
        })
        .catch(() => {
          // Refused (battery saver, a hidden tab): the screen dims as usual.
        })
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', request)
      void sentinel?.release().catch(() => {})
    }
  }, [active])
}
