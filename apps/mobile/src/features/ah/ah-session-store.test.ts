/**
 * The AH login kept on this phone (APP-1092) reads back field by field: a
 * value another build wrote, or a damaged one, is no login rather than a crash.
 */
import { expect, test, vi } from 'vitest'

vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }))

const { readStoredAhSession } = await import('./ah-session-store')

const session = {
  userId: 'user_1',
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: 1,
  linkedAt: 2,
}

test('reads back what was kept', () => {
  expect(readStoredAhSession(JSON.stringify(session))).toEqual(session)
})

test('reads a damaged or partial value as no login', () => {
  expect(readStoredAhSession(null)).toBeNull()
  expect(readStoredAhSession('{')).toBeNull()
  expect(readStoredAhSession(JSON.stringify({ ...session, refreshToken: '' }))).toBeNull()
  expect(readStoredAhSession(JSON.stringify({ ...session, expiresAt: '1' }))).toBeNull()
  expect(readStoredAhSession(JSON.stringify({ ...session, userId: undefined }))).toBeNull()
})
