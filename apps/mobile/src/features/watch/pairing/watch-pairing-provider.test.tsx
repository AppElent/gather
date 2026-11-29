// @vitest-environment jsdom
/**
 * The phone keeps its Apple Watch paired (APP-658), through the real provider
 * with WatchConnectivity, Convex, Clerk and the Keychain replaced: the first
 * key goes to a watch with Gather, a restart hands the same key over again, a
 * Group switch moves the watch, and Ontkoppelen revokes the key, wipes the
 * watch and stops pairing by itself.
 */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount, until } from '../../../testing/dom'

const KEY_1 = `gw_${'1'.repeat(64)}`
const KEY_2 = `gw_${'2'.repeat(64)}`

const state = vi.hoisted(() => ({
  watch: {
    supported: true,
    activated: true,
    paired: true,
    watchAppInstalled: true,
    pending: false,
  } as Record<string, unknown>,
  contexts: [] as Record<string, unknown>[],
  pairs: [] as Record<string, unknown>[],
  revokes: [] as unknown[],
  devices: [] as { deviceId: string; lastSeenAt: number | null; createdAt: number }[],
  keychain: null as string | null,
  prefs: new Map<string, string>(),
  groupId: 'group_home',
  keys: [] as string[],
  authenticated: true,
  /** Holds `watch.pair` until released; `fail` makes the next one throw. */
  hold: null as Promise<void> | null,
  fail: false,
}))

const groups = [
  { _id: 'group_home', name: 'Home', slug: 'home', role: 'admin' },
  { _id: 'group_club', name: 'Club', slug: 'club', role: 'member' },
]

vi.mock('../../../../modules/watch-connectivity', () => ({
  getWatchState: () => state.watch,
  addWatchStateListener: () => ({ remove: () => {} }),
  updateWatchContext: async (context: Record<string, unknown>) => {
    state.contexts.push(context)
    return 'sent'
  },
}))
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1', sessionId: 'sess_1' }) }))
vi.mock('../../../convex/api', () => ({
  api: { watch: { pair: 'watch:pair', revoke: 'watch:revoke', devices: 'watch:devices' } },
}))
vi.mock('convex/react', () => ({
  useConvexAuth: () => ({ isAuthenticated: state.authenticated }),
  useMutation: (name: string) => async (args: Record<string, unknown>) => {
    if (name === 'watch:revoke') {
      state.revokes.push(args)
      state.devices = state.devices.filter((device) => device.deviceId !== args.deviceId)
      return null
    }
    if (state.hold) await state.hold
    if (state.fail) {
      state.fail = false
      throw new Error('offline')
    }
    state.pairs.push(args)
    const deviceId = `device_${state.pairs.length}`
    state.devices = [{ deviceId, lastSeenAt: null, createdAt: 1 }]
    return { deviceId, key: state.keys.shift(), siteUrl: 'https://example.convex.site' }
  },
}))
vi.mock('../../../convex/queries', () => ({
  // An anonymous read of the list would be `[]`; the provider must skip it.
  useLiveQuery: (_query: string, args: unknown) => (args === 'skip' ? undefined : state.devices),
}))
vi.mock('../../../group/GroupProvider', () => ({
  useGroup: () => ({ group: groups.find((each) => each._id === state.groupId), groups }),
}))
vi.mock('../../../prefs/moduleArrangement', () => ({
  useModuleArrangement: () => ({
    arrangement: { pinned: [{ id: 'loyalty-cards' }], groups: [{ modules: [{ id: 'groceries' }] }] },
  }),
}))
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => state.keychain,
  setItemAsync: async (_key: string, value: string) => {
    state.keychain = value
  },
  deleteItemAsync: async () => {
    state.keychain = null
  },
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }))
vi.mock('expo-sqlite/kv-store', () => ({
  default: {
    getItemSync: (key: string) => state.prefs.get(key) ?? null,
    setItemSync: (key: string, value: string) => state.prefs.set(key, value),
    removeItemSync: (key: string) => state.prefs.delete(key),
  },
}))

const { WatchPairingProvider, forgetWatchOnThisPhone, useWatchPairing } = await import(
  './watch-pairing-provider'
)

let view: ReturnType<typeof mount> | undefined
let current: ReturnType<typeof useWatchPairing> | undefined

function Probe() {
  current = useWatchPairing()
  return null
}

function open() {
  view = mount(
    <WatchPairingProvider>
      <Probe />
    </WatchPairingProvider>,
  )
}

beforeEach(() => {
  state.contexts = []
  state.pairs = []
  state.revokes = []
  state.devices = []
  state.keychain = null
  state.prefs.clear()
  state.groupId = 'group_home'
  state.keys = [KEY_1, KEY_2]
  state.authenticated = true
  state.hold = null
  state.fail = false
})

function rerender() {
  view?.rerender(
    <WatchPairingProvider>
      <Probe />
    </WatchPairingProvider>,
  )
}

afterEach(() => {
  view?.unmount()
  view = undefined
  current = undefined
})

test('pairs a watch with Gather and no key in the Current Group, and hands the key over', async () => {
  open()
  await until(() => state.contexts.length === 1)
  expect(state.pairs).toEqual([
    { groupSlug: 'home', installId: '00000000-0000-4000-8000-000000000001', sessionId: 'sess_1' },
  ])
  expect(state.contexts[0]).toEqual({
    deviceKey: KEY_1,
    siteUrl: 'https://example.convex.site',
    groupId: 'group_home',
    groupName: 'Home',
    moduleOrder: ['cards', 'groceries'],
  })
  expect(JSON.parse(state.keychain ?? '{}')).toMatchObject({ deviceId: 'device_1', key: KEY_1 })
  expect(current?.device?.deviceId).toBe('device_1')
})

test('hands the kept key over again after a restart, without a new one', async () => {
  open()
  await until(() => state.contexts.length === 1)
  view?.unmount()
  view = undefined

  open()
  await until(() => state.contexts.length === 2)
  expect(state.pairs).toHaveLength(1)
  expect(state.contexts[1]).toMatchObject({ deviceKey: KEY_1 })
})

test('does nothing for a watch without Gather', async () => {
  state.watch = { ...state.watch, watchAppInstalled: false }
  open()
  await until(() => current?.pairing !== undefined)
  expect(state.pairs).toEqual([])
  expect(state.contexts).toEqual([])
  state.watch = { ...state.watch, watchAppInstalled: true }
})

test('moves the watch when the Current Group switches', async () => {
  open()
  await until(() => state.contexts.length === 1)
  state.groupId = 'group_club'
  rerender()
  await until(() => state.contexts.length === 2)
  expect(state.pairs[1]).toMatchObject({ groupSlug: 'club' })
  expect(state.contexts[1]).toMatchObject({ deviceKey: KEY_2, groupId: 'group_club', groupName: 'Club' })
})

test('Ontkoppelen revokes the key, wipes the watch and does not pair again until asked', async () => {
  open()
  await until(() => state.contexts.length === 1)

  let done = false
  await act(async () => {
    done = (await current?.unpair()) ?? false
  })
  expect(done).toBe(true)
  expect(state.revokes).toEqual([{ deviceId: 'device_1' }])
  expect(state.contexts.at(-1)).toEqual({ unpaired: true })
  expect(state.keychain).toBeNull()
  await until(() => current?.optedOut === true && !current.busy)
  expect(state.pairs).toHaveLength(1)

  act(() => current?.retry())
  await until(() => state.pairs.length === 2)
  await until(() => state.contexts.at(-1)?.deviceKey === KEY_2)
})

test('sign-out wipes the watch and does not pair it again while the session ends', async () => {
  open()
  await until(() => state.contexts.length === 1)
  act(() => forgetWatchOnThisPhone())
  // `watch.forgetSession` lands: the server no longer lists the key.
  state.devices = []
  rerender()
  await until(() => state.keychain === null)
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(state.pairs).toHaveLength(1)
  expect(state.contexts.at(-1)).toEqual({ unpaired: true })
})

test('a lost Convex token reads as nothing revoked, so the watch keeps its key', async () => {
  open()
  await until(() => state.contexts.length === 1)
  state.authenticated = false
  state.devices = []
  rerender()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(state.contexts).toHaveLength(1)
  expect(state.keychain).not.toBeNull()
})

test('Try again clears only this account’s Ontkoppelen, never another’s', async () => {
  state.prefs.set('gather:watch:opted-out', 'user_other')
  state.keys = []
  open()
  // The pair fails (no key), so Try again is the way on.
  await until(() => current?.failed === true)
  act(() => current?.retry())
  expect(state.prefs.get('gather:watch:opted-out')).toBe('user_other')
})

test('a pairing on its way when the Member signs out never reaches the watch', async () => {
  let release = () => {}
  state.hold = new Promise((resolve) => {
    release = resolve
  })
  open()
  await until(() => current?.busy === true)
  act(() => forgetWatchOnThisPhone())
  await act(async () => release())
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(state.contexts).toEqual([{ unpaired: true }])
  expect(state.keychain).toBeNull()
})

test('Try again picks the Group that failed to be picked again', async () => {
  open()
  await until(() => state.contexts.length === 1)
  state.fail = true
  await act(async () => {
    await current?.choose('group_club' as never, null)
  })
  expect(current?.failedAction).toBe('pair')
  expect(current?.pairing?.groupId).toBe('group_home')

  act(() => current?.retry())
  await until(() => current?.pairing?.groupId === 'group_club' && !current.failed)
  expect(state.contexts.at(-1)).toMatchObject({ deviceKey: KEY_2, groupId: 'group_club' })
})
