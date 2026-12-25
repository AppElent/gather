// @vitest-environment jsdom
/** Sources (APP-495): each source with its state in words, for everyone; connecting is for admins. */
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'
import { ENELOGIC_WEB_URL, EnergySourcesScreen } from './energy-sources-screen'
import {
  byTestId,
  callsTo,
  energyState,
  resetEnergyState,
  typeInto,
} from './energy-test-mocks'

vi.mock('react-native-keyboard-controller', async () =>
  (await import('./energy-test-mocks')).keyboardControllerMock(),
)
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
vi.mock('../../ui/screen-header', async () =>
  (await import('./energy-test-mocks')).screenHeaderMock(),
)
vi.mock('../../ui/wash-header', async () => (await import('./energy-test-mocks')).washHeaderMock())
const opened = vi.hoisted(() => [] as string[])
vi.mock('../../feedback/openWebPage', () => ({
  openWebPage: async (url: string) => {
    opened.push(url)
  },
}))
vi.mock('@expo/ui/community/menu', async () => (await import('./energy-test-mocks')).menuMock())
vi.mock('../../components/NativeSheet', async () =>
  (await import('./energy-test-mocks')).nativeSheetMock(),
)



const list = {
  siteName: 'Thuis',
  canManage: true,
  homeAssistantAddress: null,
  sources: [
    {
      _id: 'ha',
      kind: 'homeAssistant',
      label: 'Home Assistant',
      status: 'ok',
      connected: true,
      lastSyncedAt: Date.parse('2026-11-23T11:15:00Z'),
      channelCount: 3,
      readings: [],
    },
  ],
  channels: [
    { _id: 'c1', sourceId: 'ha', kind: 'gridImport', tariff: 'low' },
    { _id: 'c2', sourceId: 'ha', kind: 'gridImport', tariff: 'normal' },
    { _id: 'c3', sourceId: 'ha', kind: 'gas' },
  ],
  assets: [],
  meters: [],
  replaced: [],
}

beforeEach(() => {
  resetEnergyState()
  opened.length = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-23T12:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

test('a connected source says when it was read, and opens its connection', () => {
  energyState.queries['energySources:list'] = list
  const view = mount(createElement(EnergySourcesScreen))
  const row = byTestId('energy-source-row-homeAssistant')
  expect(row?.textContent).toContain('12:15')
  expect(row?.querySelector('[data-tone="danger"]')).toBeNull()
  // A split meter is one row of the channels list.
  expect(byTestId('energy-channels')?.children).toHaveLength(2)
  // One Home Assistant per address.
  expect(byTestId('energy-add-home-assistant')).toBeNull()
  row?.click()
  expect(energyState.pushes).toEqual(['/all/energy/connect'])
  view.unmount()
})

test.each([
  ['unreachable', 'error', en.energy.sources.problems.unreachable],
  ['badToken', 'needsReconnect', en.energy.sources.problems.badToken],
] as const)('%s reads as a problem with the last time', (lastError, status, words) => {
  energyState.queries['energySources:list'] = {
    ...list,
    sources: [{ ...list.sources[0], status, lastError }],
  }
  const view = mount(createElement(EnergySourcesScreen))
  const line = byTestId('energy-source-row-homeAssistant')?.querySelector(
    '[data-tone="danger"]',
  )
  expect(line?.textContent).toContain(words)
  expect(line?.textContent).toContain('12:15')
  expect(byTestId('energy-channels')).not.toBeNull()
  view.unmount()
})

test('a sensor that stopped reporting is flagged on its source and its channel', () => {
  energyState.queries['energySources:list'] = {
    ...list,
    sources: [{ ...list.sources[0], lastError: 'statisticStale|sensor.p1_gas' }],
    channels: [
      { ...list.channels[0], statisticId: 'sensor.t1' },
      { ...list.channels[1], statisticId: 'sensor.t2' },
      { ...list.channels[2], statisticId: 'sensor.p1_gas' },
    ],
  }
  const view = mount(createElement(EnergySourcesScreen))
  const line = byTestId('energy-source-row-homeAssistant')?.querySelector(
    '[data-tone="danger"]',
  )
  expect(line?.textContent).toContain('sensor.p1_gas')
  expect(line?.textContent).toContain('12:15')
  const flagged = byTestId('energy-channels')?.querySelectorAll('[data-tone="danger"]')
  expect([...(flagged ?? [])].map((each) => each.textContent)).toEqual([
    'Home Assistant · stopped reporting',
  ])
  view.unmount()
})

test('a Member sees the sources but cannot connect one', () => {
  energyState.queries['energySources:list'] = {
    ...list,
    canManage: false,
    sources: [],
    channels: [],
  }
  const view = mount(createElement(EnergySourcesScreen))
  const row = byTestId('energy-add-home-assistant')
  expect(row?.textContent).toContain(en.energy.sources.adminsConnect)
  row?.click()
  expect(energyState.pushes).toEqual([])
  byTestId('energy-add-manual')?.click()
  expect(energyState.pushes).toEqual(['/all/energy/readings'])
  view.unmount()
})

test('Enelogic connects on the web: its rows open the web page', () => {
  energyState.queries['energySources:list'] = list
  const view = mount(createElement(EnergySourcesScreen))
  const add = byTestId('energy-add-enelogic')
  expect(add?.textContent).toContain(en.energy.enelogic.onTheWeb)
  add?.click()
  expect(opened).toEqual([ENELOGIC_WEB_URL])
  expect(energyState.pushes).toEqual([])
  view.unmount()

  energyState.queries['energySources:list'] = {
    ...list,
    sources: [
      ...list.sources,
      { ...list.sources[0], _id: 'en', kind: 'enelogic', label: 'Enelogic' },
    ],
  }
  const again = mount(createElement(EnergySourcesScreen))
  expect(byTestId('energy-add-enelogic')).toBeNull()
  byTestId('energy-source-row-enelogic')?.click()
  expect(opened).toEqual([ENELOGIC_WEB_URL, ENELOGIC_WEB_URL])
  again.unmount()
})

test('a Member cannot connect Enelogic', () => {
  energyState.queries['energySources:list'] = {
    ...list,
    canManage: false,
  }
  const view = mount(createElement(EnergySourcesScreen))
  const add = byTestId('energy-add-enelogic')
  expect(add?.textContent).toContain(en.energy.sources.adminsConnectEnelogic)
  add?.click()
  expect(opened).toEqual([])
  view.unmount()
})

test('with two roofs each inverter says whose it is, and picking saves (APP-1011)', async () => {
  energyState.queries['energySources:list'] = {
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
  const view = mount(createElement(EnergySourcesScreen))
  expect(byTestId('energy-channels')?.children).toHaveLength(3)
  expect(byTestId('energy-channel-c1')?.textContent).toContain('Dak')
  expect(byTestId('energy-channel-c2')?.textContent).toContain('sensor.inv2')
  expect(byTestId('energy-channel-c2')?.textContent).toContain(
    en.energy.sources.assetNone,
  )
  byTestId('energy-channel-asset-c2-shed')?.click()
  await Promise.resolve()
  expect(energyState.calls).toContainEqual({
    name: 'energySources:setChannelAsset',
    args: { groupSlug: 'home', channelId: 'c2', assetId: 'shed' },
  })
  view.unmount()
})

test('one asset of a kind asks nothing', () => {
  energyState.queries['energySources:list'] = {
    ...list,
    channels: [{ _id: 'c1', sourceId: 'ha', kind: 'solar', assetId: 'roof' }],
    assets: [{ _id: 'roof', kind: 'solar', name: 'Dak' }],
  }
  const view = mount(createElement(EnergySourcesScreen))
  expect(byTestId('energy-channel-asset-c1')).toBeNull()
  view.unmount()
})

describe('replacing a meter (APP-721)', () => {
  const at = (day: string) => Date.parse(`${day}T11:00:00Z`)
  const meters = [
    { _id: 't1', kind: 'gridImport', tariff: 't1', unit: 'kWh', last: { value: 9881, at: at('2026-11-01') } },
    { _id: 't2', kind: 'gridImport', tariff: 't2', unit: 'kWh', last: { value: 12406, at: at('2026-11-01') } },
    { _id: 'gas', kind: 'gas', unit: 'm3', last: { value: 4120, at: at('2026-11-01') } },
  ]
  const withMeters = (extra = {}) => {
    energyState.queries['energySources:list'] = {
      ...list,
      sources: [],
      channels: [],
      meters,
      ...extra,
    }
  }
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  const checked = (id: string) =>
    (byTestId(`energy-swap-pick-${id}`) as HTMLInputElement | null)?.checked

  test('⋯ › Replace meter opens the sheet with low and normal on together', () => {
    withMeters()
    const view = mount(createElement(EnergySourcesScreen))
    expect(byTestId('energy-meter-t2')?.textContent).toContain(
      'Last reading 12,406 kWh · November 1',
    )
    act(() => byTestId('energy-meter-menu-t2-swap')?.click())
    expect(byTestId('native-sheet')?.getAttribute('aria-label')).toBe('Replace meter')
    expect([checked('t1'), checked('t2'), checked('gas')]).toEqual([true, true, false])
    view.unmount()
  })

  test('replacing sends the day and both readings, then says it is done', async () => {
    withMeters()
    const view = mount(createElement(EnergySourcesScreen))
    act(() => byTestId('energy-meter-menu-gas-swap')?.click())
    act(() => typeInto(byTestId('energy-swap-last-gas'), '4130'))
    act(() => typeInto(byTestId('energy-swap-first-gas'), '0.5'))
    act(() => byTestId('energy-swap-confirm')?.click())
    await settle()
    expect(callsTo('energyReadings:swapMeter')).toEqual([
      {
        groupSlug: 'home',
        day: '2026-11-23',
        meters: [{ channelId: 'gas', lastValue: 4130, firstValue: 0.5 }],
      },
    ])
    expect(byTestId('native-sheet')).toBeNull()
    expect(view.container.textContent).toContain('Meter replaced.')
    view.unmount()
  })

  test('a missing first reading is refused in its row, without sending', async () => {
    withMeters()
    const view = mount(createElement(EnergySourcesScreen))
    act(() => byTestId('energy-meter-menu-gas-swap')?.click())
    act(() => byTestId('energy-swap-confirm')?.click())
    await settle()
    expect(byTestId('energy-swap-first-gas-problem')?.textContent).toBe(
      en.energy.sources.swapNewNeeded,
    )
    expect(callsTo('energyReadings:swapMeter')).toEqual([])
    view.unmount()
  })

  test('replaced meters are listed with their day and kept readings', () => {
    withMeters({
      replaced: [
        { _id: 'old', kind: 'gridImport', tariff: 't2', retiredAt: at('2026-11-14'), readingCount: 48 },
      ],
    })
    const view = mount(createElement(EnergySourcesScreen))
    const row = byTestId('energy-replaced-old')
    expect(row?.textContent).toContain('(old meter)')
    expect(row?.textContent).toContain('Replaced on November 14 · 48 readings kept')
    view.unmount()
  })
})

test('the address opens its sheet, for every Member (APP-579)', () => {
  energyState.queries['energySources:list'] = { ...list, canManage: false }
  const view = mount(createElement(EnergySourcesScreen))
  const row = byTestId('energy-address-row')
  expect(row?.textContent).toContain('Thuis')
  row?.click()
  expect(energyState.pushes).toEqual(['/all/energy/address'])
  view.unmount()
})

test('HomeWizard pairs on this phone for an admin, and a Member is told who can (APP-498)', () => {
  energyState.queries['energySources:list'] = list
  const admin = mount(createElement(EnergySourcesScreen))
  const add = byTestId('energy-add-homewizard')
  expect(add?.textContent).toContain(en.energy.sources.addHomeWizardSub)
  add?.click()
  expect(energyState.pushes).toEqual(['/all/energy/homewizard'])
  admin.unmount()

  energyState.pushes = []
  energyState.queries['energySources:list'] = { ...list, canManage: false }
  const member = mount(createElement(EnergySourcesScreen))
  const row = byTestId('energy-add-homewizard')
  expect(row?.textContent).toContain(en.energy.sources.adminsPairHomeWizard)
  row?.click()
  expect(energyState.pushes).toEqual([])
  member.unmount()
})

test('a paired HomeWizard says whose phone read it last, at home (APP-498)', () => {
  energyState.queries['energySources:list'] = {
    ...list,
    sources: [
      ...list.sources,
      {
        _id: 'hw',
        kind: 'homeWizard',
        label: 'HomeWizard',
        status: 'ok',
        connected: true,
        lastSyncedAt: Date.parse('2026-11-23T11:02:00Z'),
        lastReadBy: 'Bram',
        channelCount: 2,
        readings: [],
      },
    ],
  }
  const view = mount(createElement(EnergySourcesScreen))
  const row = byTestId('energy-source-row-homeWizard')
  expect(row?.textContent).toContain('12:02')
  expect(row?.textContent).toContain('Bram')
  expect(document.body.textContent).toContain(en.energy.homeWizard.sourceNote)
  expect(byTestId('energy-add-homewizard')).toBeNull()
  row?.click()
  expect(energyState.pushes).toEqual(['/all/energy/homewizard'])
  view.unmount()
})
