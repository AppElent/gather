/**
 * Groceries says when it is not live (APP-1990). Two people shop at once, and
 * a tab left open through a dropped connection must not pass off old checks
 * as the list. Once the socket has been down past a short grace, the page
 * says so and when the list is from; meanwhile it nudges Convex to reconnect
 * now rather than at the end of its backoff, on focus, on a visible tab and
 * every few seconds. The client resubscribes on reconnect, so the list
 * catches up by itself and the notice goes.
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

/** Whether the page is live, and since when it is not. */
export function useLiveness(): {
  live: boolean
  lostAt: number | null
  retry: () => void
} {
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState()
  const lost = hasEverConnected && !isWebSocketConnected
  const [lostAt, setLostAt] = useState<number | null>(null)
  const [overGrace, setOverGrace] = useState(false)

  useEffect(() => {
    if (!lost) {
      setLostAt(null)
      setOverGrace(false)
      return
    }
    setLostAt((at) => at ?? Date.now())
    const timer = setTimeout(() => setOverGrace(true), NOT_LIVE_GRACE_MS)
    return () => clearTimeout(timer)
  }, [lost])

  const live = !(lost && overGrace)
  useEffect(() => {
    if (live) return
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
  }, [live])

  return { live, lostAt, retry: useCallback(nudgeReconnect, []) }
}

export function NotLiveNotice({
  words,
  locale,
}: {
  words: { title: string; body: string; retry: string }
  locale: string
}) {
  const { live, lostAt, retry } = useLiveness()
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
