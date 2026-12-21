// @vitest-environment jsdom
/**
 * Home's sheet after an update (APP-1956): once per version, never for a
 * version the App Store does not have yet, nothing offline, and nothing a
 * phone could not remember having shown.
 */
import { createElement } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import feed from '../../../../../packages/core/src/__fixtures__/whatsNew/gather-feed.json'
import { mount, settle } from '../../testing/dom'

const state = vi.hoisted(() => ({
  version: '1.0.0' as string | undefined,
  stored: new Map<string, string>(),
  writable: true,
}))
vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return { version: state.version }
    },
  },
}))
vi.mock('../../prefs/localPreference', () => ({
  PREFERENCE_KEYS: { whatsNewSeen: 'gather:whats-new:seen' },
  readPreference: (key: string) => state.stored.get(key) ?? null,
  writePreference: (key: string, value: string) => {
    if (state.writable) state.stored.set(key, value)
  },
}))

import {
  resetReleaseNoticeForTests,
  useReleaseNotice,
} from './use-release-notice'
import { resetWhatsNewForTests } from './use-whats-new'

const SEEN = 'gather:whats-new:seen'
const fetchFeed = vi.spyOn(globalThis, 'fetch')
let shown: string | null = null

function Probe({ ready }: { ready: boolean }) {
  shown = useReleaseNotice(ready).release?.id ?? null
  return null
}

beforeEach(() => {
  state.version = '1.0.0'
  state.stored.clear()
  state.writable = true
  shown = null
  resetReleaseNoticeForTests()
  resetWhatsNewForTests()
  fetchFeed.mockReset()
  fetchFeed.mockImplementation(async () => Response.json(feed))
})
afterEach(() => {
  document.body.innerHTML = ''
})

test('shows the version this phone runs once, and remembers it', async () => {
  state.stored.set(SEEN, '0.9.0@2026-10-01')
  const first = mount(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBe('1.0.0')
  expect(state.stored.get(SEEN)).toMatch(/^1\.0\.0@/)
  first.unmount()

  // The next launch, same version: nothing.
  resetReleaseNoticeForTests()
  mount(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBeNull()
})

test('never shows a version the App Store does not have yet', async () => {
  state.version = '1.1.0'
  mount(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBeNull()
  expect(state.stored.has(SEEN)).toBe(false)
})

test('waits while Home is covered or the name prompt asks', async () => {
  const probe = mount(createElement(Probe, { ready: false }))
  await settle()
  expect(fetchFeed).not.toHaveBeenCalled()
  probe.rerender(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBe('1.0.0')
})

test('shows nothing offline, and tries again on a later visit', async () => {
  fetchFeed.mockRejectedValueOnce(new TypeError('Network request failed'))
  const first = mount(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBeNull()
  first.unmount()
  mount(createElement(Probe, { ready: true }))
  await settle()
  expect(shown).toBe('1.0.0')
})

test('shows nothing it could not remember, rather than on every launch', async () => {
  state.writable = false
  mount(createElement(Probe, { ready: true }))
  await settle()
  expect(fetchFeed).toHaveBeenCalled()
  expect(shown).toBeNull()
})
