import { afterEach, expect, test, vi } from 'vitest'
import { clearInvite, heldInvite, holdInvite } from './pendingInvite'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

test('holds a code until it is cleared', () => {
  holdInvite('3fa9c01e')
  expect(heldInvite()).toBe('3fa9c01e')
  expect(heldInvite()).toBe('3fa9c01e')
  clearInvite()
  expect(heldInvite()).toBeNull()
})

test.each([null, '', 'ABC', '3fa9c01e0', 'https://evil.example'])(
  '%s is not held, and drops an earlier code',
  (code) => {
    holdInvite('3fa9c01e')
    holdInvite(code)
    expect(heldInvite()).toBeNull()
  },
)

test('a value somebody else wrote there is not trusted', () => {
  sessionStorage.setItem('gather.invite.code', '<script>')
  expect(heldInvite()).toBeNull()
})

test('blocked storage means no prefill, not a crash', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(() => holdInvite('3fa9c01e')).not.toThrow()
  expect(heldInvite()).toBeNull()
})
