/**
 * The application context the phone hands the watch (APP-654). The watch
 * reads it in `targets/watch/Core/Pairing.swift` (`PhoneContext`); the keys
 * here and there must match. The pairing UI (APP-658) calls `watch.pair` and
 * sends `watchPairingContext(...)` through `modules/watch-connectivity`.
 */

/** `watch.pair`'s answer (`docs/contracts/watch-api.md`). */
export type WatchPairAnswer = { deviceId: string; key: string; siteUrl: string }

export type WatchPairingContext = {
  deviceKey: string
  siteUrl: string
  groupId: string
  groupName: string
  /** The Member's own Module order; the watch keeps Gather's for the rest. */
  moduleOrder: string[]
}

const DEVICE_KEY = /^gw_[0-9a-f]{64}$/

/**
 * The context for a fresh pairing. Throws on a key or site the watch would
 * refuse anyway, so a bad answer is a visible error on the phone rather than
 * a watch that silently stays unpaired.
 */
export function watchPairingContext(
  answer: WatchPairAnswer,
  group: { id: string; name: string },
  moduleOrder: readonly string[] = [],
): WatchPairingContext {
  if (!DEVICE_KEY.test(answer.key)) throw new Error('watch.pair answered a malformed key')
  const site = new URL(answer.siteUrl)
  if (site.protocol !== 'https:' || (site.pathname !== '/' && site.pathname !== '') || site.search) {
    throw new Error('watch.pair answered a site the watch will not call')
  }
  return {
    deviceKey: answer.key,
    siteUrl: site.origin,
    groupId: group.id,
    groupName: group.name,
    moduleOrder: [...moduleOrder],
  }
}

/** The context that ends the pairing: the watch wipes its key and copies. */
export function watchUnpairedContext(): { unpaired: true } {
  return { unpaired: true }
}
