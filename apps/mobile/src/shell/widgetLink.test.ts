/** A widget's tap goes to the notification handoff with its Group (APP-1256). */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { redirectSystemPath } from '../../app/+native-intent'
import { openSheet } from '../components/openSheets'
import { clearPendingGroupLink, pendingGroupLink } from './pendingGroupLink'
import { widgetGroupLink } from './widgetLink'

vi.mock('expo-share-intent', () => ({
  getShareExtensionKey: () => 'gather-devShareKey',
}))

beforeEach(() => {
  vi.useFakeTimers()
  clearPendingGroupLink()
})
afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
})

test.each([
  ['gather://widget/g/jansen/recipes/r42', { groupSlug: 'jansen', segments: ['recipes', 'r42'] }],
  ['gather-dev:///widget/g/jansen/groceries', { groupSlug: 'jansen', segments: ['groceries'] }],
  ['gather://widget/g/a%20b/calendar/j9', { groupSlug: 'a b', segments: ['calendar', 'j9'] }],
])('reads %s', (path, link) => {
  expect(widgetGroupLink(path)).toEqual(link)
})

test.each([
  'gather://widget',
  'gather://widget/g/jansen/settings',
  'gather://widget/g/jansen/recipes/r42/edit',
  'gather://widgets/g/jansen/groceries',
  'gather://g/jansen/groceries',
  'https://evil.example/widget/g/jansen/groceries',
])('refuses %s', (path) => {
  expect(widgetGroupLink(path)).toBeNull()
})

test('a cold start opens the handoff with the link held', () => {
  expect(redirectSystemPath({ path: 'gather://widget/g/jansen/groceries', initial: true })).toBe('/open-notification')
  expect(pendingGroupLink()).toEqual({ groupSlug: 'jansen', segments: ['groceries'] })
})

test('a running app holds the link only once the sheets have closed', async () => {
  const sheet = openSheet(() => setTimeout(() => sheet.closed(), 100))
  const address = redirectSystemPath({ path: 'gather://widget/g/jansen/meal-planner/2026-12-18', initial: false })
  expect(pendingGroupLink()).toBeNull()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(await address).toBe('/open-notification')
  expect(pendingGroupLink()).toEqual({ groupSlug: 'jansen', segments: ['meal-planner', '2026-12-18'] })
})

test('an unknown widget address opens Home, in the Group it was in', () => {
  expect(redirectSystemPath({ path: 'gather://widget/g/jansen/settings', initial: false })).toBe('/')
  expect(redirectSystemPath({ path: 'gather://widget', initial: true })).toBe('/')
  expect(pendingGroupLink()).toBeNull()
})
