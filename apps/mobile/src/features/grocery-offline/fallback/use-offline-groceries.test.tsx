// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import type { AvailabilityMode } from '../../../availability/state'
import { mount } from '../../../testing/dom'

const store = vi.hoisted(() => ({
  copy: undefined as unknown,
  outbox: [] as unknown[],
  writable: true,
  key: 0,
}))
vi.mock('../sync/grocery-offline-store', () => ({
  readCopy: () => store.copy,
  readOutbox: () => store.outbox,
  writeOutbox: (_account: string, next: unknown[]) => {
    if (!store.writable) return false
    store.outbox = next
    return true
  },
}))
vi.mock('../../../ui/composer-drafts', () => ({ newSaveKey: () => `k${++store.key}` }))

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
  store.writable = true
  store.key = 0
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

// APP-2128: the fallback beyond reload.
test('a change made in the fallback goes into the stored outbox, in its Group', () => {
  store.copy = copy
  const result = harness('unavailable', false)
  let kept = false
  act(() => {
    kept = result.current.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'add', listId: 'l1', text: 'brood' },
    })
  })
  expect(kept).toBe(true)
  expect(store.outbox).toMatchObject([
    { id: 'k1', groupId: 'g1', change: { kind: 'add', text: 'brood' } },
  ])
  expect(result.current.changes).toBe(store.outbox)
})

test('a waiting add checked off and unchecked again leaves only the add', () => {
  store.copy = copy
  const result = harness('unavailable', false)
  const row = { listId: 'l1', title: 'brood' }
  act(() => {
    result.current.enqueue({ ...row, change: { kind: 'add', listId: 'l1', text: 'brood' } })
  })
  act(() => {
    result.current.enqueue({ ...row, change: { kind: 'check', taskId: 'offline:k1' } })
  })
  expect(result.current.changes.map((each) => each.change.kind)).toEqual(['add', 'check'])
  act(() => {
    result.current.enqueue({ ...row, change: { kind: 'uncheck', taskId: 'offline:k1' } })
  })
  expect(result.current.changes.map((each) => each.change.kind)).toEqual(['add'])
})

test('a change the phone cannot keep, or refuses offline, is answered false', () => {
  store.copy = copy
  // A repeating item's check already sent: its uncheck needs a connection.
  store.outbox = [
    { ...check, change: { kind: 'check', taskId: 't1' }, sent: true, repeats: true },
  ]
  const result = harness('unavailable', false)
  let kept = true
  act(() => {
    kept = result.current.enqueue({
      listId: 'l1',
      title: 'melk',
      change: { kind: 'uncheck', taskId: 't1' },
    })
  })
  expect(kept).toBe(false)
  store.writable = false
  act(() => {
    kept = result.current.enqueue({
      listId: 'l1',
      title: 'kaas',
      change: { kind: 'check', taskId: 't2' },
    })
  })
  expect(kept).toBe(false)
  expect(store.outbox).toHaveLength(1)
})

test('the copy shown stays while Try again waits, and goes once connected', () => {
  store.copy = copy
  const view = { mode: 'unavailable' as AvailabilityMode }
  const result = { current: undefined as unknown as ReturnType<typeof useOfflineGroceries> }
  function Probe() {
    result.current = useOfflineGroceries(view.mode, 'user_a')
    return null
  }
  const mounted = mount(<Probe />)
  expect(result.current.copy).toBe(copy)
  view.mode = 'splash'
  mounted.rerender(<Probe />)
  expect(result.current).toMatchObject({ copy, retrying: true })
  view.mode = 'connected'
  mounted.rerender(<Probe />)
  expect(result.current.copy).toBeUndefined()
  expect(result.current.changes).toEqual([])
})

test('nothing without an account Clerk restored', () => {
  store.copy = copy
  const result = { current: undefined as unknown as ReturnType<typeof useOfflineGroceries> }
  function Probe() {
    result.current = useOfflineGroceries('unavailable', null)
    return null
  }
  mount(<Probe />)
  expect(result.current.copy).toBeUndefined()
  expect(
    result.current.enqueue({ listId: 'l1', title: 'x', change: { kind: 'add', listId: 'l1', text: 'x' } }),
  ).toBe(false)
})
