/**
 * Groceries says when it is not live (APP-1990). Two people shop at once, and
 * a tab left open through a dropped connection must not pass off old checks
 * as the list. Once the socket has been down past a short grace, the page
 * says so and when the list is from; meanwhile it nudges Convex to reconnect
 * now rather than at the end of its backoff, on focus, on a visible tab and
 * every few seconds. The client resubscribes on reconnect, so the list
 * catches up by itself; the notice goes once the list has come in again.
 */

import { useConvexConnectionState } from 'convex/react'
import { useCallback, useEffect, useState } from 'react'
import { fmt } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'

/** A blip shorter than this says nothing. */
export const NOT_LIVE_GRACE_MS = 3000
/** How often a page that is not live asks Convex to reconnect now. */
export const RECONNECT_NUDGE_MS = 5000

/**
 * Convex reconnects at once on the browser's `online` event; sending it
 * skips the rest of the backoff, and does nothing while a socket is up.
 */
function nudgeReconnect() {
  window.dispatchEvent(new Event('online'))
}

/**
 * Once the socket is back, the notice waits for the list to come in again
 * (`watch` changes), at most this long: an open socket comes before the
 * resubscribed results, and a list nobody changed meanwhile sends nothing new.
 */
export const CATCH_UP_MS = 2500

/**
 * Whether the page is live, and since when it is not. `watch` is what the
 * page shows (the list's items): a new value after the socket is back means
 * the page has caught up.
 */
export function useLiveness(watch?: unknown): {
  live: boolean
  lostAt: number | null
  retry: () => void
} {
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState()
  const lost = hasEverConnected && !isWebSocketConnected
  const [lostAt, setLostAt] = useState<number | null>(null)
  const [stale, setStale] = useState(false)

  useEffect(() => {
    if (!lost) return
    setLostAt((at) => at ?? Date.now())
    const timer = setTimeout(() => setStale(true), NOT_LIVE_GRACE_MS)
    return () => clearTimeout(timer)
  }, [lost])

  // Back online: stale until the list comes in, or `CATCH_UP_MS` passed.
  const catchingUp = !lost && stale
  const [seen, setSeen] = useState(watch)
  useEffect(() => {
    if (lost) setSeen(watch)
  }, [lost, watch])
  useEffect(() => {
    if (!lost && !stale) setLostAt(null)
  }, [lost, stale])
  useEffect(() => {
    if (!catchingUp) return
    if (watch !== seen) {
      setStale(false)
      return
    }
    const timer = setTimeout(() => setStale(false), CATCH_UP_MS)
    return () => clearTimeout(timer)
  }, [catchingUp, watch, seen])

  const live = !stale
  useEffect(() => {
    if (!lost || live) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') nudgeReconnect()
    }
    window.addEventListener('focus', nudgeReconnect)
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(nudgeReconnect, RECONNECT_NUDGE_MS)
    return () => {
      window.removeEventListener('focus', nudgeReconnect)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(interval)
    }
  }, [lost, live])

  return { live, lostAt, retry: useCallback(nudgeReconnect, []) }
}

export function NotLiveNotice({
  words,
  locale,
  watch,
}: {
  words: { title: string; body: string; retry: string }
  locale: string
  /** What the page shows, to see it catch up (`useLiveness`). */
  watch?: unknown
}) {
  const { live, lostAt, retry } = useLiveness(watch)
  if (live || lostAt === null) return null
  const time = new Date(lostAt).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-2.5 text-subhead text-[var(--ink)]"
    >
      <span>
        <strong className="font-semibold">{words.title}</strong>
        {' · '}
        <span className="text-[var(--muted)]">{fmt(words.body, { time })}</span>
      </span>
      <button type="button" onClick={retry} className={buttonClass.small}>
        {words.retry}
      </button>
    </div>
  )
}
