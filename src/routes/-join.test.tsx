/**
 * An invite link in a browser (APP-84): the code survives sign-in, fills in the
 * join form once, and joins nothing until the person presses Join.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { renderWithI18n } from '../lib/i18n/testing'
import { heldInvite, holdInvite } from '../lib/pendingInvite'
import { GroupsPage } from './_app/groups'
import { JoinPage } from './join'

const search = vi.hoisted(() => ({ value: {} as { code?: string } }))
const navigate = vi.hoisted(() => vi.fn(async () => {}))
const join = vi.hoisted(() => vi.fn(async (_args: unknown) => 'g2'))

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({
    ...options,
    useSearch: () => search.value,
  }),
  useNavigate: () => navigate,
}))
vi.mock('convex/react', () => ({
  useQuery: () => [],
  useMutation: (name: string) => (name === 'join' ? join : vi.fn()),
}))
vi.mock('../../convex/_generated/api', () => ({
  api: { groups: { joinByInvite: 'join', createGroup: 'create' } },
}))
vi.mock('../components/app/useCurrentGroup', () => ({
  useCurrentGroup: () => ({ setCurrentGroup: vi.fn() }),
}))

const field = () => screen.getByLabelText<HTMLInputElement>('Invite code')

beforeEach(() => {
  sessionStorage.clear()
  navigate.mockClear()
  join.mockClear()
  search.value = {}
})

test('the link holds its code and goes on to the Groups page', () => {
  search.value = { code: '3fa9c01e' }
  renderWithI18n(<JoinPage />)
  expect(heldInvite()).toBe('3fa9c01e')
  expect(navigate).toHaveBeenCalledWith({
    to: '/groups',
    params: {},
    replace: true,
  })
})

test('a link without a valid code forgets an earlier one', () => {
  holdInvite('3fa9c01e')
  search.value = { code: 'nope' }
  renderWithI18n(<JoinPage />)
  expect(heldInvite()).toBeNull()
})

test('the form is filled in and focused once, and joins only on Join', async () => {
  holdInvite('3fa9c01e')
  const first = renderWithI18n(<GroupsPage />)
  expect(field().value).toBe('3fa9c01e')
  expect(document.activeElement).toBe(field())
  expect(join).not.toHaveBeenCalled()
  expect(heldInvite()).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Join' }))
  await waitFor(() =>
    expect(join).toHaveBeenCalledExactlyOnceWith({ inviteCode: '3fa9c01e' }),
  )

  first.unmount()
  renderWithI18n(<GroupsPage />)
  expect(field().value).toBe('')
})
