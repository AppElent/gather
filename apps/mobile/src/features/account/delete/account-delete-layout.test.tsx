// @vitest-environment jsdom
/**
 * #233 at the place it was lost: the signed-in layout. The gates are stubbed
 * as what they do here — `GroupProvider` draws its no-Group screen instead of
 * the stack once the purge empties the Group list — and the real layout
 * decides whether a Clerk refusal survives that. Moving the deletion below
 * either gate fails this.
 */
import { act, type ReactNode, useEffect, useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import AppLayout from '../../../../app/(app)/_layout'
import { mount, settle } from '../../../testing/dom'
import {
  type AccountDeleteValue,
  useAccountDelete,
} from './account-delete-provider'

const state = vi.hoisted(() => ({
  alerts: [] as [string, string][],
  // The buttons of the last alert, to answer it as the person would.
  buttons: [] as { text?: string; onPress?: () => void }[],
  recentSignIn: true,
  purges: 0,
  clerk: null as null | { reject: (cause: unknown) => void },
  purged: null as null | (() => void),
  emptyGroups: null as null | (() => void),
  // Clerk's session, as `useAuth` reports it: signing out re-renders every
  // reader, which unmounts the signed-in layout.
  signedIn: true,
  authListeners: new Set<() => void>(),
}))

function setSignedIn(signedIn: boolean) {
  state.signedIn = signedIn
  for (const listener of state.authListeners) listener()
}

const clerk = vi.hoisted(() => ({
  user: {
    id: 'user_alex',
    deleteSelfEnabled: true,
    delete: () =>
      new Promise<void>((_, reject) => {
        state.clerk = { reject }
      }),
  },
  session: {
    id: 'sess_1',
    reload: () => Promise.resolve(),
    // Signed in within the last five minutes, unless a test says not (APP-1034).
    checkAuthorization: () => state.recentSignIn,
  },
}))

vi.mock('../../home-widgets/home-widgets-sync', () => ({
  HomeWidgetsNeutral: () => null,
  HomeWidgetsSync: () => null,
}))
vi.mock('@clerk/expo', () => ({
  useAuth: function useAuth() {
    const [isSignedIn, setIsSignedIn] = useState(state.signedIn)
    useEffect(() => {
      const listener = () => setIsSignedIn(state.signedIn)
      state.authListeners.add(listener)
      return () => {
        state.authListeners.delete(listener)
      }
    }, [])
    return { isSignedIn }
  },
  useUser: () => ({ user: clerk.user }),
  useClerk: () => clerk,
}))
vi.mock('convex/react', () => ({
  useMutation: () => () =>
    new Promise<void>((resolve) => {
      state.purges += 1
      state.purged = resolve
    }),
  useAction: () => () => Promise.resolve(null),
}))
// No Apple account here; the Apple step has its own tests.
vi.mock('./apple-revocation', () => ({
  revokeAppleSignIn: () => Promise.resolve('continue'),
}))
vi.mock('expo-router', () => {
  function Stack({ children }: { children: ReactNode }) {
    return (
      <>
        {children}
        <DeleteScreen />
      </>
    )
  }
  Stack.Screen = () => null
  return {
    Redirect: () => <p>redirect</p>,
    Stack,
    useGlobalSearchParams: () => ({}),
    useNavigationContainerRef: () => ({}),
    usePathname: () => '/account',
  }
})
vi.mock('../../../convex/api', () => ({
  api: { accounts: { deleteAccount: 'accounts:deleteAccount' } },
}))
vi.mock('../../../auth/useSignOut', () => ({
  useForgetAccount: () => () => {},
  useEndSession: () => () => setSignedIn(false),
  useSignOut: () => () => setSignedIn(false),
}))
// Groceries offline (APP-1255) is not what this layout test is about.
vi.mock('../../grocery-offline/fallback/use-session-lost-groceries', () => ({
  useSessionLostGroceries: () => undefined,
}))
vi.mock('../../grocery-offline/sync/grocery-offline-provider', () => ({
  GroceryOfflineProvider: ({ children }: { children: ReactNode }) => children,
  GroceryOutboxProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../../grocery-offline/sync/grocery-dropped-notice', () => ({
  GroceryDroppedNotice: () => null,
}))
vi.mock('../../../auth/ConvexSessionGate', () => ({
  ConvexSessionGate: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../../../group/GroupProvider', () => ({
  GroupProvider: function GroupProvider({
    children,
    none,
  }: {
    children: ReactNode
    none: ReactNode
  }) {
    const [inAGroup, setInAGroup] = useState(true)
    state.emptyGroups = () => setInAGroup(false)
    return inAGroup ? children : none
  },
}))
vi.mock('../../../group/groupUnwind', () => ({ groupUnwindActions: () => [] }))
vi.mock('../../../components/GroupPending', () => ({
  GroupPending: () => null,
}))
vi.mock('../../../components/NoGroup', () => ({
  NoGroup: () => <p>no group</p>,
}))
vi.mock('../../../drop/DropGate', () => ({ DropGate: () => null }))
vi.mock('../name-prompt/name-prompt-sheet', () => ({
  NamePromptSheet: () => null,
}))
vi.mock('../../watch/pairing/watch-pairing-provider', () => ({
  WatchPairingProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../../energy/homewizard/homewizard-reader', () => ({
  HomeWizardReader: () => null,
}))
vi.mock('../../notifications/push/push-permission-provider', () => ({
  PushPermissionProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../../../observability/native-presentation', () => ({
  showAlert: (
    title: string,
    body: string,
    buttons: { text?: string; onPress?: () => void }[] = [],
  ) => {
    state.alerts.push([title, body])
    state.buttons = buttons
  },
}))
vi.mock('../../../observability/shake-to-report', () => ({
  isPresentedRoute: () => false,
  useShakeToReportBlocker: () => {},
}))
vi.mock('react-native', () => ({}))
vi.mock('../../../i18n', async () => {
  const { en } = await import('../../../i18n/messages/en')
  return { useI18n: () => ({ t: en }) }
})
vi.mock('../../notifications/push/push-task-done', () => ({
  PushTaskDone: () => null,
}))
vi.mock('../../../theme/tokens', () => ({ useTokens: () => ({ bg: '#fff' }) }))
vi.mock('./account-delete-underway-screen', () => ({
  AccountDeleteUnderwayScreen: ({
    state: current,
  }: Pick<AccountDeleteValue, 'state'>) => <p>underway: {current.step}</p>,
}))

let deletion: AccountDeleteValue
function DeleteScreen() {
  deletion = useAccountDelete()
  return <p>delete screen</p>
}

let view: ReturnType<typeof mount> | undefined
afterEach(() => {
  view?.unmount()
  state.alerts = []
  state.buttons = []
  state.recentSignIn = true
  state.purges = 0
  state.signedIn = true
  state.authListeners.clear()
})

test('a Clerk refusal after the purge empties the Group list is still on screen (#233)', async () => {
  view = render()
  expect(view.container.textContent).toBe('delete screen')

  act(() => deletion.start('wholeAccount'))
  // Past the Apple step (APP-213), so the purge has been asked for.
  await settle()
  // The scheduled purge empties `groups.myGroups` before the mutation's
  // answer is back, and `GroupProvider` swaps the delete screen out.
  act(() => {
    state.emptyGroups?.()
    state.purged?.()
  })
  await settle()
  expect(view.container.textContent).toBe('underway: deletingLogin')

  act(() => state.clerk?.reject(new Error('Clerk refused')))
  await settle()
  expect(view.container.textContent).toBe('underway: stranded')
})

test('Gather data only: the confirmation survives the sign-out that unmounts the layout (APP-397)', async () => {
  view = render()

  act(() => deletion.start('gatherData'))
  await settle()
  act(() => state.purged?.())
  await settle()

  // Signed out: the layout, the deletion provider and its underway screen
  // are all gone, so nothing they draw could say the data is deleted.
  expect(view.container.textContent).toBe('redirect')
  // The native alert was raised once and outlives them, on the welcome screen.
  expect(state.alerts).toEqual([
    [
      'Your Gather data is deleted',
      'You are signed out of Gather on this device. Your AppElent login still works in Foundry, Fairway and Arcade Club.',
    ],
  ])
  await settle()
  expect(state.alerts).toHaveLength(1)
})

test.each([
  ['Cancel', 'delete screen'],
  ['Sign in again', 'redirect'],
])('a sign-in too old to delete with asks to sign in again; %s deletes nothing (APP-1034)', async (answer, after) => {
  state.recentSignIn = false
  view = render()

  act(() => deletion.start('wholeAccount'))
  await settle()
  expect(state.alerts).toEqual([
    [
      'Sign in again to delete',
      'For your safety, deleting needs a recent sign-in. Sign in again, then delete within five minutes. Nothing has been deleted.',
    ],
  ])
  expect(state.buttons.map((button) => button.text)).toEqual([
    'Cancel',
    'Sign in again',
  ])

  act(() => state.buttons.find((button) => button.text === answer)?.onPress?.())
  await settle()
  expect(state.purges).toBe(0)
  expect(view.container.textContent).toBe(after)
})

function render() {
  return mount(<AppLayout />)
}
