// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../testing/dom'
import {
  AvailabilityProvider,
  SPLASH_TIMEOUT_MS,
  useAvailability,
} from './AvailabilityProvider'

const clerk = vi.hoisted(() => ({
  status: 'error' as 'error' | 'ready',
  loaded: true,
  load: vi.fn(async () => {}),
  reloadInitialResources: vi.fn(async () => {}),
  sessionReload: vi.fn(async () => {}),
}))

vi.mock('@clerk/expo', () => ({
  useAuth: () => ({
    isLoaded: clerk.loaded,
    isSignedIn: clerk.loaded ? true : undefined,
  }),
  useClerk: () => ({ status: clerk.status }),
  useSession: () => ({ session: { reload: clerk.sessionReload } }),
  getClerkInstance: () => ({
    load: clerk.load,
    __internal_reloadInitialResources: clerk.reloadInitialResources,
  }),
}))

vi.mock('convex/react', () => ({
  useConvexAuth: () => ({ isAuthenticated: false }),
  useConvexConnectionState: () => ({
    isWebSocketConnected: false,
    hasEverConnected: false,
  }),
}))

vi.mock('../auth/config', () => ({ publishableKey: 'pk_test_x' }))

const reach = vi.hoisted(() => ({
  unreachable: vi.fn(async (_timeoutMs: number) => false),
}))
vi.mock('./reachability', () => ({ backendUnreachable: reach.unreachable }))

let current: ReturnType<typeof useAvailability> | undefined

function Probe() {
  current = useAvailability()
  return null
}

beforeEach(() => {
  reach.unreachable.mockReset()
  reach.unreachable.mockResolvedValue(false)
  clerk.loaded = true
  clerk.load.mockClear()
  clerk.reloadInitialResources.mockClear()
  clerk.sessionReload.mockClear()
})

afterEach(() => {
  document.body.innerHTML = ''
  current = undefined
})

// The bug (APP-234): retry called `load()` with no options, which on a native
// build re-ran Clerk from its browser defaults (`standardBrowser: true`)
// while it was in `error`, and did nothing once it was loaded.
test.each(['error', 'ready'] as const)(
  'Try again reloads Clerk the native way when Clerk is %s, never through load()',
  async (status) => {
    clerk.status = status
    mount(
      <AvailabilityProvider>
        <Probe />
      </AvailabilityProvider>,
    )

    act(() => current?.retry())
    expect(current?.retrying).toBe(true)
    await settle()

    expect(clerk.load).not.toHaveBeenCalled()
    expect(clerk.reloadInitialResources).toHaveBeenCalledTimes(1)
    expect(clerk.sessionReload).toHaveBeenCalledTimes(1)
    expect(current?.retrying).toBe(false)
  },
)

test('a failed reload ends the retry, so Try again can be pressed again', async () => {
  clerk.status = 'error'
  clerk.reloadInitialResources.mockRejectedValueOnce(new Error('offline'))
  mount(
    <AvailabilityProvider>
      <Probe />
    </AvailabilityProvider>,
  )

  act(() => current?.retry())
  await settle()
  expect(current?.retrying).toBe(false)
  expect(clerk.sessionReload).not.toHaveBeenCalled()

  act(() => current?.retry())
  await settle()
  expect(clerk.reloadInitialResources).toHaveBeenCalledTimes(2)
})

// APP-2128: opened without signal, the fallback shows as soon as the phone
// knows the backend cannot be reached, not after the splash timeout.
test('a start-up the phone knows is offline is unavailable at once', async () => {
  clerk.status = 'error'
  reach.unreachable.mockResolvedValue(true)
  mount(
    <AvailabilityProvider>
      <Probe />
    </AvailabilityProvider>,
  )
  await settle()
  expect(reach.unreachable).toHaveBeenCalledWith(SPLASH_TIMEOUT_MS)
  expect(current?.mode).toBe('unavailable')
})

// The gate showed for a moment before the fallback: the phone knew it was
// offline before Clerk had restored the account the fallback belongs to.
test('a start-up known to be offline still waits for Clerk to restore the account', async () => {
  clerk.status = 'error'
  clerk.loaded = false
  reach.unreachable.mockResolvedValue(true)
  const { rerender } = mount(
    <AvailabilityProvider>
      <Probe />
    </AvailabilityProvider>,
  )
  await settle()
  expect(current?.mode).toBe('splash')

  clerk.loaded = true
  rerender(
    <AvailabilityProvider>
      <Probe />
    </AvailabilityProvider>,
  )
  await settle()
  expect(current?.mode).toBe('unavailable')
})

test('a start-up that is not known to be offline waits for the splash timeout', async () => {
  vi.useFakeTimers()
  try {
    clerk.status = 'error'
    mount(
      <AvailabilityProvider>
        <Probe />
      </AvailabilityProvider>,
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPLASH_TIMEOUT_MS - 1)
    })
    expect(current?.mode).toBe('splash')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(current?.mode).toBe('unavailable')
  } finally {
    vi.useRealTimers()
  }
})
