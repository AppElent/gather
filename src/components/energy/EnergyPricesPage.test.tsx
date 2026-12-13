import { fireEvent, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { EnergyPricesPage } from './EnergyPricesPage'
import { priceDay, priceView } from './testing'

/** Prices per hour, today and tomorrow (APP-493). */

const state = vi.hoisted(() => ({ view: undefined as unknown }))

vi.mock('convex/react', () => ({ useQuery: () => state.view }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))
vi.mock('../../../convex/_generated/api', () => ({
  api: { energyPrices: { view: 'energyPrices:view' } },
}))

beforeEach(() => {
  localStorage.removeItem('gather:energy:price-basis')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T18:55:00Z'))
  state.view = priceView()
})
afterEach(() => {
  vi.useRealTimers()
})

const tomorrow = (name: string) =>
  fireEvent.click(screen.getByRole('tab', { name }))

describe('EnergyPricesPage', () => {
  test('today: the price now, the chart in words, the facts and the build-up', () => {
    renderInGroup(<EnergyPricesPage />)
    expect(
      screen.getByRole('heading', { name: 'Power now €0.400 per kWh' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Thuis · EnergyZero + Frank Energie')).toBeInTheDocument()
    const figure = screen.getByRole('figure', {
      name: 'Price per hour today. Now 40 cents. Cheapest 02:00 to 05:00, on average 20 cents. Most expensive at 19:00, 40 cents.',
    })
    expect(figure.querySelectorAll('[data-bar="cheapest"]')).toHaveLength(3)
    expect(figure.querySelectorAll('[data-bar="marked"]')).toHaveLength(1)
    expect(within(figure).getByText('Cheapest 3 hours')).toBeInTheDocument()
    expect(screen.getByText('02:00–05:00 · €0.200')).toBeInTheDocument()
    expect(screen.getByText('19:00 · €0.400')).toBeInTheDocument()
    const parts = screen.getByRole('figure', { name: /What makes up €0.400/ })
    expect(
      within(parts).getByText('Market price (EnergyZero)'),
    ).toBeInTheDocument()
    expect(within(parts).getByText('Markup Frank Energie')).toBeInTheDocument()
    expect(within(parts).getByText('VAT 21%')).toBeInTheDocument()
    expect(screen.getByText(/EnergyZero · tomorrow fetched/)).toBeInTheDocument()
  })

  test('tomorrow: its own hours, the most expensive outlined, no build-up', () => {
    renderInGroup(<EnergyPricesPage />, { locale: 'nl' })
    tomorrow('Morgen')
    const figure = screen.getByRole('figure', { name: /^Prijs per uur morgen\./ })
    expect(figure.querySelectorAll('[data-bar="marked"]')).toHaveLength(1)
    expect(figure.querySelectorAll('[data-bar="past"]')).toHaveLength(0)
    expect(screen.queryByText(/opgebouwd/)).not.toBeInTheDocument()
  })

  test('pointing at an hour says its price, and tomorrow closes it', () => {
    renderInGroup(<EnergyPricesPage />)
    const chart = screen.getByTestId('energy-prices-chart')
    fireEvent.click(chart.querySelector('[data-column="2"]') as HTMLElement)
    const callout = screen.getByTestId('energy-prices-chart-callout')
    expect(callout).toHaveTextContent('€0.20 per kWh')
    expect(callout).toHaveTextContent('02:00–03:00 · cheapest 3 hours')
    expect(chart).toHaveAttribute(
      'aria-valuetext',
      expect.stringMatching(/^02:00–03:00.*€0\.20 per kWh/),
    )
    tomorrow('Tomorrow')
    expect(
      screen.queryByTestId('energy-prices-chart-callout'),
    ).not.toBeInTheDocument()
  })

  test('before tomorrow is in, it says when to expect it', () => {
    vi.setSystemTime(new Date('2026-11-20T09:00:00Z'))
    state.view = priceView({ tomorrow: null })
    renderInGroup(<EnergyPricesPage />)
    tomorrow('Tomorrow')
    expect(
      screen.getByText('Tomorrow’s prices are expected around 13:30.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/has not given all prices/)).not.toBeInTheDocument()
  })

  test('overdue, it says so with when it last worked', () => {
    state.view = priceView({
      tomorrow: null,
      lastFetchedAt: Date.parse('2026-11-19T12:35:00Z'),
    })
    renderInGroup(<EnergyPricesPage />)
    tomorrow('Tomorrow')
    expect(
      screen.getByText('Tomorrow’s prices are not in yet.'),
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(
        /EnergyZero has not given all prices yet\. Last worked:/,
      ).length,
    ).toBeGreaterThan(0)
  })

  test('a refused key is said in words, and today stays', () => {
    state.view = priceView({
      provider: 'tibber',
      hasKey: true,
      status: 'needsKey',
      lastError: 'keyRejected',
    })
    renderInGroup(<EnergyPricesPage />)
    expect(
      screen.getByText(/Tibber refuses the key\. Save a new one\. Last worked:/),
    ).toBeInTheDocument()
    expect(screen.getByRole('figure', { name: /^Price per hour today/ })).toBeInTheDocument()
  })

  test('a negative price says what sending back costs', () => {
    const today = priceDay('2026-11-20', {})
    today.hours = today.hours.map((hour, index) =>
      index === 13 ? { ...hour, market: -0.05 } : hour,
    )
    state.view = priceView({ today })
    renderInGroup(<EnergyPricesPage />)
    expect(
      screen.getByText('Sending power back costs money from 13:00 to 14:00.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/you pay €0\.06 per kWh you send back/)).toBeInTheDocument()
  })

  test('without a dynamic contract it is the market price, and says so', () => {
    state.view = priceView({
      contract: null,
      today: priceDay('2026-11-20', {}, { basis: 'market', terms: null, exportFeeEurPerKwh: null }),
    })
    renderInGroup(<EnergyPricesPage />)
    expect(
      screen.getByRole('heading', { name: 'Market price now €0.300 per kWh' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Fill in a dynamic contract/)).toBeInTheDocument()
    expect(screen.queryByText(/What makes up/)).not.toBeInTheDocument()
  })
})

test('keyboard navigation, saved basis, and switching to a Tibber total without quotes', () => {
  const first = renderInGroup(<EnergyPricesPage />)
  const pill = () =>
    screen.getByRole('button', { name: /What does the price include/ })
  fireEvent.click(pill())
  expect(screen.getByRole('menuitemradio', { checked: true })).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' })
  const net = screen.getByRole('menuitemradio', { name: /^Excl. VAT As/ })
  expect(net).toHaveFocus()
  fireEvent.click(net)
  expect(
    screen.getByText('Power now €0.331 per kWh, excl. VAT'),
  ).toBeInTheDocument()
  expect(screen.getByText(/Now 33.1 cents/)).toBeInTheDocument()
  const chart = screen.getByTestId('energy-prices-chart')
  fireEvent.keyDown(chart, { key: 'ArrowRight' })
  expect(screen.getByTestId('energy-prices-chart-callout')).toHaveTextContent(
    '€0.33 per kWh',
  )
  fireEvent.keyDown(chart, { key: 'Escape' })
  fireEvent.click(pill())
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(pill()).toHaveFocus()
  fireEvent.click(pill())
  fireEvent.click(
    screen.getByRole('menuitemradio', { name: /Excl. VAT and energy tax/ }),
  )
  expect(screen.getByText('Energy tax').parentElement).toHaveClass(
    'line-through',
  )
  expect(screen.getByText('VAT 21%').parentElement).toHaveClass('line-through')
  first.unmount()
  const second = renderInGroup(<EnergyPricesPage />)
  expect(pill()).toHaveTextContent('Excl. taxes')
  expect(
    screen.getByText('Power now €0.231 per kWh, excl. VAT and energy tax'),
  ).toBeInTheDocument()
  tomorrow('Tomorrow')
  expect(screen.getByText(/18:00 · €0.313/)).toBeInTheDocument()
  second.unmount()
  const today = priceDay('2026-11-20', {}, { provider: 'tibber', terms: null })
  today.hours = today.hours.map((hour) => ({ ...hour, market: null }))
  state.view = priceView({ provider: 'tibber', today, tomorrow: null })
  renderInGroup(<EnergyPricesPage />)
  expect(pill()).toHaveTextContent('All in')
  fireEvent.click(pill())
  const disabled = screen.getByRole('menuitemradio', {
    name: /Tibber does not give/,
  })
  expect(disabled).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(disabled)
  expect(pill()).toHaveTextContent('All in')
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^Excl. VAT As/ }))
  expect(
    screen.getByText('Power now €0.248 per kWh, excl. VAT'),
  ).toBeInTheDocument()
  expect(screen.queryByText(/What makes up/)).toBeNull()
})
