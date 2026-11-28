import { fireEvent, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { EnergySourcesPage } from './EnergySourcesPage'

/** Sources (APP-495): each with its state in words; connecting is for admins. */

const state = vi.hoisted(() => ({
  list: undefined as unknown,
  save: vi.fn(async (_args: unknown) => null),
}))

vi.mock('convex/react', () => ({
  useQuery: () => state.list,
  useMutation: () => state.save,
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    energySources: {
      list: 'energySources:list',
      setChannelAsset: 'energySources:setChannelAsset',
    },
  },
}))

const source = {
  _id: 'ha',
  kind: 'homeAssistant',
  label: 'Home Assistant',
  status: 'ok',
  connected: true,
  lastSyncedAt: Date.parse('2026-11-20T09:15:00Z'),
  channelCount: 1,
  readings: [],
}
const list = {
  siteName: 'Thuis',
  canManage: true,
  homeAssistantAddress: null,
  sources: [source],
  channels: [{ _id: 'c1', sourceId: 'ha', kind: 'gas' }],
  assets: [] as { _id: string; kind: string; name: string }[],
}
const hrefs = () =>
  screen.getAllByRole('link').map((link) => link.getAttribute('href'))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('EnergySourcesPage', () => {
  test('with two roofs each inverter says whose it is, and picking saves (APP-1011)', () => {
    state.save.mockClear()
    state.list = {
      ...list,
      channels: [
        { _id: 'c1', sourceId: 'ha', kind: 'solar', statisticId: 'sensor.inv1', assetId: 'roof' },
        { _id: 'c2', sourceId: 'ha', kind: 'solar', statisticId: 'sensor.inv2' },
        { _id: 'c3', sourceId: 'ha', kind: 'gas' },
      ],
      assets: [
        { _id: 'roof', kind: 'solar', name: 'Dak' },
        { _id: 'shed', kind: 'solar', name: 'Schuur' },
      ],
    }
    renderInGroup(<EnergySourcesPage />)
    const pickers = screen.getAllByRole('combobox', { name: 'Belongs to' })
    expect(pickers).toHaveLength(2)
    expect(pickers[0]).toHaveDisplayValue('Dak')
    expect(pickers[1]).toHaveDisplayValue('Choose')
    expect(screen.getByText('sensor.inv2')).toBeInTheDocument()
    fireEvent.change(pickers[1] as HTMLElement, { target: { value: 'shed' } })
    expect(state.save).toHaveBeenCalledWith({
      groupSlug: expect.any(String),
      channelId: 'c2',
      assetId: 'shed',
    })
  })

  test('one asset of a kind asks nothing', () => {
    state.list = {
      ...list,
      channels: [{ _id: 'c1', sourceId: 'ha', kind: 'solar', assetId: 'roof' }],
      assets: [{ _id: 'roof', kind: 'solar', name: 'Dak' }],
    }
    renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  test('a connected source says when it was read and opens its connection', () => {
    state.list = list
    renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
    expect(screen.getByText(/Verbonden.*10:15.*1 kanaal/)).toBeInTheDocument()
    // Once: the source itself, not an offer to add a second one.
    expect(hrefs().filter((href) => href === '/energy/connect')).toHaveLength(1)
  })

  test.each([
    ['error', 'unreachable', /antwoordt niet.*10:15/],
    ['needsReconnect', 'badToken', /weigert het token.*10:15/],
    ['error', 'statisticMissing|sensor.gone', /sensor\.gone.*10:15/],
  ] as const)('%s %s reads in words with the last time', (status, lastError, words) => {
    state.list = { ...list, sources: [{ ...source, status, lastError }] }
    renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByText('Gas')).toBeInTheDocument()
  })

  test('a sensor that stopped reporting is flagged while the source reads on', () => {
    state.list = {
      ...list,
      sources: [{ ...source, lastError: 'statisticStale|sensor.p1_gas' }],
      channels: [{ ...list.channels[0], statisticId: 'sensor.p1_gas' }],
    }
    renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
    expect(
      screen.getByText(/meldt niets meer aan Home Assistant: sensor\.p1_gas.*10:15/),
    ).toHaveClass('text-[var(--danger)]')
    expect(screen.getByText('Meldt niets meer')).toHaveClass('text-[var(--danger)]')
  })

  test('a Member who is not an admin cannot connect or edit', () => {
    state.list = { ...list, canManage: false, sources: [], channels: [] }
    renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
    expect(hrefs()).not.toContain('/energy/connect')
    expect(hrefs()).not.toContain('/energy/enelogic')
    expect(screen.getAllByText(/Alleen beheerders/)).toHaveLength(2)
  })

  test('an admin adds Enelogic from its own page', () => {
    state.list = list
    renderInGroup(<EnergySourcesPage />)
    expect(hrefs().filter((href) => href === '/energy/enelogic')).toHaveLength(1)
  })

  test('a connected Enelogic opens its own page, and is not offered again', () => {
    state.list = {
      ...list,
      sources: [{ ...source, _id: 'en', kind: 'enelogic', label: 'Enelogic' }],
    }
    renderInGroup(<EnergySourcesPage />)
    expect(hrefs().filter((href) => href === '/energy/enelogic')).toHaveLength(1)
    expect(screen.queryByText(/through your Enelogic account/)).toBeNull()
  })
})
