/**
 * The kept pairing reads back field by field (APP-658): a value another build
 * wrote, or a damaged one, is no pairing rather than a crash.
 */
import { expect, test, vi } from 'vitest'

vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000000' }))
vi.mock('expo-sqlite/kv-store', () => ({ default: {} }))

const { readStoredPairing } = await import('./watch-pairing-store')

const pairing = {
  userId: 'user_1',
  sessionId: 'sess_1',
  deviceId: 'device_1',
  key: `gw_${'a'.repeat(64)}`,
  siteUrl: 'https://example.convex.site',
  groupId: 'group_home',
  groupName: 'Home',
  followedGroupId: 'group_home',
  groceryListId: 'list_1',
}

test('reads back what was kept', () => {
  expect(readStoredPairing(JSON.stringify(pairing))).toEqual(pairing)
  expect(readStoredPairing(JSON.stringify({ ...pairing, groceryListId: null }))?.groceryListId).toBeNull()
})

test('reads a damaged or partial value as no pairing', () => {
  expect(readStoredPairing(null)).toBeNull()
  expect(readStoredPairing('{')).toBeNull()
  expect(readStoredPairing(JSON.stringify({ ...pairing, key: '' }))).toBeNull()
  expect(readStoredPairing(JSON.stringify({ ...pairing, followedGroupId: undefined }))).toBeNull()
})
