/**
 * Whether the phone already knows the backend cannot be reached (APP-2128):
 * a request to it fails without any answer, as it does at once without
 * signal, in aeroplane mode, or when the connection is refused. A slow or
 * captive network answers late or not at all, and counts as not known: the
 * start-up then waits for the splash timeout, as before.
 */
import { CONVEX_URL } from '../convex/url'

export async function backendUnreachable(timeoutMs: number): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    // Any answer, an error status too, means the network is there.
    await fetch(`${CONVEX_URL}/version`, { signal: controller.signal })
    return false
  } catch {
    return !controller.signal.aborted
  } finally {
    clearTimeout(timer)
  }
}
