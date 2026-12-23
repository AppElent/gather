/**
 * Finishing a set right after the save that finished it buzzes once (APP-1260).
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const { notificationAsync } = vi.hoisted(() => ({
  notificationAsync: vi.fn(() => Promise.resolve()),
}))
vi.mock('expo-haptics', () => ({
  notificationAsync,
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
  AndroidHaptics: {},
}))

const { haptics } = await import('./haptics')

beforeEach(() => {
  vi.useFakeTimers()
  notificationAsync.mockClear()
})
afterEach(() => vi.useRealTimers())

test('a set completed by the save that just played is one success', () => {
  haptics.itemSaved()
  haptics.setCompleted()
  expect(notificationAsync).toHaveBeenCalledTimes(1)
})

test('a set completed on its own plays its success', () => {
  vi.advanceTimersByTime(5000)
  haptics.setCompleted()
  expect(notificationAsync).toHaveBeenCalledTimes(1)
})
