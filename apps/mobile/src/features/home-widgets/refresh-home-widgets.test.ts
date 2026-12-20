/**
 * The widgets' background refresh (APP-1839): it writes the Group the widgets
 * already draw with a fresh "Updated" time, clears them on a sign-out or a
 * refusal, and leaves them alone when it cannot know.
 */
import { expect, test, vi } from 'vitest'

import {
  type RefreshDeps,
  refreshHomeWidgets,
} from './refresh-home-widgets'
import type { HomeSnapshot, WidgetAnswer } from './widget-snapshot'

const answer: WidgetAnswer = {
  version: 1,
  days: [
    {
      date: '2026-12-19',
      events: [],
      tasks: [],
      taskCount: 0,
      overdueCount: 0,
      dinner: { title: 'Stamppot', recipeId: null },
    },
  ],
  groceries: { name: 'Boodschappen', open: 2, items: ['Melk', 'Brood'] },
}

const jansen = { slug: 'jansen', name: 'Familie Jansen', timeZone: 'Europe/Amsterdam' }

function deps(overrides: Partial<RefreshDeps> = {}) {
  const state = { widgetsGroup: 'jansen' as string | null }
  const writes: HomeSnapshot[] = []
  const forget = vi.fn(() => {
    state.widgetsGroup = null
  })
  const snapshot = vi.fn<RefreshDeps['snapshot']>(async () => answer)
  const value: RefreshDeps = {
    widgetsGroup: () => state.widgetsGroup,
    token: async () => 'jwt',
    myGroups: async () => [jansen, { slug: 'club', name: 'Club' }],
    snapshot,
    groceryListId: (slug) => (slug === 'jansen' ? 'list1' : undefined),
    locale: () => 'nl',
    scheme: 'gather-dev',
    now: () => 1_766_100_000_000,
    write: async (written) => {
      writes.push(written as HomeSnapshot)
    },
    forget,
    ...overrides,
  }
  return { value, state, writes, forget, snapshot }
}

test('writes the widgets’ Group with the time of the background fetch', async () => {
  const { value, writes, snapshot, forget } = deps()
  expect(await refreshHomeWidgets(value)).toBe('written')
  expect(snapshot).toHaveBeenCalledWith('jwt', {
    groupSlug: 'jansen',
    today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    groceryListId: 'list1',
  })
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    fetchedAt: 1_766_100_000_000,
    locale: 'nl',
    timeZone: 'Europe/Amsterdam',
    group: { name: 'Familie Jansen', showName: true },
    groceries: { open: 2, link: 'gather-dev://widget/g/jansen/groceries' },
  })
  expect(forget).not.toHaveBeenCalled()
})

test('does nothing when the widgets draw no Group', async () => {
  const token = vi.fn(async () => 'jwt')
  const { value, state, writes } = deps({ token })
  state.widgetsGroup = null
  expect(await refreshHomeWidgets(value)).toBe('nothing')
  expect(token).not.toHaveBeenCalled()
  expect(writes).toHaveLength(0)
})

test('signed out: clears the widgets and asks Convex nothing', async () => {
  const { value, writes, forget, snapshot } = deps({ token: async () => null })
  expect(await refreshHomeWidgets(value)).toBe('cleared')
  expect(forget).toHaveBeenCalledOnce()
  expect(snapshot).not.toHaveBeenCalled()
  expect(writes).toHaveLength(0)
})

test('a Group the person is no longer in clears the widgets', async () => {
  const { value, writes, forget, snapshot } = deps({
    myGroups: async () => [{ slug: 'club', name: 'Club' }],
  })
  expect(await refreshHomeWidgets(value)).toBe('cleared')
  expect(snapshot).not.toHaveBeenCalled()
  expect(forget).toHaveBeenCalledOnce()
  expect(writes).toHaveLength(0)
})

test('a refused read clears the widgets', async () => {
  const { value, writes, forget } = deps({ snapshot: async () => null })
  expect(await refreshHomeWidgets(value)).toBe('cleared')
  expect(forget).toHaveBeenCalledOnce()
  expect(writes).toHaveLength(0)
})

test('an unknown token or a failed call leaves the snapshot as it was', async () => {
  for (const overrides of [
    { token: async () => Promise.reject(new Error('Clerk did not load')) },
    { myGroups: async () => Promise.reject(new Error('offline')) },
    { snapshot: async () => Promise.reject(new Error('offline')) },
  ] satisfies Partial<RefreshDeps>[]) {
    const { value, writes, forget } = deps(overrides)
    expect(await refreshHomeWidgets(value)).toBe('failed')
    expect(forget).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)
  }
})

test('a Group switch while the read was out wins: nothing is written', async () => {
  const { value, state, writes, forget } = deps()
  value.snapshot = async () => {
    state.widgetsGroup = 'club'
    return answer
  }
  expect(await refreshHomeWidgets(value)).toBe('nothing')
  expect(writes).toHaveLength(0)
  expect(forget).not.toHaveBeenCalled()
})
