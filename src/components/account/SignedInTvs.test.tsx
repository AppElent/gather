import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithI18n } from '../../lib/i18n/testing'
import { SignedInTvs } from './SignedInTvs'

/**
 * The Account page's Gather TVs (APP-1006): hidden without TVs, one row per
 * TV, and Sign out asks first, naming the TV.
 */

const convex = vi.hoisted(() => ({ tvs: undefined as unknown, revoke: vi.fn() }))

vi.mock('convex/react', () => ({
  useQuery: () => convex.tvs,
  useMutation: () => convex.revoke,
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: { tvGrants: { list: 'tvGrants:list', revoke: 'tvGrants:revoke' } },
}))

const today = Date.now()
const living = {
  grantId: 'tv_living',
  name: 'Woonkamer',
  createdAt: new Date(2026, 10, 24).getTime(),
  lastSeenAt: today,
}

beforeEach(() => {
  convex.tvs = undefined
  convex.revoke.mockReset()
  convex.revoke.mockResolvedValue(null)
})

describe('SignedInTvs', () => {
  test('renders nothing until the list answers, nor without TVs', () => {
    const { container, rerender } = renderWithI18n(<SignedInTvs />)
    expect(container.textContent).toBe('')
    convex.tvs = []
    rerender(<SignedInTvs />)
    expect(container.textContent).toBe('')
    expect(screen.queryByText('Gather TV')).toBeNull()
  })

  test('lists each TV with when it signed in and was last used', () => {
    convex.tvs = [living, { ...living, grantId: 'tv_none', name: '' }]
    renderWithI18n(<SignedInTvs />)
    expect(screen.getByRole('heading', { name: 'Gather TV' })).toBeTruthy()
    expect(screen.getByText('Woonkamer')).toBeTruthy()
    // A TV with no name of its own.
    expect(screen.getByText('Apple TV')).toBeTruthy()
    expect(screen.getAllByText('Signed in Nov 24 · Last used today')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Sign out of Woonkamer' })).toBeTruthy()
  })

  test('asks first, naming the TV, then signs it out', async () => {
    convex.tvs = [living]
    renderWithI18n(<SignedInTvs />)
    fireEvent.click(screen.getByTestId('account-revoke-tv-tv_living'))
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of Woonkamer?' })
    expect(convex.revoke).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }))
    await waitFor(() =>
      expect(convex.revoke).toHaveBeenCalledWith({ grantId: 'tv_living' }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('cancelling signs nothing out', async () => {
    convex.tvs = [living]
    renderWithI18n(<SignedInTvs />)
    fireEvent.click(screen.getByTestId('account-revoke-tv-tv_living'))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(convex.revoke).not.toHaveBeenCalled()
  })

  test('a failed sign-out keeps the dialog open with the error', async () => {
    convex.tvs = [living]
    convex.revoke.mockRejectedValue(new Error('nope'))
    renderWithI18n(<SignedInTvs />)
    fireEvent.click(screen.getByTestId('account-revoke-tv-tv_living'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('nope')
  })

  test('reads in Dutch', () => {
    convex.tvs = [living]
    renderWithI18n(<SignedInTvs />, { locale: 'nl' })
    expect(
      screen.getByText('Tv’s die je huishoudens kunnen zien. Ze kunnen niets wijzigen.'),
    ).toBeTruthy()
    expect(screen.getByText('Ingelogd 24 nov · Laatst gebruikt vandaag')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Uitloggen op Woonkamer' })).toBeTruthy()
  })
})
