import { useEffect, useState } from 'react'

/**
 * How long the connection must stay gone before a banner says so (APP-2128):
 * a reconnect shorter than this flashes neither the app's connection banner
 * nor the groceries' offline line. Writes still route the moment it drops.
 */
export const OFFLINE_BANNER_DELAY_MS = 1000

/**
 * True once `connected` has been false for `delay`, false again the moment
 * it is back: a blip of the socket is not a lost signal (APP-2128).
 */
export function useLostFor(connected: boolean, delay = OFFLINE_BANNER_DELAY_MS): boolean {
  const [lost, setLost] = useState(false)
  useEffect(() => {
    if (connected) {
      setLost(false)
      return
    }
    const timer = setTimeout(() => setLost(true), delay)
    return () => clearTimeout(timer)
  }, [connected, delay])
  return lost && !connected
}
