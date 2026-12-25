// @vitest-environment jsdom
/**
 * Meter readings (APP-494, designs/energy section 10): a reading lower than
 * the one before it is refused in its row before anything is sent, a good
 * one is saved, and a Group without meters first says which it reads. A
 * typed reading is deleted by swipe or hold, only after the alert (APP-714).
 */
import { amsterdamIsoDate } from '@gather/core/civil-date'
import { act, createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount, settle } from '../../testing/dom'
import { EnergyReadingsScreen } from './energy-readings-screen'
import {
  blur,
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
vi.mock('../../feedback/confirmDestructive', async () =>
  (await import('./energy-test-mocks')).confirmMock(),
)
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

const meter = {
  _id: 'c1',
  kind: 'gridImport',
  tariff: 't1',
  unit: 'kWh',
  previous: { value: 1234.5, at: Date.UTC(2026, 9, 1, 10) },
  onDay: null,
  next: null,
}

beforeEach(() => {
  resetEnergyState()
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: [],
    channels: [meter],
  }
})

test('a reading lower than the previous one is refused in its row, without saving', async () => {
  const view = mount(createElement(EnergyReadingsScreen))
  typeInto(byTestId('energy-reading-c1'), '1000')
  await settle()
  expect(byTestId('energy-reading-c1-problem')).toBeNull()
  byTestId('energy-readings-save')?.click()
  await settle()
  expect(byTestId('energy-reading-c1-problem')?.textContent).toBe(
    'Lower than the previous reading (1,234.5). New meter? Then choose Replace meter under Sources.',
  )
  expect(callsTo('energyReadings:save')).toEqual([])
  view.unmount()
})

test('leaving a field shows its problem straight away', async () => {
  const view = mount(createElement(EnergyReadingsScreen))
  typeInto(byTestId('energy-reading-c1'), 'abc')
  blur(byTestId('energy-reading-c1'))
  await settle()
  expect(byTestId('energy-reading-c1-problem')?.textContent).toBe(
    en.energy.readings.notANumber,
  )
  view.unmount()
})

test('nothing typed asks for one reading', async () => {
  const view = mount(createElement(EnergyReadingsScreen))
  byTestId('energy-readings-save')?.click()
  await settle()
  expect(byTestId('energy-readings-problem')?.textContent).toBe(
    en.energy.readings.nothingTyped,
  )
  expect(callsTo('energyReadings:save')).toEqual([])
  view.unmount()
})

test('a good reading is saved for the day and the screen closes', async () => {
  const view = mount(createElement(EnergyReadingsScreen))
  typeInto(byTestId('energy-reading-c1'), '1240.5')
  await settle()
  byTestId('energy-readings-save')?.click()
  await settle()
  expect(callsTo('energyReadings:save')).toEqual([
    {
      groupSlug: 'home',
      day: amsterdamIsoDate(),
      readings: [{ channelId: 'c1', value: 1240.5 }],
    },
  ])
  expect(energyState.backs).toBe(1)
  view.unmount()
})

test('without meters, the setup card sends which meters the Group reads', async () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: false,
    lastReadingAt: null,
    measured: [],
    channels: [],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  expect(byTestId('energy-meter-setup')).not.toBeNull()
  expect(byTestId('energy-readings-save')).toBeNull()
  expect((byTestId('energy-setup-split') as HTMLInputElement).checked).toBe(true)
  expect((byTestId('energy-setup-export') as HTMLInputElement).checked).toBe(false)
  byTestId('energy-setup-export')?.click()
  byTestId('energy-setup-gas')?.click()
  await settle()
  byTestId('energy-setup-submit')?.click()
  await settle()
  expect(callsTo('energyReadings:setupChannels')).toEqual([
    {
      groupSlug: 'home',
      split: true,
      export: true,
      gas: false,
      sourceLabel: en.energy.site.manualSourceLabel,
    },
  ])
  view.unmount()
})

test('a connected source that measures the meters leaves nothing to set up', async () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: ['gridImport', 'gridExport', 'gas'],
    channels: [],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  expect(byTestId('energy-meter-setup')?.textContent).toBe(
    en.energy.readings.measuredTitle + en.energy.readings.measuredBody,
  )
  expect(byTestId('energy-setup-submit')).toBeNull()
  view.unmount()
})

test('only a meter the connected source does not measure can be added', async () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: ['gridImport', 'gridExport'],
    channels: [],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  expect(byTestId('energy-setup-split')).toBeNull()
  expect(byTestId('energy-setup-export')).toBeNull()
  byTestId('energy-setup-gas')?.click()
  await settle()
  byTestId('energy-setup-submit')?.click()
  await settle()
  expect(callsTo('energyReadings:setupChannels')).toMatchObject([
    { export: false, gas: true },
  ])
  view.unmount()
})

const gasMeter = { ...meter, _id: 'c2', kind: 'gas', tariff: undefined, unit: 'm3' }

test('typed gas while Home Assistant measures electricity offers no electricity meter', () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: ['gridImport'],
    channels: [gasMeter],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  expect(byTestId('energy-readings-save')).not.toBeNull()
  expect(byTestId('energy-electricity-setup')).toBeNull()
  view.unmount()
})

test('after Home Assistant disconnects, typed gas offers the electricity meter', async () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: [],
    channels: [gasMeter],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  expect(byTestId('energy-readings-save')).not.toBeNull()
  expect(byTestId('energy-electricity-setup')?.textContent).toContain(
    en.energy.readings.electricityTitle,
  )
  expect(byTestId('energy-setup-export')).toBeNull()
  expect(byTestId('energy-setup-gas')).toBeNull()
  byTestId('energy-setup-split')?.click()
  await settle()
  byTestId('energy-setup-submit')?.click()
  await settle()
  expect(callsTo('energyReadings:setupChannels')).toEqual([
    {
      groupSlug: 'home',
      split: false,
      export: false,
      gas: false,
      sourceLabel: en.energy.site.manualSourceLabel,
    },
  ])
  view.unmount()
})

test('the bar above each decimal keypad moves on and puts the keyboard away', () => {
  energyState.queries['energyReadings:form'] = {
    hasManualSource: true,
    lastReadingAt: null,
    measured: [],
    channels: [meter, { ...meter, _id: 'c2', tariff: 't2' }],
  }
  const view = mount(createElement(EnergyReadingsScreen))
  // No bar until a field has focus, then only that field's.
  expect(byTestId('energy-reading-c1-done')).toBeNull()
  expect(byTestId('energy-reading-c2-done')).toBeNull()
  act(() => (byTestId('energy-reading-c1') as HTMLInputElement).focus())
  expect(byTestId('energy-reading-c1-done')?.textContent).toBe(en.actions.done)
  expect(byTestId('energy-reading-c1-next')?.textContent).toBe(en.actions.next)
  expect(byTestId('energy-reading-c2-done')).toBeNull()
  act(() => byTestId('energy-reading-c1-done')?.click())
  expect(energyState.keyboardDismissals).toBe(1)
  // Next hands focus, and the bar, to the second field, which has no Next.
  act(() => byTestId('energy-reading-c1-next')?.click())
  expect(document.activeElement).toBe(byTestId('energy-reading-c2'))
  expect(byTestId('energy-reading-c1-done')).toBeNull()
  expect(byTestId('energy-reading-c2-done')?.textContent).toBe(en.actions.done)
  expect(byTestId('energy-reading-c2-next')).toBeNull()
  act(() => byTestId('energy-reading-c2-done')?.click())
  expect(energyState.keyboardDismissals).toBe(2)
  expect(callsTo('energyReadings:save')).toEqual([])
  view.unmount()
})

const typed = {
  _id: 'r1',
  kind: 'gridImport',
  tariff: 't1',
  unit: 'kWh',
  value: 1240.5,
  at: Date.UTC(2026, 10, 10, 11),
}

test('typed readings are listed below the form, newest first', async () => {
  energyState.queries['energyReadings:recent'] = [typed]
  const view = mount(createElement(EnergyReadingsScreen))
  await settle()
  const row = byTestId('energy-recent-r1')
  expect(row?.textContent).toContain('From the grid, off-peak')
  expect(row?.textContent).toContain('1,240.5 kWh on November 10, 2026')
  view.unmount()
})

test('no typed readings, no list', async () => {
  energyState.queries['energyReadings:recent'] = []
  const view = mount(createElement(EnergyReadingsScreen))
  await settle()
  expect(byTestId('energy-recent-readings')).toBeNull()
  view.unmount()
})

test('swiping to Delete asks first, and only confirming deletes', async () => {
  energyState.queries['energyReadings:recent'] = [typed]
  const view = mount(createElement(EnergyReadingsScreen))
  await settle()
  byTestId('energy-recent-r1-swipe-delete')?.click()
  await settle()
  // Asked, nothing sent yet: dismissing the alert leaves the reading.
  expect(energyState.confirms).toHaveLength(1)
  expect(energyState.confirms[0]).toMatchObject({
    title: en.energy.readings.deleteTitle,
    message:
      'From the grid, off-peak: 1,240.5 kWh on November 10, 2026. Usage and costs for the days around it are worked out again without it.',
    confirm: en.common.actions.delete,
  })
  expect(callsTo('energyReadings:remove')).toEqual([])

  energyState.confirms[0]?.onConfirm()
  await settle()
  expect(callsTo('energyReadings:remove')).toEqual([
    { groupSlug: 'home', readingId: 'r1' },
  ])
  view.unmount()
})

test('holding a row offers the same Delete', async () => {
  energyState.queries['energyReadings:recent'] = [typed]
  const view = mount(createElement(EnergyReadingsScreen))
  await settle()
  byTestId('energy-recent-r1-menu-delete')?.click()
  await settle()
  expect(energyState.confirms).toHaveLength(1)
  expect(callsTo('energyReadings:remove')).toEqual([])
  view.unmount()
})

test('a refused delete says why', async () => {
  energyState.queries['energyReadings:recent'] = [typed]
  energyState.refuse = { kind: 'energy:readingNotFound' }
  const view = mount(createElement(EnergyReadingsScreen))
  await settle()
  byTestId('energy-recent-r1-swipe-delete')?.click()
  await settle()
  energyState.confirms[0]?.onConfirm()
  await settle()
  expect(byTestId('energy-recent-problem')?.textContent).toBe(
    en.energy.refusals.readingNotFound,
  )
  view.unmount()
})
