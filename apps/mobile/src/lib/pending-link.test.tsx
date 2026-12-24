// @vitest-environment jsdom
/**
 * An invite link opened while signed out is where sign-in ends (APP-84). Only
 * the two real guards run; what `(app)` draws once signed in is not under test.
 */
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import AppLayout from '../../app/(app)/_layout'
import AuthLayout from '../../app/(auth)/_layout'
import {
  clearPendingGroupLink,
  rememberGroupLink,
} from '../shell/pendingGroupLink'
import { mount } from '../testing/dom'
import { pendingLink, rememberPendingLink } from './pending-link'

const at = vi.hoisted(() => ({
  isSignedIn: false,
  pathname: '/home',
  search: {} as Record<string, string>,
}))
const empty = vi.hoisted(() => () => null)

vi.mock('../features/home-widgets/home-widgets-sync', () => ({
  HomeWidgetsNeutral: () => null,
  HomeWidgetsSync: () => null,
}))
vi.mock('@clerk/expo', () => ({
  useAuth: () => ({ isSignedIn: at.isSignedIn }),
}))
vi.mock('expo-router', () => {
  const Stack = ({ children }: { children: ReactNode }) => children
  Stack.Screen = () => null
  return {
    Redirect: ({ href }: { href: string }) => <p>{href}</p>,
    Stack,
    useGlobalSearchParams: () => at.search,
    useNavigationContainerRef: () => ({}),
    usePathname: () => at.pathname,
  }
})
vi.mock('../auth/ConvexSessionGate', () => ({ ConvexSessionGate: empty }))
vi.mock('../features/grocery-offline/fallback/use-session-lost-groceries', () => ({
  useSessionLostGroceries: () => undefined,
}))
vi.mock('../features/grocery-offline/sync/grocery-dropped-notice', () => ({
  GroceryDroppedNotice: empty,
}))
vi.mock('../auth/useSignOut', () => ({ useSignOut: empty }))
vi.mock('../components/GroupPending', () => ({ GroupPending: empty }))
vi.mock('../components/NoGroup', () => ({ NoGroup: empty }))
vi.mock('../drop/DropGate', () => ({ DropGate: empty }))
vi.mock('../features/account/delete/account-delete-provider', () => ({
  AccountDeleteProvider: empty,
}))
vi.mock('../features/account/delete/account-delete-underway-screen', () => ({
  AccountDeleteUnderwayScreen: empty,
}))
vi.mock('../features/account/name-prompt/name-prompt-sheet', () => ({
  NamePromptSheet: empty,
}))
vi.mock('../features/energy/homewizard/homewizard-reader', () => ({
  HomeWizardReader: empty,
}))
vi.mock('../features/notifications/push/push-permission-provider', () => ({
  PushPermissionProvider: empty,
}))
vi.mock('../features/notifications/push/push-task-done', () => ({
  PushTaskDone: empty,
}))
vi.mock('../features/watch/pairing/watch-pairing-provider', () => ({
  WatchPairingProvider: empty,
}))
vi.mock('../group/GroupProvider', () => ({ GroupProvider: empty }))
vi.mock('../group/groupUnwind', () => ({ groupUnwindActions: () => [] }))
vi.mock('../i18n', () => ({ useI18n: () => ({ t: {} }) }))
vi.mock('../observability/native-presentation', () => ({ showAlert: empty }))
vi.mock('../observability/shake-to-report', () => ({
  hasPresentedRoute: () => false,
  useShakeToReportBlocker: empty,
}))
vi.mock('../theme/tokens', () => ({ useTokens: () => ({}) }))

const views: ReturnType<typeof mount>[] = []
function show(element: Parameters<typeof mount>[0]) {
  const view = mount(element)
  views.push(view)
  return view
}

/** Opens an address signed out, then signs in; answers where that ends. */
function openSignedOutThenSignIn(
  pathname: string,
  search: Record<string, string> = {},
) {
  Object.assign(at, { isSignedIn: false, pathname, search })
  const app = show(<AppLayout />)
  expect(app.container.textContent).toBe('/')
  at.isSignedIn = true
  return show(<AuthLayout />).container.textContent
}

beforeEach(() => {
  rememberPendingLink(null)
  clearPendingGroupLink()
})
afterEach(() => {
  for (const view of views.splice(0)) view.unmount()
})

test('an invite link is where sign-in ends', () => {
  expect(openSignedOutThenSignIn('/join', { code: '3fa9c01e', x: '1' })).toBe(
    '/join?code=3fa9c01e',
  )
})

test('any other address ends at Home, and forgets an earlier invite', () => {
  rememberPendingLink('/join?code=3fa9c01e')
  expect(openSignedOutThenSignIn('/settings')).toBe('/home')
})

test('signing out on an invite does not pass it to the next account', () => {
  Object.assign(at, {
    isSignedIn: true,
    pathname: '/join',
    search: { code: '3fa9c01e' },
  })
  const app = show(<AppLayout />)
  at.isSignedIn = false
  app.rerender(<AppLayout />)
  expect(app.container.textContent).toBe('/')
  expect(pendingLink()).toBeNull()
})

test('a tapped notification still goes first', () => {
  rememberGroupLink({ groupSlug: 'home', segments: ['tasks'] })
  expect(openSignedOutThenSignIn('/join', { code: '3fa9c01e' })).toBe(
    '/open-notification',
  )
})
