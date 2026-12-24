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

// Each test starts a minute after the last, clear of its timestamps.
let clock = 0
beforeEach(() => {
  vi.useFakeTimers()
  clock += 60_000
  vi.setSystemTime(clock)
  notificationAsync.mockClear()
})
afterEach(() => vi.useRealTimers())

test('a set completed by the save that just played is one success', () => {
  haptics.itemSaved()
  haptics.setCompleted()
  expect(notificationAsync).toHaveBeenCalledTimes(1)
})

test('a set completed on its own plays its success', () => {
  haptics.setCompleted()
  expect(notificationAsync).toHaveBeenCalledTimes(1)
})

test('the done moment arriving before the save callback is still one success', () => {
  haptics.setCompleted()
  haptics.itemSaved()
  expect(notificationAsync).toHaveBeenCalledTimes(1)
})

test('a later save plays its own success', () => {
  haptics.setCompleted()
  vi.advanceTimersByTime(5000)
  haptics.itemSaved()
  expect(notificationAsync).toHaveBeenCalledTimes(2)
})

test('only the save that caused the done moment is folded into it', () => {
  haptics.setCompleted()
  haptics.itemSaved()
  haptics.itemSaved()
  expect(notificationAsync).toHaveBeenCalledTimes(2)
})
