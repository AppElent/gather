// @vitest-environment jsdom
/** An invite link fills in the join form, once, and joins nothing (APP-84). */
import { act, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { holdInviteCode, takeInviteCode } from '../group/inviteLink'
import { mount } from '../testing/dom'
import { GroupForms } from './GroupForms'

const join = vi.hoisted(() => vi.fn(async () => 'g2'))

vi.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  View: ({
    ref,
    children,
  }: {
    ref?: Ref<HTMLDivElement>
    children: ReactNode
  }) => <div ref={ref}>{children}</div>,
}))
vi.mock('../theme/tokens', () => ({
  RADIUS: {},
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../i18n', async () => {
  const { en } = await import('@gather/core/messages')
  return { useI18n: () => ({ t: en }) }
})
vi.mock('../ui/button', () => ({ Button: () => null }))
vi.mock('../ui/field', () => ({
  Field: ({ label, value }: { label: string; value: string }) => (
    <input aria-label={label} value={value} readOnly />
  ),
}))
vi.mock('convex/react', () => ({ useMutation: () => join }))
vi.mock('../convex/api', () => ({ api: { groups: {} } }))
vi.mock('../group/retainedGroup', () => ({ writeRetainedGroup: vi.fn() }))
vi.mock('../availability/AvailabilityProvider', () => ({
  useAvailability: () => ({ serviceActionsEnabled: true }),
}))

const code = () =>
  document.querySelector<HTMLInputElement>('[aria-label="Invite code"]')?.value

let form: ReturnType<typeof mount> | undefined

beforeEach(() => {
  takeInviteCode()
  join.mockClear()
})
afterEach(() => {
  form?.unmount()
})

test('a code that was waiting fills the field in and brings the card into view', () => {
  holdInviteCode('3fa9c01e')
  const onInvited = vi.fn()
  form = mount(<GroupForms onInvited={onInvited} />)
  expect(code()).toBe('3fa9c01e')
  expect(onInvited).toHaveBeenCalledTimes(1)
  expect(join).not.toHaveBeenCalled()
  expect(takeInviteCode()).toBeNull()
})

test('a code that arrives while the form is on screen replaces the last', () => {
  holdInviteCode('3fa9c01e')
  form = mount(<GroupForms />)
  act(() => holdInviteCode('00000001'))
  expect(code()).toBe('00000001')
})

test('without a link the field is empty and nothing scrolls', () => {
  const onInvited = vi.fn()
  form = mount(<GroupForms onInvited={onInvited} />)
  expect(code()).toBe('')
  expect(onInvited).not.toHaveBeenCalled()
})
