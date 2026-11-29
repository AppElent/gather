/**
 * What the phone does next for its Apple Watch (APP-658), decided without any
 * React, storage or native call so every case can be tested. The provider
 * (`watch-pairing-provider.tsx`) runs one step at a time and asks again.
 *
 * The watch is paired by itself: once the watch is paired with this iPhone
 * and has Gather installed, the phone asks `watch.pair` for a key in the
 * Current Group and hands it over. A watch whose Member pressed Ontkoppelen
 * stays unpaired until they pair it again on the phone.
 */
import type { WatchState } from '../../../../modules/watch-connectivity'

/**
 * The pairing this phone made, kept in its Keychain (`watch-pairing-store.ts`)
 * so the same key can be handed over again: after a restart, a reinstalled
 * watch app or a new watch. A new key would end the old one, and with it the
 * changes the watch still holds.
 */
export type StoredWatchPairing = {
  /** The Clerk account and session it was made under. */
  userId: string
  sessionId: string
  deviceId: string
  key: string
  siteUrl: string
  /** The Group the watch shows. */
  groupId: string
  groupName: string
  /**
   * The phone's Current Group when the watch's Group was last set. Switching
   * the phone away from it moves the watch to the new Current Group; a Group
   * picked on Settings › Apple Watch stays until then.
   */
  followedGroupId: string
  /** The grocery list picked for the watch; null is the Group's own. */
  groceryListId: string | null
}

export type WatchPairingStep =
  | { kind: 'none' }
  /** Ask for a new key and hand it over. */
  | { kind: 'pair'; groupId: string; groceryListId: string | null }
  /** Hand the kept key over again, with the current Module order. */
  | { kind: 'send' }
  /** The kept key is dead or another account's: tell the watch, drop it. */
  | { kind: 'forget' }
  /**
   * The phone switched to the Group the watch already shows: only remember
   * that it follows this one now. A new key would wipe the watch's changes.
   */
  | { kind: 'follow' }

export type WatchPairingInput = {
  watch: WatchState
  stored: StoredWatchPairing | null
  account: { userId: string; sessionId: string }
  currentGroupId: string
  /** Ontkoppelen was pressed on this phone, for this account. */
  optedOut: boolean
  /** The account's paired watches; undefined while they load. */
  deviceIds: readonly string[] | undefined
  /** The kept key and this Module order already went to the watch. */
  sent: boolean
}

/** A watch that can take a key now: paired, and with Gather on it. */
export function watchReady(watch: WatchState): boolean {
  return watch.supported && watch.activated && watch.paired && watch.watchAppInstalled
}

export function planWatchPairing(input: WatchPairingInput): WatchPairingStep {
  const { stored, account } = input
  const stale =
    stored !== null &&
    (stored.userId !== account.userId ||
      stored.sessionId !== account.sessionId ||
      // Revoked elsewhere: the session ended, the Membership ended, or the
      // eleventh watch pushed it out.
      (input.deviceIds !== undefined && !input.deviceIds.includes(stored.deviceId)))
  if (stale) return { kind: 'forget' }
  if (!watchReady(input.watch)) return { kind: 'none' }
  if (!stored) {
    if (input.optedOut) return { kind: 'none' }
    // Not before the list has loaded, so a key just made is not taken for one
    // revoked elsewhere.
    if (input.deviceIds === undefined) return { kind: 'none' }
    return { kind: 'pair', groupId: input.currentGroupId, groceryListId: null }
  }
  if (stored.followedGroupId !== input.currentGroupId) {
    if (stored.groupId === input.currentGroupId) return { kind: 'follow' }
    return { kind: 'pair', groupId: input.currentGroupId, groceryListId: null }
  }
  if (!input.sent) return { kind: 'send' }
  return { kind: 'none' }
}

/** The watch's own Module ids (`targets/watch/Modules`). */
export const WATCH_MODULES = ['groceries', 'today', 'cards'] as const

/** Phone Modules that stand for a watch Module; Today is the day's three. */
const WATCH_MODULE_OF: Record<string, (typeof WATCH_MODULES)[number]> = {
  groceries: 'groceries',
  calendar: 'today',
  tasks: 'today',
  'meal-planner': 'today',
  'loyalty-cards': 'cards',
}

/**
 * The Member's own order on the phone, read as the watch's: each watch Module
 * takes the place of the first phone Module it stands for. Ones the phone
 * hides or never placed are left out, so the watch keeps Gather's order for
 * them.
 */
export function watchModuleOrder(phoneOrder: readonly string[]): string[] {
  const order: string[] = []
  for (const id of phoneOrder) {
    const watchId = WATCH_MODULE_OF[id]
    if (watchId && !order.includes(watchId)) order.push(watchId)
  }
  return order
}
