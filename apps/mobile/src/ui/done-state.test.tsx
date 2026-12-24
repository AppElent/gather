// @vitest-environment jsdom
/**
 * The done moment (APP-1260): one success and one announcement when the last
 * dinner is filled while watching; quiet when the week opens already planned,
 * including after it loads, and when another week is shown.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'

const { setCompleted, announce } = vi.hoisted(() => ({
  setCompleted: vi.fn(),
  announce: vi.fn(),
}))

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: announce },
  Animated: {},
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: () => null,
}))
vi.mock('../feedback/haptics', () => ({ haptics: { setCompleted } }))
vi.mock('../theme/icons', () => ({ UI_ICONS: {} }))
vi.mock('../theme/tokens', () => ({ useTokens: () => ({}) }))

const { useDoneMoment } = await import('./done-state')

function probe() {
  const result = { pop: false }
  function Probe({ done, scope }: { done: boolean | undefined; scope: string }) {
    result.pop = useDoneMoment(done, scope, 'Week planned')
    return null
  }
  return { result, Probe }
}

beforeEach(() => {
  setCompleted.mockClear()
  announce.mockClear()
})
afterEach(() => {
  document.body.innerHTML = ''
})

test('a week that loads already planned stays quiet', () => {
  const { result, Probe } = probe()
  const view = mount(<Probe done={undefined} scope="w/2026-12-21" />)
  view.rerender(<Probe done={true} scope="w/2026-12-21" />)
  expect(setCompleted).not.toHaveBeenCalled()
  expect(announce).not.toHaveBeenCalled()
  expect(result.pop).toBe(false)
})

test('filling the last dinner while watching plays once and pops', () => {
  const { result, Probe } = probe()
  const view = mount(<Probe done={undefined} scope="w/2026-12-21" />)
  view.rerender(<Probe done={false} scope="w/2026-12-21" />)
  view.rerender(<Probe done={true} scope="w/2026-12-21" />)
  view.rerender(<Probe done={true} scope="w/2026-12-21" />)
  expect(setCompleted).toHaveBeenCalledTimes(1)
  expect(announce).toHaveBeenCalledWith('Week planned')
  expect(result.pop).toBe(true)
})

test('another week, loaded and planned, is not a moment', () => {
  const { result, Probe } = probe()
  const view = mount(<Probe done={false} scope="w/2026-12-21" />)
  view.rerender(<Probe done={undefined} scope="w/2026-12-28" />)
  view.rerender(<Probe done={true} scope="w/2026-12-28" />)
  expect(setCompleted).not.toHaveBeenCalled()
  expect(result.pop).toBe(false)
})

test('back to a week another member finished while away is not a moment', () => {
  const { result, Probe } = probe()
  const view = mount(<Probe done={false} scope="w/2026-12-21" />)
  view.rerender(<Probe done={undefined} scope="w/2026-12-28" />)
  view.rerender(<Probe done={undefined} scope="w/2026-12-21" />)
  view.rerender(<Probe done={true} scope="w/2026-12-21" />)
  expect(setCompleted).not.toHaveBeenCalled()
  expect(result.pop).toBe(false)
})
