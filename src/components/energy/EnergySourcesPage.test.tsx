import { fireEvent, screen, waitFor, within } from '@testing-library/react'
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
  useQuery: (name: string) => (name === 'energy:address' ? null : state.list),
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
    energyReadings: { swapMeter: 'energyReadings:swapMeter' },
    energy: { address: 'energy:address' },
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
  meters: [] as unknown[],
  replaced: [] as unknown[],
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

  describe('replacing a meter (APP-721)', () => {
    const at = (day: string) => Date.parse(`${day}T11:00:00Z`)
    const meters = [
      { _id: 't1', kind: 'gridImport', tariff: 't1', unit: 'kWh', last: { value: 9881, at: at('2026-11-01') } },
      { _id: 't2', kind: 'gridImport', tariff: 't2', unit: 'kWh', last: { value: 12406, at: at('2026-11-01') } },
      { _id: 'gas', kind: 'gas', unit: 'm3', last: { value: 4120, at: at('2026-11-01') } },
    ]
    const manual = {
      ...source,
      _id: 'manual',
      kind: 'manual',
      label: 'Meterstanden',
      readings: [],
    }
    const withMeters = (extra = {}) => {
      state.save.mockClear()
      state.list = { ...list, sources: [manual], channels: [], meters, ...extra }
    }
    const openSwap = (meter: string) => {
      fireEvent.click(
        screen.getByRole('button', { name: `Acties voor ${meter}` }),
      )
      fireEvent.click(screen.getByRole('menuitem', { name: 'Meter vervangen' }))
      return screen.getByRole('dialog', { name: 'Meter vervangen' })
    }

    test('each typed meter has ⋯ › Replace meter; low and normal start together', () => {
      withMeters()
      renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
      expect(screen.getByText('Laatste stand 12.406,0 kWh · 1 november 2026')).toBeTruthy()
      const dialog = openSwap('Stroom van het net, normaal')
      const box = (name: string) =>
        within(dialog).getByRole('checkbox', { name }) as HTMLInputElement
      expect(box('Stroom van het net, normaal').checked).toBe(true)
      expect(box('Stroom van het net, dal').checked).toBe(true)
      expect(box('Gas').checked).toBe(false)
      expect(
        within(dialog).getByText(
          'Staat op het briefje van de monteur. Minstens 12.406,0 kWh (1 november 2026).',
        ),
      ).toBeTruthy()
    })

    test('replacing sends the day, the optional last reading and the first one', async () => {
      withMeters()
      renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
      const dialog = openSwap('Gas')
      fireEvent.change(
        within(dialog).getByLabelText('Eerste stand nieuwe meter · Gas'),
        { target: { value: '0,5' } },
      )
      fireEvent.click(within(dialog).getByRole('button', { name: 'Vervang' }))
      await waitFor(() =>
        expect(state.save).toHaveBeenCalledWith({
          groupSlug: expect.any(String),
          day: '2026-11-20',
          meters: [{ channelId: 'gas', firstValue: 0.5 }],
        }),
      )
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Meter vervangen.'))
    })

    test('a last reading below the previous one and a missing first one are refused before sending', () => {
      withMeters()
      renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
      const dialog = openSwap('Gas')
      fireEvent.change(
        within(dialog).getByLabelText('Laatste stand oude meter · Gas (optioneel)'),
        { target: { value: '4000' } },
      )
      fireEvent.click(within(dialog).getByRole('button', { name: 'Vervang' }))
      const alerts = within(dialog)
        .getAllByRole('alert')
        .map((each) => each.textContent)
      expect(alerts).toEqual([
        expect.stringContaining('Lager dan de vorige stand'),
        'Typ de eerste stand van de nieuwe meter.',
      ])
      expect(state.save).not.toHaveBeenCalled()
    })

    test('replaced meters are listed with their day and kept readings', () => {
      withMeters({
        replaced: [
          { _id: 'old', kind: 'gridImport', tariff: 't2', retiredAt: at('2026-11-14'), readingCount: 48 },
        ],
      })
      renderInGroup(<EnergySourcesPage />, { locale: 'nl' })
      expect(screen.getByText('Vervangen meters')).toBeTruthy()
      expect(screen.getByText('Stroom van het net, normaal (oude meter)')).toBeTruthy()
      expect(
        screen.getByText('Vervangen op 14 november 2026 · 48 standen blijven bewaard'),
      ).toBeTruthy()
    })
  })
})
