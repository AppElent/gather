// @vitest-environment jsdom
/** Where an invite link ends once there is a Group (APP-84). */
import { beforeEach, expect, test, vi } from 'vitest'

import JoinLink from '../../app/(app)/join'
import { mount } from '../testing/dom'
import { forgetInvite, markInviteWithoutGroup } from './inviteLink'

const dismissTo = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ router: { dismissTo } }))

beforeEach(() => {
  dismissTo.mockClear()
  forgetInvite()
})

test('the join form on Groups', () => {
  mount(<JoinLink />).unmount()
  expect(dismissTo).toHaveBeenCalledExactlyOnceWith('/settings/groups', {
    withAnchor: true,
  })
})

test('Home, when the no-Group screen already showed it; once', () => {
  markInviteWithoutGroup()
  mount(<JoinLink />).unmount()
  expect(dismissTo).toHaveBeenLastCalledWith('/home')

  mount(<JoinLink />).unmount()
  expect(dismissTo).toHaveBeenLastCalledWith('/settings/groups', {
    withAnchor: true,
  })
})
