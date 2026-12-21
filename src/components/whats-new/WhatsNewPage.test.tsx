import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import feed from '../../../packages/core/src/__fixtures__/whatsNew/gather-feed.json'
import { renderWithI18n } from '../../lib/i18n/testing'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: { to: string } & object) => (
    <a href={to} {...props} />
  ),
}))

import { resetWhatsNewForTests } from './useWhatsNew'
import { WhatsNewPage } from './WhatsNewPage'

const fetchFeed = vi.spyOn(globalThis, 'fetch')

beforeEach(() => {
  resetWhatsNewForTests()
  fetchFeed.mockReset()
  fetchFeed.mockImplementation(async () => Response.json(feed))
})
afterEach(cleanup)

it.each([
  ['nl', 'Versie 1.1.0 · Deze versie', 'Versie 1.0.0', 'Opgelost'],
  ['en', 'Version 1.1.0 · This version', 'Version 1.0.0', 'Fixed'],
] as const)(
  'lists every release that reached a stage, newest first, in %s',
  async (locale, running, older, fixed) => {
    renderWithI18n(<WhatsNewPage />, { locale })
    const headings = await screen.findAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual([running, older])
    expect(screen.getAllByText(fixed).length).toBeGreaterThan(0)
    expect(
      screen.getByRole('link', { name: /appelent\.nl/ }).getAttribute('href'),
    ).toBe(feed.page[locale])
  },
)

it('says so, and links to appelent.nl, when the feed will not load', async () => {
  fetchFeed.mockRejectedValue(new TypeError('Failed to fetch'))
  renderWithI18n(<WhatsNewPage />, { locale: 'nl' })
  expect(await screen.findByText('Kan het nieuws niet laden')).toBeTruthy()
  expect(
    screen.getByRole('link', { name: /Open appelent\.nl/ }).getAttribute('href'),
  ).toBe('https://appelent.nl/apps/gather/whats-new')
})
