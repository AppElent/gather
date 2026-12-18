// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { InviteLinkCapture } from './InviteLinkCapture'
import { takeInviteCode } from './inviteLink'

const at = vi.hoisted(() => ({
  pathname: '/home',
  search: {} as Record<string, string>,
}))

vi.mock('expo-router', () => ({
  usePathname: () => at.pathname,
  useGlobalSearchParams: () => at.search,
}))

function go(pathname: string, search: Record<string, string> = {}) {
  at.pathname = pathname
  at.search = search
}

beforeEach(() => {
  takeInviteCode()
  go('/home')
})
afterEach(() => {
  document.body.innerHTML = ''
})

test('holds the code of every visit to /join, also the same one again', () => {
  go('/join', { code: '3fa9c01e' })
  const root = mount(<InviteLinkCapture />)
  expect(takeInviteCode()).toBe('3fa9c01e')
  root.rerender(<InviteLinkCapture />)
  expect(takeInviteCode()).toBeNull()

  go('/settings/groups')
  root.rerender(<InviteLinkCapture />)
  expect(takeInviteCode()).toBeNull()

  go('/join', { code: '3fa9c01e' })
  root.rerender(<InviteLinkCapture />)
  expect(takeInviteCode()).toBe('3fa9c01e')
})

test('an invalid code opens the form empty; another screen with a code holds nothing', () => {
  go('/join', { code: 'nope' })
  const root = mount(<InviteLinkCapture />)
  expect(takeInviteCode()).toBe('')
  go('/drop', { code: '3fa9c01e' })
  root.rerender(<InviteLinkCapture />)
  expect(takeInviteCode()).toBeNull()
})
