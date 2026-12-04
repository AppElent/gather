/**
 * The AH login on this phone (Naar AH, APP-1092): in the Keychain only, for
 * the Gather account that linked it, never copied to another device and never
 * sent to Convex (`designs/groceries/APP-1091-data-model.md`, "On the phone
 * only").
 *
 * Best effort, like the watch pairing: a Keychain that will not answer is a
 * phone that is not linked, and the Member logs in again.
 */
import type { AhSession } from '@gather/core/grocery-ah'
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'

const SESSION_KEY = 'gather.ah.session.v1'
const INSTALLATION_KEY = 'gather.ah.installationId'

const KEYCHAIN = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
} as const

/** The session, plus whose it is and since when. */
export interface StoredAhSession extends AhSession {
  userId: string
  linkedAt: number
}

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0
const number = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** Field by field, so a session written by another build reads as none. */
export function readStoredAhSession(raw: string | null): StoredAhSession | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Record<string, unknown>
    if (
      !text(value.userId) ||
      !text(value.accessToken) ||
      !text(value.refreshToken) ||
      !number(value.expiresAt) ||
      !number(value.linkedAt)
    )
      return null
    return {
      userId: value.userId,
      accessToken: value.accessToken,
      refreshToken: value.refreshToken,
      expiresAt: value.expiresAt,
      linkedAt: value.linkedAt,
    }
  } catch {
    return null
  }
}

/** This Gather account's AH session on this phone, or null. */
export async function loadAhSession(
  userId: string,
): Promise<StoredAhSession | null> {
  try {
    const stored = readStoredAhSession(
      await SecureStore.getItemAsync(SESSION_KEY, KEYCHAIN),
    )
    return stored?.userId === userId ? stored : null
  } catch {
    return null
  }
}

export async function saveAhSession(session: StoredAhSession): Promise<void> {
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), KEYCHAIN)
  } catch {
    // The next push asks for a login again.
  }
}

/** Unlink, sign-out and account deletion: AH has no revoke, so it is forgotten. */
export async function clearAhSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY, KEYCHAIN)
  } catch {
    // Nothing more this phone can do.
  }
}

/**
 * The id AH's fraud detection knows this install by: random, made once, and
 * kept across logins like the AH app's own.
 */
export async function ahInstallationId(): Promise<string> {
  try {
    const existing = await SecureStore.getItemAsync(INSTALLATION_KEY, KEYCHAIN)
    if (existing) return existing
  } catch {
    // Make a new one below.
  }
  const id = randomUUID()
  try {
    await SecureStore.setItemAsync(INSTALLATION_KEY, id, KEYCHAIN)
  } catch {
    // Used for this run only.
  }
  return id
}
