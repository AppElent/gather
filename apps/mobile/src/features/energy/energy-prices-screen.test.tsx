// @vitest-environment jsdom
/** Prices per hour, today and tomorrow (APP-493). */
import { Stack } from 'expo-router'
import { createElement } from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { EnergyPricesScreen } from './energy-prices-screen'
import { byTestId, energyState, priceView, resetEnergyState } from './energy-test-mocks'

vi.mock('react-native', async () => (await import('./energy-test-mocks')).reactNativeMock())
vi.mock('react-native-svg', async () => (await import('./energy-test-mocks')).svgMock())
vi.mock('react-native-safe-area-context', async () =>
  (await import('./energy-test-mocks')).safeAreaMock(),
)
vi.mock('expo-router', async () => (await import('./energy-test-mocks')).routerMock())
vi.mock('convex/react', async () => (await import('./energy-test-mocks')).convexReactMock())
vi.mock('../../convex/api', async () => (await import('./energy-test-mocks')).apiMock())
vi.mock('../../convex/queries', async () => (await import('./energy-test-mocks')).queriesMock())
vi.mock('../../group/GroupProvider', async () => (await import('./energy-test-mocks')).groupMock())
vi.mock('../../i18n', async () => (await import('./energy-test-mocks')).i18nMock())
vi.mock('../../theme/icons', async () => (await import('./energy-test-mocks')).iconsMock())
vi.mock('../../theme/tokens', async () => (await import('./energy-test-mocks')).tokensMock())
vi.mock('../../feedback/haptics', async () => (await import('./energy-test-mocks')).hapticsMock())
vi.mock('../../components/LoadingSkeleton', async () =>
  (await import('./energy-test-mocks')).skeletonMock(),
)
vi.mock('../../components/DateTimeField', async () =>
  (await import('./energy-test-mocks')).dateTimeMock(),
)
vi.mock('../../ui/button', async () => (await import('./energy-test-mocks')).buttonMock())
vi.mock('../../ui/card', async () => (await import('./energy-test-mocks')).cardMock())
vi.mock('../../ui/section-label', async () =>
  (await import('./energy-test-mocks')).sectionLabelMock(),
)
vi.mock('../../ui/inset-list', async () => (await import('./energy-test-mocks')).insetListMock())
vi.mock('../../ui/text-scale', async () => (await import('./energy-test-mocks')).textScaleMock())
vi.mock('../../modules/moduleDestination', async () =>
  (await import('./energy-test-mocks')).moduleDestinationMock(),
)
vi.mock('../../ui/field', async () => (await import('./energy-test-mocks')).fieldMock())
vi.mock('../../ui/module-tile', async () => (await import('./energy-test-mocks')).moduleTileMock())
vi.mock('../../ui/wash-header', async () => (await import('./energy-test-mocks')).washHeaderMock())
vi.mock('@expo/ui/community/menu', async () => (await import('./energy-test-mocks')).menuMock())

vi.mock('../../feedback/confirmDestructive', async () =>
  (await import('./energy-test-mocks')).confirmMock(),
)

vi.mock('../../components/Segmented', async () =>
  (await import('./energy-test-mocks')).segmentedMock(),
)

const storage = vi.hoisted(() => new Map<string, string>())
vi.mock('expo-sqlite/kv-store', () => ({
  default: {
    getItemSync: (key: string) => storage.get(key) ?? null,
    setItemSync: (key: string, value: string) => storage.set(key, value),
  },
}))

beforeEach(() => {
  storage.clear()
  resetEnergyState()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-23T12:10:00Z'))
  energyState.queries['energyPrices:view'] = priceView()
})
afterEach(() => {
  vi.useRealTimers()
})

const text = () => document.body.textContent ?? ''
const label = (id: string) => byTestId(id)?.getAttribute('aria-label')

test.each(['android', 'ios'] as const)('Prices keeps the native header in layout on Android only (%s)', (os) => {
  const screen = vi.spyOn(Stack, 'Screen')
  const original = Platform.OS
  try {
    Object.assign(Platform, { OS: os })
    const view = mount(createElement(EnergyPricesScreen))
    view.unmount()
    expect(screen.mock.calls[0]?.[0].options).toMatchObject({
      headerShown: true,
      headerTransparent: os === 'ios',
    })
  } finally {
    Object.assign(Platform, { OS: original })
    screen.mockRestore()
  }
})

test('today: the price now, the chart in words, the facts and the build-up', () => {
  const view = mount(createElement(EnergyPricesScreen))
  expect(energyState.wash).toEqual({
    count: 'Power now €0.400 per kWh',
    sub: 'Thuis · EnergyZero + Frank Energie',
  })
  expect(label('energy-prices-chart')).toBe(
    'Price per hour today. Now 40 cents. Cheapest 02:00 to 05:00, on average 20 cents. Most expensive at 13:00, 40 cents.',
  )
  expect(byTestId('energy-prices-facts')?.textContent).toContain(
    '02:00–05:00 · €0.200',
  )
  expect(byTestId('energy-price-build-up')?.textContent).toContain(
    'What makes up €0.400',
  )
  expect(text()).toContain('EnergyZero · tomorrow fetched')
  byTestId('energy-prices-source')?.click()
  expect(energyState.pushes).toEqual(['/all/energy/price-source'])
  view.unmount()
})

test('tomorrow has its own chart and no build-up', async () => {
  const view = mount(createElement(EnergyPricesScreen))
  byTestId('segment-tomorrow')?.click()
  await settle()
  expect(label('energy-prices-chart')).toMatch(/^Price per hour tomorrow\. Cheapest 12:00 to 15:00/)
  expect(byTestId('energy-price-build-up')).toBeNull()
  view.unmount()
})

test('before tomorrow is in, it says when to expect it', async () => {
  energyState.queries['energyPrices:view'] = priceView({ tomorrow: null })
  const view = mount(createElement(EnergyPricesScreen))
  byTestId('segment-tomorrow')?.click()
  await settle()
  expect(text()).toContain('Tomorrow’s prices are expected around 13:30.')
  expect(byTestId('energy-prices-chart')).toBeNull()
  view.unmount()
})

test('a failed fetch is said in words with the last good time, and today stays', () => {
  energyState.queries['energyPrices:view'] = priceView({
    provider: 'tibber',
    status: 'error',
    lastError: 'unreachable',
  })
  const view = mount(createElement(EnergyPricesScreen))
  expect(text()).toMatch(/Tibber does not answer\. Last worked: .*12:40/)
  expect(byTestId('energy-prices-chart')).not.toBeNull()
  view.unmount()
})

test('the cheapest-hours push opens Prices on tomorrow (APP-499)', () => {
  energyState.params = { day: '2026-11-24' }
  const view = mount(createElement(EnergyPricesScreen))
  expect(byTestId('segment-tomorrow')?.getAttribute('aria-selected')).toBe('true')
  expect(label('energy-prices-chart')).toMatch(/^Price per hour tomorrow\./)
  view.unmount()
})

test('a push tapped the day after opens on today', () => {
  energyState.params = { day: '2026-11-23' }
  const view = mount(createElement(EnergyPricesScreen))
  expect(byTestId('segment-today')?.getAttribute('aria-selected')).toBe('true')
  view.unmount()
})

test('the device remembers the choice, even across a temporary unsupported source', async () => {
  const first = mount(createElement(EnergyPricesScreen))
  byTestId('energy-price-basis-exVat')?.click()
  await settle()
  expect(energyState.wash).toMatchObject({
    count: 'Power now €0.331 per kWh, excl. VAT',
  })
  byTestId('energy-price-basis-bare')?.click()
  await settle()
  expect(label('energy-prices-chart')).toContain('Now 23.1 cents')
  expect(text()).toContain(
    'The chart shows only the market price and purchase fee.',
  )
  first.unmount()
  const today = priceView().today
  energyState.queries['energyPrices:view'] = priceView({
    today: {
      ...today,
      terms: null,
      provider: 'tibber',
      hours: today.hours.map((hour) => ({ ...hour, market: null })),
    },
    provider: 'tibber',
    tomorrow: null,
  })
  const account = mount(createElement(EnergyPricesScreen))
  expect(text()).toContain('All in')
  expect(byTestId('energy-price-basis-bare')?.hasAttribute('disabled')).toBe(true)
  expect(byTestId('energy-price-build-up')).toBeNull()
  byTestId('energy-price-basis-bare')?.click()
  await settle()
  expect(energyState.wash).toMatchObject({ count: 'Power now €0.400 per kWh' })
  account.unmount()
  energyState.queries['energyPrices:view'] = priceView({
    today: { ...today, basis: 'market', terms: null },
    contract: null,
  })
  const market = mount(createElement(EnergyPricesScreen))
  expect(byTestId('energy-price-basis')).toBeNull()
  expect(text()).toContain('under Contract')
  market.unmount()
  energyState.queries['energyPrices:view'] = priceView()
  const restored = mount(createElement(EnergyPricesScreen))
  expect(energyState.wash).toMatchObject({
    count: 'Power now €0.231 per kWh, excl. VAT and energy tax',
  })
  restored.unmount()
})
