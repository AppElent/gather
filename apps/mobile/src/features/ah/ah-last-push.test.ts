/** When this phone last put a list on Mijn lijst (APP-1185). */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ map: new Map<string, string>() }))
vi.mock('expo-sqlite/kv-store', () => ({
  default: {
    getItemSync: (key: string) => state.map.get(key) ?? null,
    setItemSync: (key: string, value: string) => state.map.set(key, value),
    removeItemSync: (key: string) => state.map.delete(key),
  },
}))

import {
  ahPushWhen,
  forgetAhPushes,
  readAhLastPush,
  writeAhLastPush,
} from './ah-last-push'

beforeEach(() => state.map.clear())

describe('the last push', () => {
  test('is kept per list, and forgotten together', () => {
    expect(readAhLastPush('a')).toBeNull()
    writeAhLastPush('a', { at: 1, count: 3 })
    writeAhLastPush('b', { at: 2, count: 1 })
    writeAhLastPush('a', { at: 3, count: 4 })
    expect(readAhLastPush('a')).toEqual({ at: 3, count: 4 })
    expect(readAhLastPush('b')).toEqual({ at: 2, count: 1 })
    forgetAhPushes()
    expect(readAhLastPush('a')).toBeNull()
    expect(state.map.size).toBe(0)
  })

  test('an unreadable value is no push', () => {
    writeAhLastPush('a', { at: 1, count: 3 })
    const [key] = state.map.keys()
    for (const raw of ['{', 'null', '[]', '{"a":{"at":"x","count":1}}']) {
      state.map.set(key as string, raw)
      expect(readAhLastPush('a')).toBeNull()
    }
  })
})

test('says today, yesterday, or the day', () => {
  const now = new Date(2026, 11, 10, 18, 0).getTime()
  const words = { today: 'vandaag', yesterday: 'gisteren' }
  const when = (at: Date) => ahPushWhen(at.getTime(), now, 'nl', words)
  expect(when(new Date(2026, 11, 10, 17, 42))).toBe('vandaag 17:42')
  expect(when(new Date(2026, 11, 9, 23, 5))).toBe('gisteren 23:05')
  expect(when(new Date(2026, 11, 8, 9, 5))).toMatch(/^8 dec\.? 0?9:05$/)
})
