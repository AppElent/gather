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

export interface Cook {
  state: CookState
  /** Now, to the second while a timer runs. */
  now: number
  setServings: (servings: number | undefined) => void
  setMultiplier: (multiplier: CookMultiplier) => void
  toggle: (key: string) => void
  startTimer: (step: number, label: string, seconds: number) => void
  stopTimer: (step: number) => void
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function useCook(recipeId: string): Cook {
  const key = cookStateKey(recipeId)
  const [state, setState] = useState<CookState>(EMPTY_COOK_STATE)
  const [now, setNow] = useState(() => Date.now())
  // The state as read back, so reading it does not count as a change, and
  // the key it was read for: until the read has rendered, `state` is still
  // the empty first one and must not be written over what is stored.
  const loaded = useRef<CookState | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)

  useEffect(() => {
    const read = readCookState(storage()?.getItem(key) ?? null, Date.now())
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
  }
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
