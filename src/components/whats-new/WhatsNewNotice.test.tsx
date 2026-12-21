import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import feed from '../../../packages/core/src/__fixtures__/whatsNew/gather-feed.json'
import { renderWithI18n } from '../../lib/i18n/testing'

const state = vi.hoisted(() => ({
  path: '/home',
  user: { firstName: 'Sam', lastName: null, unsafeMetadata: {} } as unknown,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: { to: string } & object) => (
    <a href={to} {...props} />
  ),
  useRouterState: ({
    select,
  }: {
    select: (s: { location: { pathname: string } }) => unknown
  }) => select({ location: { pathname: state.path } }),
}))
vi.mock('@clerk/react', () => ({
  useUser: () => ({ isLoaded: true, user: state.user }),
}))
vi.mock('../app/useMediaQuery', () => ({ useIsDesktop: () => true }))

import { resetWhatsNewForTests, SEEN_KEY } from './useWhatsNew'
import { WhatsNewNotice } from './WhatsNewNotice'

const fetchFeed = vi.spyOn(globalThis, 'fetch')
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  state.path = '/home'
  state.user = { firstName: 'Sam', lastName: null, unsafeMetadata: {} }
  localStorage.clear()
  resetWhatsNewForTests()
  fetchFeed.mockReset()
  fetchFeed.mockImplementation(async () => Response.json(feed))
})
afterEach(cleanup)

it.each([
  ['en', 'New in Gather 1.1.0', '13 December 2026', /^Menu above the hourly/],
  ['nl', 'Nieuw in Gather 1.1.0', '13 december 2026', /^Menu boven de uurprijzen/],
] as const)(
  'shows the release the web runs once, in %s, and remembers it',
  async (locale, title, date, alt) => {
    renderWithI18n(<WhatsNewNotice />, { locale })
    expect(await screen.findByRole('dialog', { name: title })).toBeTruthy()
    // The web runs the newest release on the web, before the App Store has it.
    expect(screen.getByText(date)).toBeTruthy()
    const shot = screen.getAllByRole('img')[0]
    expect(shot?.getAttribute('alt')).toMatch(alt)
    expect(shot?.getAttribute('width')).toBe('375')
    expect(shot?.getAttribute('height')).toBe('667')
    expect(localStorage.getItem(SEEN_KEY)).toBe('1.1.0@2026-12-14')

    cleanup()
    renderWithI18n(<WhatsNewNotice />, { locale })
    await flush()
    expect(screen.queryByRole('dialog')).toBeNull()
  },
)

it('shows nothing when the feed will not load', async () => {
  fetchFeed.mockRejectedValue(new TypeError('Failed to fetch'))
  const { container } = renderWithI18n(<WhatsNewNotice />)
  await flush()
  expect(container.innerHTML).toBe('')
  expect(localStorage.getItem(SEEN_KEY)).toBeNull()
})

it('stays out of the way on What’s new itself', async () => {
  state.path = '/settings/whats-new'
  renderWithI18n(<WhatsNewNotice />)
  await flush()
  expect(fetchFeed).not.toHaveBeenCalled()
})

it('waits while the name prompt asks its question', async () => {
  state.user = { firstName: null, lastName: null, unsafeMetadata: {} }
  renderWithI18n(<WhatsNewNotice />)
  await flush()
  expect(fetchFeed).not.toHaveBeenCalled()
})

it('shows nothing when storage is blocked, rather than on every visit', async () => {
  const blocked = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
  const { container } = renderWithI18n(<WhatsNewNotice />)
  await waitFor(() => expect(fetchFeed).toHaveBeenCalled())
  await flush()
  expect(container.innerHTML).toBe('')
  blocked.mockRestore()
})

it('never opens over a dialog already on screen, and asks again next time', async () => {
  const open = document.createElement('div')
  open.setAttribute('role', 'dialog')
  document.body.appendChild(open)
  const { container } = renderWithI18n(<WhatsNewNotice />)
  await waitFor(() => expect(fetchFeed).toHaveBeenCalled())
  await flush()
  expect(container.innerHTML).toBe('')
  expect(localStorage.getItem(SEEN_KEY)).toBeNull()
  open.remove()
})
