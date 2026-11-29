/**
 * What the phone keeps of its watch's pairing (APP-658).
 *
 * The pairing holds the device key, so it lives in this phone's Keychain,
 * readable only while the phone is unlocked and never copied to another
 * device. Which watch install it is and whether the Member unpaired are not
 * secret and sit with the other local preferences.
 *
 * Best effort, like `localPreference.ts`: a Keychain that will not answer is a
 * phone that forgot its watch, and the watch is paired again with a new key.
 */
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'

import {
  clearPreference,
  PREFERENCE_KEYS,
  readPreference,
  writePreference,
} from '../../../prefs/localPreference'
import type { StoredWatchPairing } from './watch-pairing-plan'

const PAIRING_KEY = 'gather.watch.pairing'

const KEYCHAIN = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
} as const

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** Field by field, so a pairing written by another build reads as none. */
export function readStoredPairing(raw: string | null): StoredWatchPairing | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Record<string, unknown>
    const fields = ['userId', 'sessionId', 'deviceId', 'key', 'siteUrl', 'groupId', 'followedGroupId'] as const
    if (!fields.every((field) => text(value[field]))) return null
    const list = value.groceryListId
    return {
      userId: value.userId as string,
      sessionId: value.sessionId as string,
      deviceId: value.deviceId as string,
      key: value.key as string,
      siteUrl: value.siteUrl as string,
      groupId: value.groupId as string,
      groupName: typeof value.groupName === 'string' ? value.groupName : '',
      followedGroupId: value.followedGroupId as string,
      groceryListId: text(list) ? list : null,
    }
  } catch {
    return null
  }
}

export async function loadPairing(): Promise<StoredWatchPairing | null> {
  try {
    return readStoredPairing(await SecureStore.getItemAsync(PAIRING_KEY, KEYCHAIN))
  } catch {
    return null
  }
}

export async function savePairing(pairing: StoredWatchPairing): Promise<void> {
  try {
    await SecureStore.setItemAsync(PAIRING_KEY, JSON.stringify(pairing), KEYCHAIN)
  } catch {
    // The next launch pairs again.
  }
}

export async function clearPairing(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(PAIRING_KEY, KEYCHAIN)
  } catch {
    // A key left behind is dead on the server already, or is the same account's.
  }
}

/**
 * This phone's watch install, as `watch.pair` names it. One per phone: a new
 * watch takes the old one's place, so pairing it replaces that key.
 */
export function watchInstallId(): string {
  const kept = readPreference(PREFERENCE_KEYS.watchInstallId)
  if (kept && /^[A-Za-z0-9-]{8,64}$/.test(kept)) return kept
  const id = randomUUID()
  writePreference(PREFERENCE_KEYS.watchInstallId, id)
  return id
}

/** Ontkoppelen was pressed for this account: do not pair by itself. */
export function readOptedOut(userId: string): boolean {
  return readPreference(PREFERENCE_KEYS.watchOptedOut) === userId
}

export function writeOptedOut(userId: string) {
  writePreference(PREFERENCE_KEYS.watchOptedOut, userId)
}

/** Pair again: clears only this account's Ontkoppelen, never another's. */
export function clearOptedOut(userId: string) {
  if (readOptedOut(userId)) clearPreference(PREFERENCE_KEYS.watchOptedOut)
}
