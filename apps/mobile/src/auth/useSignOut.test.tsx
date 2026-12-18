// @vitest-environment jsdom
/**
 * What leaving clears on this phone, through the real hooks and the real
 * stores over an in-memory `expo-sqlite/kv-store` (APP-798).
 */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  confirmAccount,
  diskScope,
  entryKey,
  setStoreForTests,
  writeEntry,
} from '../convex/lastKnown'
import { readAhLastPush, writeAhLastPush } from '../features/ah/ah-last-push'
import {
  readOpenCard,
  recordOpenCard,
} from '../features/loyalty-cards/card/open-card-store'
import {
  pendingPushRelease,
  registeredPush,
  rememberRegisteredPush,
} from '../features/notifications/push/push-device'
import {
  holdInviteCode,
  markInviteWithoutGroup,
  takeInviteCode,
  takeInviteWithoutGroup,
} from '../group/inviteLink'
import { readRetainedGroup, writeRetainedGroup } from '../group/retainedGroup'
import {
  readHeld,
  setHeldStoreForTests,
  writeHeld,
} from '../modules/notes/heldText'
import { mount, settle } from '../testing/dom'
import { useEndSession, useForgetAccount, useSignOut } from './useSignOut'

const state = vi.hoisted(() => ({
  map: new Map<string, string>(),
  released: [] as [string, unknown][],
  release: (): Promise<void> => Promise.resolve(),
  // What was still on the phone at each call of Clerk's `signOut`.
  signedOutWith: [] as string[][],
  // What Clerk's `signOut` and `setActive` were told, and how `signOut` went.
  signOutArgs: [] as unknown[],
  signOut: (): Promise<void> => Promise.resolve(),
  activated: [] as unknown[],
  // `undefined` is Clerk between sessions; `null` is nobody signed in.
  sessionId: 'sess_1' as string | null | undefined,
  watchForgotten: 0,
  widgetsCleared: 0,
}))

const store = vi.hoisted(() => ({
  getItemSync: (key: string) => state.map.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    state.map.set(key, value)
  },
  removeItemSync: (key: string) => {
    state.map.delete(key)
  },
  getAllKeysSync: () => [...state.map.keys()],
}))

// One object, read live, as Clerk's is.
const clerk = vi.hoisted(() => ({
  get session() {
    return state.sessionId ? { id: state.sessionId } : state.sessionId
  },
  signOut: (options: unknown) => {
    state.signedOutWith.push([...state.map.keys()])
    state.released.push(['clerk:signOut', options])
    state.signOutArgs.push(options)
    return state.signOut()
  },
  setActive: (options: unknown) => {
    state.activated.push(options)
    return Promise.resolve()
  },
}))

vi.mock('expo-sqlite/kv-store', () => ({ default: store }))
vi.mock('@clerk/expo', () => ({
  useClerk: () => clerk,
}))
vi.mock('convex/react', () => ({
  useMutation: (name: string) => (args: unknown) => {
    state.released.push([name, args])
    return state.release()
  },
}))
vi.mock('../convex/api', () => ({
  api: {
    notifications: { releaseDevice: 'notifications:releaseDevice' },
    watch: { forgetSession: 'watch:forgetSession' },
  },
}))
const ah = vi.hoisted(() => ({ forgotten: 0 }))
vi.mock('../features/ah/ah-session-store', () => ({
  clearAhSession: async () => {
    ah.forgotten += 1
  },
}))
vi.mock('../../modules/home-widgets', () => ({
  clearWidgetSnapshot: async () => {
    state.widgetsCleared += 1
  },
}))
vi.mock('../features/watch/pairing/watch-pairing-provider', () => ({
  forgetWatchOnThisPhone: () => {
    state.watchForgotten += 1
  },
}))

/** The push release calls, without the watch's and Clerk's. */
const releases = () =>
  state.released.filter(([name]) => name === 'notifications:releaseDevice')
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  Platform: { OS: 'ios' },
}))
vi.mock('expo-constants', () => ({ default: { expoConfig: null } }))
vi.mock('expo-notifications', () => ({ setNotificationHandler: () => {} }))

const registration = { token: 'ExponentPushToken[1]', sessionId: 'sess_1' }
const RELEASE_KEY = 'gather:push:release'
const entry = entryKey(diskScope('user_alex'), 'loyaltyCards:list', {}) ?? ''

const hooks = { useForgetAccount, useSignOut }
let view: ReturnType<typeof mount> | undefined

function leave(hook: keyof typeof hooks) {
  const useHook = hooks[hook]
  let run = () => {}
  function Leave() {
    run = useHook()
    return null
  }
  view = mount(<Leave />)
  act(() => run())
}

beforeEach(() => {
  state.map.clear()
  state.released = []
  state.release = () => Promise.resolve()
  state.signedOutWith = []
  state.signOutArgs = []
  state.signOut = () => Promise.resolve()
  state.activated = []
  state.sessionId = 'sess_1'
  state.watchForgotten = 0
  state.widgetsCleared = 0
  setStoreForTests(store as never)
  setHeldStoreForTests(store as never)
  writeHeld('user_alex:group_1:notes:n1', { body: { text: 'mine', over: [''] } })
  writeRetainedGroup('group_1')
  recordOpenCard({ cardId: 'card_1', groupId: 'group_1', groupSlug: 'home' })
  confirmAccount('user_alex')
  writeEntry(entry, [])
  rememberRegisteredPush(registration)
})

afterEach(() => {
  view?.unmount()
  view = undefined
  setStoreForTests(undefined)
  setHeldStoreForTests(undefined)
})

test.each(['useForgetAccount', 'useSignOut'] as const)(
  '%s clears the retained Group, the open card, the saved query copy and kept note text, and releases the push registration',
  async (hook) => {
    expect(readRetainedGroup()).toBe('group_1')
    expect(readHeld('user_alex:group_1:notes:n1')).toBeDefined()
    expect(readOpenCard()?.cardId).toBe('card_1')
    expect(state.map.has(entry)).toBe(true)
    expect(registeredPush()).toEqual(registration)

    leave(hook)

    // Everything goes at once; the release stays until the server confirms.
    expect([...state.map.keys()]).toEqual([RELEASE_KEY])
    expect(readHeld('user_alex:group_1:notes:n1')).toBeUndefined()
    expect(pendingPushRelease()).toEqual(registration)
    expect(releases()).toEqual([['notifications:releaseDevice', registration]])
    expect(state.watchForgotten).toBe(1)
    // The iPhone widgets show nobody's day (APP-1256).
    expect(state.widgetsCleared).toBe(1)

    await settle()
    expect(pendingPushRelease()).toBeNull()
  },
)

test.each(['useForgetAccount', 'useSignOut'] as const)(
  '%s keeps a release that did not reach the server, to send again',
  async (hook) => {
    state.release = () => Promise.reject(new Error('offline'))
    leave(hook)
    await settle()
    expect(pendingPushRelease()).toEqual(registration)
  },
)

test.each(['useForgetAccount', 'useSignOut'] as const)(
  '%s releases nothing when this phone registered nothing',
  (hook) => {
    state.map.delete('gather:push:registration')
    leave(hook)
    expect(releases()).toEqual([])
  },
)

test('useSignOut ends the watch keys of the session before the session (APP-658)', () => {
  leave('useSignOut')
  expect(state.released.map(([name]) => name)).toEqual([
    'watch:forgetSession',
    'notifications:releaseDevice',
    'clerk:signOut',
  ])
  expect(state.released[0]).toEqual(['watch:forgetSession', { sessionId: 'sess_1' }])
})

test('useForgetAccount asks the server nothing for the watch: the session is already gone', () => {
  leave('useForgetAccount')
  expect(state.released.map(([name]) => name)).toEqual(['notifications:releaseDevice'])
  expect(state.watchForgotten).toBe(1)
})

test('leaving forgets the AH login Naar AH kept on this phone (APP-1092)', () => {
  const before = ah.forgotten
  leave('useForgetAccount')
  expect(ah.forgotten).toBe(before + 1)
})

test('leaving forgets an invite link not yet used (APP-84)', () => {
  holdInviteCode('3fa9c01e')
  markInviteWithoutGroup()
  leave('useForgetAccount')
  expect(takeInviteCode()).toBeNull()
  expect(takeInviteWithoutGroup()).toBe(false)
})

test('leaving forgets when Naar AH last sent a list (APP-1185)', () => {
  writeAhLastPush('list-1', { at: 1, count: 3 })
  expect(readAhLastPush('list-1')).not.toBeNull()
  leave('useForgetAccount')
  expect(readAhLastPush('list-1')).toBeNull()
})

test('useSignOut ends the Clerk session once, after the clears', () => {
  leave('useSignOut')
  expect(state.signedOutWith).toEqual([[RELEASE_KEY]])
})

test('useSignOut ends only the session that is current when it runs (APP-824)', async () => {
  function Leave() {
    run = useSignOut()
    return null
  }
  let run = () => {}
  view = mount(<Leave />)
  state.sessionId = 'sess_2'
  act(() => run())
  await settle()
  expect(state.signOutArgs).toEqual([{ sessionId: 'sess_2' }])
  expect(state.activated).toEqual([])
})

test('useEndSession ends only the named session (APP-824)', () => {
  function Leave() {
    run = useEndSession()
    return null
  }
  let run: (sessionId: string) => void = () => {}
  view = mount(<Leave />)
  state.sessionId = null
  act(() => run('sess_1'))
  expect(state.signOutArgs).toEqual([{ sessionId: 'sess_1' }])
  expect(state.signedOutWith).toEqual([[RELEASE_KEY]])
})

test.each([null, undefined])(
  'useSignOut with no current session (%s) clears the phone and ends no other one (APP-824)',
  (sessionId) => {
    state.sessionId = sessionId
    leave('useSignOut')
    expect(state.signOutArgs).toEqual([])
    expect([...state.map.keys()]).toEqual([RELEASE_KEY])
  },
)

test('a sign-out Clerk refuses still leaves the account (APP-824)', async () => {
  state.signOut = () => {
    state.sessionId = undefined
    return Promise.reject(new Error('refused'))
  }
  leave('useSignOut')
  await settle()
  expect(state.activated).toEqual([{ session: null }])
})

test('a refused sign-out leaves a session that became current meanwhile alone (APP-824)', async () => {
  state.signOut = () => {
    state.sessionId = 'sess_2'
    return Promise.reject(new Error('refused'))
  }
  leave('useSignOut')
  await settle()
  expect(state.activated).toEqual([])
})

test('useForgetAccount leaves the Clerk session alone', async () => {
  leave('useForgetAccount')
  await settle()
  expect(state.signedOutWith).toEqual([])
})
