// @vitest-environment jsdom
/**
 * The outbox provider (APP-1255, APP-2128) through React: what it keeps
 * without signal, how it sends once Convex is back, what it reports, and the
 * offline flag a short reconnect does not raise.
 */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { confirmAccount, setStoreForTests } from '../../../convex/lastKnown'
import { mount, settle, until } from '../../../testing/dom'

const state = vi.hoisted(() => ({
  authenticated: false,
  socket: false,
  answers: [] as unknown[],
  sent: [] as { changeId: string; change: unknown }[],
  key: 0,
  // One function, as Convex's `useMutation` keeps it across renders.
  apply: async (args: { changeId: string; change: unknown }) => {
    state.sent.push({ changeId: args.changeId, change: args.change })
    return state.answers.shift() ?? { ok: true }
  },
}))

vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_a' }) }))
vi.mock('convex/react', () => ({
  useConvexAuth: () => ({ isAuthenticated: state.authenticated }),
  useConvexConnectionState: () => ({ isWebSocketConnected: state.socket }),
  useMutation: () => state.apply,
}))
vi.mock('../../../convex/api', () => ({
  api: {
    groups: { myGroups: 'groups:myGroups' },
    groceryChanges: { apply: 'groceryChanges:apply' },
    taskLists: { list: 'taskLists:list' },
    tasks: { listByList: 'tasks:listByList', recentGroceries: 'tasks:recentGroceries' },
  },
}))
vi.mock('../../../convex/queries', () => ({
  useLiveQuery: () => undefined,
  useLiveQueries: () => ({}),
}))
vi.mock('../../../group/GroupProvider', () => ({
  useGroup: () => ({
    group: { _id: 'g1', slug: 'home', name: 'Home', timeZone: 'Europe/Amsterdam' },
  }),
}))
vi.mock('../../../ui/composer-drafts', () => ({
  newSaveKey: () => `k${++state.key}`,
}))

const { GroceryOfflineProvider, GroceryOutboxProvider, useDroppedElsewhere } =
  await import('./grocery-offline-provider')
const { useGroceryOffline } = await import('./grocery-offline-context')
const { OFFLINE_BANNER_DELAY_MS } = await import('../../../availability/useLostFor')
const { readOutbox } = await import('./grocery-offline-store')

function fakeStore() {
  const map = new Map<string, string>()
  return {
    getItemSync: (key: string) => map.get(key) ?? null,
    setItemSync: (key: string, value: string) => void map.set(key, value),
    removeItemSync: (key: string) => void map.delete(key),
    getAllKeysSync: () => [...map.keys()],
  }
}

type Seen = {
  offline: ReturnType<typeof useGroceryOffline>
  elsewhere: ReturnType<typeof useDroppedElsewhere>
}

function harness() {
  const seen = { current: undefined as unknown as Seen }
  function Probe() {
    seen.current = { offline: useGroceryOffline(), elsewhere: useDroppedElsewhere() }
    return null
  }
  const app = () => (
    <GroceryOutboxProvider>
      <GroceryOfflineProvider>
        <Probe />
      </GroceryOfflineProvider>
    </GroceryOutboxProvider>
  )
  const view = mount(app())
  return { seen, rerender: () => view.rerender(app()) }
}

const connect = (h: ReturnType<typeof harness>, on: boolean) => {
  state.authenticated = on
  state.socket = on
  h.rerender()
}

beforeEach(() => {
  setStoreForTests(fakeStore() as never)
  confirmAccount('user_a')
  state.authenticated = false
  state.socket = false
  state.answers = []
  state.sent = []
  state.key = 0
})

afterEach(() => {
  setStoreForTests(undefined)
  document.body.innerHTML = ''
  vi.useRealTimers()
})

test('without signal a change is kept on the phone, and sent in order once Convex is back', async () => {
  const h = harness()
  await settle()
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'melk',
      change: { kind: 'check', taskId: 't1' },
    })
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'add', listId: 'l1', text: 'brood' },
    })
  })
  expect(readOutbox('user_a').map((each) => each.id)).toEqual(['k1', 'k2'])
  expect(h.seen.current.offline.changes).toHaveLength(2)
  expect(state.sent).toEqual([])

  connect(h, true)
  await until(() => h.seen.current.offline.changes.length === 0)
  expect(state.sent.map((each) => each.changeId)).toEqual(['k1', 'k2'])
  expect(readOutbox('user_a')).toEqual([])
})

test('a waiting add checked off is sent after it, and Undo of the add takes both back', async () => {
  const h = harness()
  await settle()
  let row = ''
  act(() => {
    row = h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'add', listId: 'l1', text: 'brood' },
    })
  })
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'check', taskId: row },
    })
  })
  expect(h.seen.current.offline.changes.map((each) => each.change)).toEqual([
    { kind: 'add', listId: 'l1', text: 'brood' },
    { kind: 'check', taskId: 'offline:k1' },
  ])
  act(() => {
    expect(h.seen.current.offline.cancel(row)).toBe(true)
  })
  expect(h.seen.current.offline.changes).toEqual([])
  expect(readOutbox('user_a')).toEqual([])
})

test('a refusal is reported over other screens until a grocery list has shown it', async () => {
  const h = harness()
  await settle()
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'melk',
      change: { kind: 'check', taskId: 't1' },
    })
  })
  state.answers = [{ ok: false, dropped: 'removed' }]
  connect(h, true)
  await until(() => h.seen.current.offline.dropped.length === 1)
  expect(h.seen.current.offline.dropped[0]).toMatchObject({ title: 'melk', reason: 'removed' })
  expect(h.seen.current.elsewhere.unseen).toHaveLength(1)

  // Seen on a grocery list: gone elsewhere, still on the list.
  act(() => h.seen.current.offline.seeDropped())
  expect(h.seen.current.elsewhere.unseen).toEqual([])
  expect(h.seen.current.offline.dropped).toHaveLength(1)

  act(() => h.seen.current.offline.dismissDropped())
  expect(h.seen.current.offline.dropped).toEqual([])
})

test('dismissed elsewhere, a refusal is gone from the list too', async () => {
  const h = harness()
  await settle()
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'melk',
      change: { kind: 'check', taskId: 't1' },
    })
  })
  state.answers = [{ ok: false, dropped: 'list-gone' }]
  connect(h, true)
  await until(() => h.seen.current.elsewhere.unseen.length === 1)
  act(() => h.seen.current.elsewhere.dismiss())
  expect(h.seen.current.offline.dropped).toEqual([])
})

test('a reconnect shorter than the delay never raises the offline flag', async () => {
  vi.useFakeTimers()
  state.authenticated = true
  state.socket = true
  const h = harness()
  expect(h.seen.current.offline.offline).toBe(false)

  connect(h, false)
  expect(h.seen.current.offline.connected).toBe(false)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS - 100)
  })
  expect(h.seen.current.offline.offline).toBe(false)
  connect(h, true)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS)
  })
  expect(h.seen.current.offline.offline).toBe(false)

  // A real loss of signal shows it after the delay, and clears at once.
  connect(h, false)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS)
  })
  expect(h.seen.current.offline.offline).toBe(true)
  connect(h, true)
  expect(h.seen.current.offline.offline).toBe(false)
})
