/**
 * The Clerk tokens and the TV key (APP-1006) in the Apple TV's keychain: this
 * device only, never synced through iCloud, readable after the first unlock (a
 * TV has no lock screen). One JSON item: the token fields and `tvKey`.
 */
import * as SecureStore from 'expo-secure-store'
import { readStoredSession, type SessionStore } from './session'

const KEY = 'gather.tv.session'
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
}

export const secureSessionStore: SessionStore = {
  load: async () => readStoredSession(await SecureStore.getItemAsync(KEY, OPTIONS)),
  save: ({ tokens, tvKey }) =>
    SecureStore.setItemAsync(KEY, JSON.stringify({ ...tokens, tvKey }), OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
}
