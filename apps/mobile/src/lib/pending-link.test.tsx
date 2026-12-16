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
import { rememberPendingLink } from './pending-link'

const at = vi.hoisted(() => ({
  isSignedIn: false,
  pathname: '/home',
  search: {} as Record<string, string>,
}))
const empty = vi.hoisted(() => () => null)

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

/** Opens an address signed out, then signs in; answers where that ends. */
function openSignedOutThenSignIn(
  pathname: string,
  search: Record<string, string> = {},
) {
  Object.assign(at, { isSignedIn: false, pathname, search })
  mount(<AppLayout />)
  expect(document.body.textContent).toBe('/')
  document.body.innerHTML = ''
  at.isSignedIn = true
  mount(<AuthLayout />)
  return document.body.textContent
}

beforeEach(() => {
  rememberPendingLink(null)
  clearPendingGroupLink()
})
afterEach(() => {
  document.body.innerHTML = ''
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

test('a tapped notification still goes first', () => {
  rememberGroupLink({ groupSlug: 'home', segments: ['tasks'] })
  expect(openSignedOutThenSignIn('/join', { code: '3fa9c01e' })).toBe(
    '/open-notification',
  )
})
