// @vitest-environment jsdom
/**
 * The address sheet (APP-579): any Member renames it or changes its House;
 * an admin removes it after an alert that lists what goes.
 */
import { createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { EnergyAddressScreen } from './energy-address-screen'
import {
  byTestId,
  callsTo,
  energyState,
  resetEnergyState,
  typeInto,
} from './energy-test-mocks'

vi.mock('react-native', async () => (await import('./energy-test-mocks')).reactNativeMock())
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
vi.mock('../../feedback/confirmDestructive', async () =>
  (await import('./energy-test-mocks')).confirmMock(),
)
vi.mock('../../components/LoadingSkeleton', async () =>
  (await import('./energy-test-mocks')).skeletonMock(),
)
vi.mock('../../ui/button', async () => (await import('./energy-test-mocks')).buttonMock())
vi.mock('../../ui/section-label', async () =>
  (await import('./energy-test-mocks')).sectionLabelMock(),
)
vi.mock('../../ui/field', async () => (await import('./energy-test-mocks')).fieldMock())
vi.mock('@expo/ui/community/menu', async () => (await import('./energy-test-mocks')).menuMock())

const ADDRESS = { _id: 'site1', name: 'Thuis', canRemove: true }
const REMOVAL = {
  name: 'Thuis',
  sources: ['Home Assistant'],
  channels: 7,
  hours: { count: 41_280, more: false },
  readings: { count: 96, more: false },
  contracts: 3,
  priceFeed: true,
  solar: 1,
  batteries: 0,
}

beforeEach(() => {
  resetEnergyState()
  energyState.queries['energy:address'] = ADDRESS
  energyState.queries['energy:removal'] = REMOVAL
  energyState.queries['houses:list'] = [{ _id: 'house1', name: 'Kerkstraat 12' }]
})

test('Save sends the new name and House, then goes back', async () => {
  const view = mount(createElement(EnergyAddressScreen))
  typeInto(byTestId('energy-address-name'), ' Vakantiehuis ')
  byTestId('energy-address-house-menu-house1')?.click()
  await settle()
  byTestId('energy-address-save')?.click()
  await settle()
  expect(callsTo('energy:updateSite')).toEqual([
    { groupSlug: 'home', siteId: 'site1', name: 'Vakantiehuis', houseId: 'house1' },
  ])
  expect(energyState.backs).toBe(1)
  view.unmount()
})

test('"None" clears the House link', async () => {
  energyState.queries['energy:address'] = { ...ADDRESS, houseId: 'house1' }
  const view = mount(createElement(EnergyAddressScreen))
  byTestId('energy-address-house-menu-none')?.click()
  await settle()
  byTestId('energy-address-save')?.click()
  await settle()
  expect(callsTo('energy:updateSite')).toEqual([
    { groupSlug: 'home', siteId: 'site1', name: 'Thuis', houseId: null },
  ])
  view.unmount()
})

test('a Member who is not an admin sees no Remove, and why', () => {
  energyState.queries['energy:address'] = { ...ADDRESS, canRemove: false }
  const view = mount(createElement(EnergyAddressScreen))
  expect(byTestId('energy-address-remove')).toBeNull()
  expect(document.body.textContent).toContain(
    'Only admins of the Group can remove the address.',
  )
  view.unmount()
})

test('Remove asks first, listing what goes, and removes only on confirm', async () => {
  const view = mount(createElement(EnergyAddressScreen))
  byTestId('energy-address-remove')?.click()
  expect(energyState.confirms).toHaveLength(1)
  expect(energyState.confirms[0]).toMatchObject({
    title: 'Remove Thuis?',
    confirm: 'Remove Thuis and its data',
    message: [
      'This deletes all energy data of this address for everyone in Home. It cannot be undone.',
      '• 1 source (Home Assistant)',
      '• 7 channels with 41,280 hourly values and 96 meter readings',
      '• 3 contracts and the price source',
      '• Solar panels',
    ].join('\n'),
  })
  expect(callsTo('energy:removeSite')).toEqual([])
  energyState.confirms[0]?.onConfirm()
  await settle()
  expect(callsTo('energy:removeSite')).toEqual([
    { groupSlug: 'home', siteId: 'site1' },
  ])
  expect(energyState.backs).toBe(1)
  view.unmount()
})

test('a refusal is said in words and nothing goes back', async () => {
  energyState.refuse = { kind: 'energy:adminOnly' }
  const view = mount(createElement(EnergyAddressScreen))
  byTestId('energy-address-remove')?.click()
  energyState.confirms[0]?.onConfirm()
  await settle()
  expect(byTestId('energy-address-problem')?.textContent).toBe(
    'Only admins of the Group can do this.',
  )
  expect(energyState.backs).toBe(0)
  view.unmount()
})
