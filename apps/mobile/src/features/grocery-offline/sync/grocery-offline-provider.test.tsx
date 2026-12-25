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
  /** A write the phone cannot keep, by its key and value. */
  failWrite: undefined as undefined | ((key: string, value: string) => boolean),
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
const { readOutbox, saveCopy } = await import('./grocery-offline-store')
const { overlayRows } = await import('./grocery-outbox')

function fakeStore() {
  const map = new Map<string, string>()
  return {
    getItemSync: (key: string) => map.get(key) ?? null,
    setItemSync: (key: string, value: string) => {
      if (state.failWrite?.(key, value)) throw new Error('disk full')
      map.set(key, value)
    },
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
  return { seen, rerender: () => view.rerender(app()), unmount: view.unmount }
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
  state.failWrite = undefined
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

/** An add of brood and its check, queued without signal: the row's id. */
function queueAddAndCheck(h: ReturnType<typeof harness>) {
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
  return row
}

test('once its add is answered, the check is sent for the item it became (APP-2128)', async () => {
  const h = harness()
  await settle()
  const row = queueAddAndCheck(h)
  state.answers = [
    { ok: true, taskId: 'task-brood' },
    { ok: true, taskId: 'task-brood' },
  ]
  connect(h, true)
  await until(() => h.seen.current.offline.changes.length === 0)
  expect(state.sent).toEqual([
    { changeId: 'k1', change: { kind: 'add', listId: 'l1', text: 'brood' } },
    { changeId: 'k2', change: { kind: 'check', taskId: 'task-brood' } },
  ])
  expect(h.seen.current.offline.settled.get(row)).toBe('task-brood')

  // Undo in Shopping after the sync still names the row: it reaches the item.
  connect(h, false)
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'uncheck', taskId: row },
    })
  })
  expect(readOutbox('user_a').map((each) => each.change)).toEqual([
    { kind: 'uncheck', taskId: 'task-brood' },
  ])
})

test('an older server that names no item keeps the check, and sends it as it was (APP-2178)', async () => {
  const h = harness()
  await settle()
  const row = queueAddAndCheck(h)
  // The check's answer is held, so the queue can be read while it is out.
  let answerCheck = (_answer: unknown) => {}
  const checkAnswered = new Promise((resolve) => {
    answerCheck = resolve
  })
  state.answers = [{ ok: true }, checkAnswered]
  connect(h, true)
  await until(() => state.sent.length === 2)
  expect(state.sent).toEqual([
    { changeId: 'k1', change: { kind: 'add', listId: 'l1', text: 'brood' } },
    { changeId: 'k2', change: { kind: 'check', taskId: row } },
  ])
  // The add is gone; its check is still kept on the phone, unchanged.
  expect(readOutbox('user_a').map((each) => [each.id, each.change])).toEqual([
    ['k2', { kind: 'check', taskId: row }],
  ])
  expect(h.seen.current.offline.settled.has(row)).toBe(false)

  await act(async () => answerCheck({ ok: true }))
  await until(() => h.seen.current.offline.changes.length === 0)
  expect(readOutbox('user_a')).toEqual([])
  expect(h.seen.current.offline.dropped).toEqual([])
})

test('a restart without signal shows an add settled before it, and still sends what did not (APP-2177)', async () => {
  saveCopy('user_a', {
    groupId: 'g1',
    groupSlug: 'home',
    groupName: 'Home',
    savedAt: 1,
    lists: [
      {
        list: { _id: 'l1' } as never,
        rows: [{ _id: 't1', listId: 'l1', title: 'melk', done: false, order: 1 }] as never,
      },
    ],
    recent: [],
  })
  const first = harness()
  await settle()
  act(() => {
    first.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'add', listId: 'l1', text: 'brood' },
    })
    first.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'melk',
      change: { kind: 'check', taskId: 't1' },
    })
  })
  // The add is answered; the signal goes while the check is out.
  state.answers = [{ ok: true, taskId: 'task-brood' }, new Promise(() => {})]
  connect(first, true)
  await until(() => state.sent.length === 2)
  expect(first.seen.current.offline.changes.map((each) => each.id)).toEqual(['k2'])
  first.unmount()

  // The phone restarts without signal, before the server's next copy.
  state.authenticated = false
  state.socket = false
  const second = harness()
  await settle()
  const { copy, changes } = second.seen.current.offline
  expect(second.seen.current.offline.settled.size).toBe(0)
  const shown = overlayRows(copy?.lists[0]?.rows ?? [], 'l1', changes)
  expect(shown.map((row) => [row._id, row.title, row.done])).toEqual([
    ['t1', 'melk', true],
    ['task-brood', 'brood', false],
  ])

  // The unsettled check is sent again once Convex is back.
  state.answers = [{ ok: true, taskId: 't1' }]
  connect(second, true)
  await until(() => second.seen.current.offline.changes.length === 0)
  expect(state.sent.map((each) => each.changeId)).toEqual(['k1', 'k2', 'k2'])
})

test('a refused add takes its check with it, and only the add is reported', async () => {
  const h = harness()
  await settle()
  const row = queueAddAndCheck(h)
  state.answers = [{ ok: false, dropped: 'key-reused' }]
  connect(h, true)
  await until(() => h.seen.current.offline.changes.length === 0)
  expect(state.sent.map((each) => each.changeId)).toEqual(['k1'])
  expect(h.seen.current.offline.dropped.map((each) => each.id)).toEqual(['k1'])
  // Its row is gone: a later tap on it queues nothing.
  connect(h, false)
  act(() => {
    h.seen.current.offline.enqueue({
      listId: 'l1',
      title: 'brood',
      change: { kind: 'uncheck', taskId: row },
    })
  })
  expect(readOutbox('user_a')).toEqual([])
})

test('an answered add whose removal is not kept stays first, its check unchanged', async () => {
  const h = harness()
  await settle()
  queueAddAndCheck(h)
  // Every write that would take k1 off the queue fails.
  state.failWrite = (_key, value) => value.includes('"k2"') && !value.includes('"k1"')
  state.answers = [{ ok: true, taskId: 'task-brood' }]
  connect(h, true)
  await until(() => state.sent.length === 1)
  // The run stopped, to try again later (`RETRY_MS`), not now.
  await settle(50)
  expect(state.sent.map((each) => each.changeId)).toEqual(['k1'])
  expect(readOutbox('user_a').map((each) => each.change)).toEqual([
    { kind: 'add', listId: 'l1', text: 'brood' },
    { kind: 'check', taskId: 'offline:k1' },
  ])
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
