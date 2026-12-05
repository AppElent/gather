// @vitest-environment jsdom
/** Pairing HomeWizard (APP-498): find, switch, press the button, saved. */
import { act, createElement } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { HomeWizardLocal } from '../../../../modules/homewizard-local'
import { en } from '../../../i18n/messages/en'
import { mount } from '../../../testing/dom'
import { byTestId, callsTo, energyState, resetEnergyState } from '../energy-test-mocks'
import { EnergyHomeWizardScreen } from './energy-homewizard-screen'

vi.mock('../../../../modules/homewizard-local', () => ({ homeWizardLocal: null }))
vi.mock('react-native', async () => (await import('../energy-test-mocks')).reactNativeMock())
vi.mock('react-native-safe-area-context', async () =>
  (await import('../energy-test-mocks')).safeAreaMock(),
)
vi.mock('expo-router', async () => (await import('../energy-test-mocks')).routerMock())
vi.mock('convex/react', async () => (await import('../energy-test-mocks')).convexReactMock())
vi.mock('../../../convex/api', async () => (await import('../energy-test-mocks')).apiMock())
vi.mock('../../../convex/queries', async () => (await import('../energy-test-mocks')).queriesMock())
vi.mock('../../../group/GroupProvider', async () => (await import('../energy-test-mocks')).groupMock())
vi.mock('../../../i18n', async () => (await import('../energy-test-mocks')).i18nMock())
vi.mock('../../../theme/tokens', async () => (await import('../energy-test-mocks')).tokensMock())
vi.mock('../../../feedback/haptics', async () => (await import('../energy-test-mocks')).hapticsMock())
vi.mock('../../../feedback/confirmDestructive', async () =>
  (await import('../energy-test-mocks')).confirmMock(),
)
vi.mock('../../../components/LoadingSkeleton', async () =>
  (await import('../energy-test-mocks')).skeletonMock(),
)
vi.mock('../../../ui/button', async () => (await import('../energy-test-mocks')).buttonMock())
vi.mock('../../../ui/card', async () => (await import('../energy-test-mocks')).cardMock())
vi.mock('../../../ui/section-label', async () =>
  (await import('../energy-test-mocks')).sectionLabelMock(),
)
vi.mock('../../../ui/inset-list', async () => (await import('../energy-test-mocks')).insetListMock())
vi.mock('../../../ui/module-tile', async () => (await import('../energy-test-mocks')).moduleTileMock())
vi.mock('../../../ui/screen-header', async () =>
  (await import('../energy-test-mocks')).screenHeaderMock(),
)
vi.mock('../../../ui/wash-header', async () => (await import('../energy-test-mocks')).washHeaderMock())

const CERT = 'ab'.repeat(32)
const TOKEN = 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6'
const list = { siteName: 'Thuis', canManage: true, sources: [], channels: [] }

/** A P1 meter and a kWh meter on the network; the button is pressed at once. */
function network(): HomeWizardLocal {
  return {
    discover: async () => ({
      devices: [
        { serial: '5c2fafabcdef', productType: 'HWE-P1', name: 'P1 meter', ip: '192.168.1.42', api: 'v2' },
        { serial: '5c2faf000001', productType: 'HWE-KWH1', name: 'kWh meter', ip: '192.168.1.43', api: 'v2' },
        { serial: '5c2faf000002', productType: 'HWE-SKT', name: 'Energy Socket', ip: '192.168.1.44', api: 'v2' },
      ],
      denied: false,
    }),
    request: async (request) =>
      request.path === '/api/user'
        ? { status: 200, body: JSON.stringify({ token: TOKEN }), certificate: CERT }
        : {
            status: 200,
            body: JSON.stringify({ energy_import_kwh: 100, energy_export_kwh: 4 }),
            certificate: CERT,
          },
  }
}

async function settle() {
  for (let round = 0; round < 10; round += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

beforeEach(() => {
  resetEnergyState()
  energyState.queries['energySources:list'] = list
  energyState.queries['energyHomeWizard:localDevices'] = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('lists the meters it found, each with a switch, and pairs the ones switched on', async () => {
  const view = mount(createElement(EnergyHomeWizardScreen, { native: network() }))
  await settle()
  const found = byTestId('energy-homewizard-found')
  // A socket measures no channel, so it is not offered.
  expect(found?.children).toHaveLength(2)
  expect(byTestId('energy-homewizard-meter-5c2fafabcdef')?.textContent).toContain(
    `${en.energy.homeWizard.product.p1} · 192.168.1.42`,
  )
  // Leave the kWh meter out.
  byTestId('energy-homewizard-switch-5c2faf000001')?.click()
  await settle()
  byTestId('energy-homewizard-pair')?.click()
  await settle()
  expect(callsTo('energyHomeWizard:pair')).toEqual([
    {
      groupSlug: 'home',
      devices: [
        {
          serial: '5c2fafabcdef',
          productType: 'HWE-P1',
          ip: '192.168.1.42',
          token: TOKEN,
          certificate: CERT,
          counters: { energy_import_kwh: 100, energy_export_kwh: 4 },
        },
      ],
    },
  ])
  expect(energyState.backs).toBe(1)
  view.unmount()
})

/** A meter that keeps asking for its button to be pressed. */
function waitingForButton(): HomeWizardLocal {
  const native = network()
  native.request = async () => ({
    status: 403,
    body: '{"error":"user:press-button"}',
    certificate: CERT,
  })
  return native
}

test('waits for the button with the time left', async () => {
  // Only Date is faked: the pairing loop's own waits stay real.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'))
  const native = waitingForButton()
  const view = mount(createElement(EnergyHomeWizardScreen, { native }))
  await settle()
  byTestId('energy-homewizard-pair')?.click()
  await settle()
  expect(byTestId('energy-homewizard-press')?.textContent).toContain(
    'Press the button on your P1 meter',
  )
  expect(byTestId('energy-homewizard-time')?.textContent).toContain('0:30 left')
  byTestId('energy-homewizard-search-again')?.click()
  await settle()
  expect(byTestId('energy-homewizard-press')).toBeNull()
  expect(callsTo('energyHomeWizard:pair')).toEqual([])
  view.unmount()
})

test('the time left starts at the full window when the clock ticks between reads', async () => {
  let clock = Date.parse('2026-12-05T12:00:00Z')
  vi.spyOn(Date, 'now').mockImplementation(() => {
    clock += 1
    return clock
  })
  const view = mount(createElement(EnergyHomeWizardScreen, { native: waitingForButton() }))
  await settle()
  byTestId('energy-homewizard-pair')?.click()
  await settle()
  expect(byTestId('energy-homewizard-time')?.textContent).toContain('0:30 left')
  byTestId('energy-homewizard-search-again')?.click()
  await settle()
  view.unmount()
})

test('a meter paired before says so and has no switch', async () => {
  energyState.queries['energyHomeWizard:localDevices'] = [
    { serial: '5c2fafabcdef', productType: 'HWE-P1', lastIp: '192.168.1.42', token: TOKEN, certificate: CERT },
  ]
  const view = mount(createElement(EnergyHomeWizardScreen, { native: network() }))
  await settle()
  expect(byTestId('energy-homewizard-meter-5c2fafabcdef')?.textContent).toContain(
    en.energy.homeWizard.paired,
  )
  expect(byTestId('energy-homewizard-switch-5c2fafabcdef')).toBeNull()
  view.unmount()
})

test('a Member cannot pair, and without the native module it says iPhone', () => {
  energyState.queries['energySources:list'] = { ...list, canManage: false }
  const member = mount(createElement(EnergyHomeWizardScreen, { native: network() }))
  expect(document.body.textContent).toContain(en.energy.sources.adminsPairHomeWizard)
  member.unmount()

  energyState.queries['energySources:list'] = list
  const android = mount(createElement(EnergyHomeWizardScreen, { native: null }))
  expect(document.body.textContent).toContain(en.energy.homeWizard.notAvailable)
  android.unmount()
})

test('disconnecting asks first', async () => {
  energyState.queries['energySources:list'] = {
    ...list,
    sources: [{ _id: 'hw', kind: 'homeWizard', label: 'HomeWizard', connected: true }],
  }
  const view = mount(createElement(EnergyHomeWizardScreen, { native: network() }))
  await settle()
  byTestId('energy-homewizard-disconnect')?.click()
  expect(energyState.confirms).toHaveLength(1)
  energyState.confirms[0]?.onConfirm()
  await settle()
  expect(callsTo('energySources:disconnect')).toEqual([
    { groupSlug: 'home', kind: 'homeWizard' },
  ])
  view.unmount()
})

test('when one meter does not pair, the others are saved and the screen says why', async () => {
  const native = network()
  const answer = native.request
  native.request = async (request) => {
    if (request.ip === '192.168.1.43') throw new Error('unreachable')
    return answer(request)
  }
  const view = mount(createElement(EnergyHomeWizardScreen, { native }))
  await settle()
  byTestId('energy-homewizard-pair')?.click()
  await settle()
  expect(callsTo('energyHomeWizard:pair')).toEqual([
    expect.objectContaining({ devices: [expect.objectContaining({ serial: '5c2fafabcdef' })] }),
  ])
  expect(energyState.backs).toBe(0)
  expect(document.body.textContent).toContain(en.energy.homeWizard.unreachable)
  expect(byTestId('energy-homewizard-meter-5c2fafabcdef')?.textContent).toContain(
    en.energy.homeWizard.paired,
  )
  view.unmount()
})
