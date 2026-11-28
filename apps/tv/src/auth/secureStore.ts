/**
 * The Clerk tokens in the Apple TV's keychain: this device only, never synced
 * through iCloud, readable after the first unlock (a TV has no lock screen).
 */
import * as SecureStore from 'expo-secure-store'
import type { ClerkTokens } from './deviceGrant'
import type { SessionStore } from './session'

const KEY = 'gather.tv.session'
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
}

function isTokens(value: unknown): value is ClerkTokens {
  if (!value || typeof value !== 'object') return false
  const tokens = value as Record<string, unknown>
  return (
    typeof tokens.accessToken === 'string' &&
    (tokens.refreshToken === null || typeof tokens.refreshToken === 'string') &&
    typeof tokens.expiresAt === 'number'
  )
}

export const secureSessionStore: SessionStore = {
  async load() {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS)
    if (!raw) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      return isTokens(parsed) ? parsed : null
    } catch {
      return null
    }
  },
  save: (tokens) => SecureStore.setItemAsync(KEY, JSON.stringify(tokens), OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
}
