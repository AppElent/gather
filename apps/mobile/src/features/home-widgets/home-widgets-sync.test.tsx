// @vitest-environment jsdom
/**
 * What the iPhone widgets are left showing (APP-1256): never another Group's
 * day, nothing after a refusal, and an "Updated" time that only moves while
 * the day is known to be current.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'
import type { WidgetAnswer } from './widget-snapshot'

const state = vi.hoisted(() => ({
  group: { slug: 'jansen', name: 'Familie Jansen', timeZone: 'Europe/Amsterdam' },
  answer: undefined as unknown,
  args: undefined as unknown,
  online: true,
  authenticated: true,
  prefs: new Map<string, string>(),
  writes: [] as { group: { name: string }; fetchedAt: number }[],
  clears: 0,
}))

vi.mock('expo-constants', () => ({ default: { expoConfig: { scheme: 'gather-dev' } } }))
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}))
vi.mock('convex/react', () => ({
  useConvexAuth: () => ({ isAuthenticated: state.authenticated }),
  useConvexConnectionState: () => ({ isWebSocketConnected: state.online }),
}))
vi.mock('../../convex/api', () => ({ api: { widgets: { snapshot: 'widgets.snapshot' } } }))
vi.mock('../../convex/queries', () => ({
  useLiveQuery: (_query: unknown, args: unknown) => {
    state.args = args
    return args === 'skip' ? undefined : state.answer
  },
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: state.group, groups: [state.group] }),
}))
vi.mock('../../i18n', () => ({ useI18n: () => ({ locale: 'nl' }) }))
vi.mock('../../modules/tasks/store', () => ({ useGroupToday: () => '2026-12-18' }))
vi.mock('../../prefs/localPreference', () => ({
  PREFERENCE_KEYS: { widgetsGroup: 'widgets-group' },
  lastGroceryListKey: (slug: string) => `last-list:${slug}`,
  readPreference: (key: string) => state.prefs.get(key) ?? null,
  writePreference: (key: string, value: string) => state.prefs.set(key, value),
  clearPreference: (key: string) => state.prefs.delete(key),
}))
vi.mock('../../../modules/home-widgets', () => ({
  homeWidgetsSupported: true,
  writeWidgetSnapshot: async (snapshot: (typeof state.writes)[number]) => {
    state.writes.push(snapshot)
    return true
  },
  clearWidgetSnapshot: async () => {
    state.clears += 1
  },
}))

vi.mock('./background-refresh', () => ({
  scheduleHomeWidgetsRefresh: async () => {},
}))

const { HomeWidgetsSync } = await import('./home-widgets-sync')

const day = (date: string) => ({
  date,
  events: [],
  tasks: [],
  taskCount: 0,
  overdueCount: 0,
  dinner: null,
})
const answerOf = (name: string): WidgetAnswer => ({
  version: 1,
  days: [day('2026-12-18'), day('2026-12-19')],
  groceries: { name, open: 1, items: ['Melk'] },
})

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000 })
  state.group = { slug: 'jansen', name: 'Familie Jansen', timeZone: 'Europe/Amsterdam' }
  state.answer = undefined
  state.online = true
  state.authenticated = true
  state.prefs.clear()
  state.writes = []
  state.clears = 0
})
afterEach(() => vi.useRealTimers())

test('writes the Group’s day, and another Group’s is cleared before its own', () => {
  state.prefs.set('widgets-group', 'jansen')
  state.answer = answerOf('Albert Heijn')
  const view = mount(<HomeWidgetsSync />)
  expect(state.clears).toBe(0)
  expect(state.writes.at(-1)?.group.name).toBe('Familie Jansen')
  expect(state.prefs.get('widgets-group')).toBe('jansen')

  // A switch: the new Group's answer is not there yet.
  state.group = { slug: 'wijn', name: 'Wijnclub', timeZone: 'Europe/Amsterdam' }
  state.answer = undefined
  const before = state.writes.length
  view.rerender(<HomeWidgetsSync />)
  expect(state.clears).toBe(1)
  expect(state.prefs.has('widgets-group')).toBe(false)
  expect(state.writes.length).toBe(before)
  view.unmount()
})

test('a refusal clears the widgets', () => {
  state.answer = null
  const view = mount(<HomeWidgetsSync />)
  expect(state.clears).toBeGreaterThan(0)
  expect(state.writes).toEqual([])
  view.unmount()
})

test('asks nothing while signed-in state is recovered, and clears nothing', () => {
  state.authenticated = false
  state.prefs.set('widgets-group', 'jansen')
  state.answer = null
  const view = mount(<HomeWidgetsSync />)
  expect(state.args).toBe('skip')
  expect(state.clears).toBe(0)
  view.unmount()
})

test('offline, the same day keeps its time; a changed one is stamped', () => {
  state.prefs.set('widgets-group', 'jansen')
  state.answer = answerOf('Albert Heijn')
  const view = mount(<HomeWidgetsSync />)
  expect(state.writes.at(-1)?.fetchedAt).toBe(1_000)

  vi.setSystemTime(9_000)
  state.online = false
  view.rerender(<HomeWidgetsSync />)
  expect(state.writes.at(-1)?.fetchedAt).toBe(1_000)

  // The app's own write, offline.
  state.answer = answerOf('Markt')
  view.rerender(<HomeWidgetsSync />)
  expect(state.writes.at(-1)?.fetchedAt).toBe(9_000)
  view.unmount()
})

test('a launch offline leaves the widgets on what they have', () => {
  state.prefs.set('widgets-group', 'jansen')
  state.online = false
  state.answer = answerOf('Albert Heijn')
  const view = mount(<HomeWidgetsSync />)
  expect(state.writes).toEqual([])
  expect(state.clears).toBe(0)
  view.unmount()
})
