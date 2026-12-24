import { clockTime } from '@gather/core/home-today'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { parseStoreClock, railNow } from './store-clock'

describe('parseStoreClock', () => {
  test('reads a 24-hour time and pads the hour', () => {
    expect(parseStoreClock('09:41')).toBe('09:41')
    expect(parseStoreClock('9:41')).toBe('09:41')
    expect(parseStoreClock(' 23:59 ')).toBe('23:59')
  })

  test('ignores an unset or malformed value', () => {
    expect(parseStoreClock(undefined)).toBeNull()
    expect(parseStoreClock('')).toBeNull()
    expect(parseStoreClock('24:00')).toBeNull()
    expect(parseStoreClock('9:41 AM')).toBeNull()
    expect(parseStoreClock('1')).toBeNull()
  })
})

describe('railNow', () => {
  const now = Date.UTC(2026, 11, 24, 4, 35)

  test('follows the Group clock when nothing is pinned', () => {
    expect(railNow(now, 'Europe/Amsterdam', null)).toBe(
      clockTime(now, 'Europe/Amsterdam'),
    )
    expect(railNow(now, 'Europe/Amsterdam', null)).toBe('05:35')
  })

  test('shows the pinned time instead', () => {
    expect(railNow(now, 'Europe/Amsterdam', '09:41')).toBe('09:41')
  })
})

describe('STORE_CLOCK', () => {
  // The module reads the variable once, at import.
  beforeEach(() => vi.resetModules())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  test('is read in a development build', async () => {
    vi.stubGlobal('__DEV__', true)
    vi.stubEnv('EXPO_PUBLIC_STORE_CLOCK', '09:41')
    const { STORE_CLOCK } = await import('./store-clock')
    expect(STORE_CLOCK).toBe('09:41')
  })

  test('is never read in a release build', async () => {
    vi.stubGlobal('__DEV__', false)
    vi.stubEnv('EXPO_PUBLIC_STORE_CLOCK', '09:41')
    const { STORE_CLOCK } = await import('./store-clock')
    expect(STORE_CLOCK).toBeNull()
  })
})
