// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import type { AvailabilityMode } from '../../../availability/state'
import { mount } from '../../../testing/dom'

const store = vi.hoisted(() => ({ copy: undefined as unknown, outbox: [] as unknown[] }))
vi.mock('../sync/grocery-offline-store', () => ({
  readCopy: () => store.copy,
  readOutbox: () => store.outbox,
  writeOutbox: () => true,
}))

const { useOfflineGroceries } = await import('./use-offline-groceries')

const copy = { groupId: 'g1', timeZone: 'Europe/Amsterdam', lists: [] }
const check = { id: 'c1', kind: 'check', taskId: 't1', listId: 'l1', groupId: 'g1' }

function harness(mode: AvailabilityMode, sessionLost: boolean) {
  const result = { current: undefined as unknown as ReturnType<typeof useOfflineGroceries> }
  function Probe() {
    result.current = useOfflineGroceries(mode, 'user_a', sessionLost)
    return null
  }
  mount(<Probe />)
  return result
}

afterEach(() => {
  store.copy = undefined
  store.outbox = []
  document.body.innerHTML = ''
})

test('reload picks up changes the running app queued before the fallback showed', () => {
  store.copy = copy
  const result = harness('connection-lost', true)
  expect(result.current.changes).toEqual([])
  // The grocery screens queue a check while the session still holds.
  store.outbox = [check]
  expect(result.current.changes).toEqual([])
  // The gate closes and draws the fallback.
  act(() => result.current.reload())
  expect(result.current.copy).toBe(copy)
  expect(result.current.changes).toEqual([check])
})
