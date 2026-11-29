// @vitest-environment jsdom
/** Energy settings: the cheapest-hours push, one Member's own (APP-499). */
import { createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { EnergySettingsScreen } from './energy-settings-screen'
import { byTestId, callsTo, energyState, resetEnergyState } from './energy-test-mocks'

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
vi.mock('@expo/ui/community/menu', async () => (await import('./energy-test-mocks')).menuMock())

vi.mock('../../feedback/confirmDestructive', async () =>
  (await import('./energy-test-mocks')).confirmMock(),
)

vi.mock('../../components/Segmented', async () =>
  (await import('./energy-test-mocks')).segmentedMock(),
)


const asked: string[] = []
vi.mock('../notifications/use-push-permission', () => ({
  usePushPermission: () => ({
    permission: 'undetermined',
    ask: async (reason: string) => {
      asked.push(reason)
      return true
    },
  }),
}))
vi.mock('../../observability/native-presentation', () => ({ showAlert: () => {} }))

beforeEach(() => {
  resetEnergyState()
  asked.length = 0
})

const text = () => document.body.textContent ?? ''
const checkbox = (id: string) => byTestId(id) as HTMLInputElement | null

test('off: one switch and the line on when it comes', () => {
  energyState.queries['energyCheapestPush:mine'] = null
  const view = mount(createElement(EnergySettingsScreen))
  expect(checkbox('energy-cheapest-push')?.checked).toBe(false)
  expect(checkbox('energy-cheapest-push-negative')).toBeNull()
  expect(byTestId('segment-3')).toBeNull()
  expect(text()).toContain('Cheapest hours tomorrow')
  expect(text()).toContain('One notification a day, shortly after tomorrow’s prices arrive')
  view.unmount()
})

test('turning it on starts at 3 hours with negative prices, and asks for notifications', async () => {
  energyState.queries['energyCheapestPush:mine'] = null
  const view = mount(createElement(EnergySettingsScreen))
  checkbox('energy-cheapest-push')?.click()
  await settle()
  expect(callsTo('energyCheapestPush:setMine')).toEqual([
    { groupSlug: 'home', setting: { blockHours: 3, includeNegative: true } },
  ])
  expect(asked).toEqual(['settings'])
  view.unmount()
})

test('on: the block and the negative hours change the setting, off clears it', async () => {
  energyState.queries['energyCheapestPush:mine'] = { blockHours: 3, includeNegative: true }
  const view = mount(createElement(EnergySettingsScreen))
  expect(byTestId('segment-3')?.getAttribute('aria-selected')).toBe('true')
  expect(byTestId('segment-1')?.textContent).toBe('1 hour')
  byTestId('segment-2')?.click()
  checkbox('energy-cheapest-push-negative')?.click()
  checkbox('energy-cheapest-push')?.click()
  await settle()
  expect(callsTo('energyCheapestPush:setMine')).toEqual([
    { groupSlug: 'home', setting: { blockHours: 2, includeNegative: true } },
    { groupSlug: 'home', setting: { blockHours: 3, includeNegative: false } },
    { groupSlug: 'home', setting: null },
  ])
  expect(asked).toEqual([])
  view.unmount()
})
