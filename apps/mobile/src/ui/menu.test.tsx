// @vitest-environment jsdom
/**
 * The menu's shake hold (APP-456): a tap menu holds from the touch, a hold
 * menu only once the touch outlasts `LONG_PRESS_HOLD_MS`, and either ends on
 * an action, the app's next touch, or unmount.
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  DISMISS_SETTLE_MS,
  releaseTouchHolds,
  resetShakeToReportForTests,
  startShakeToReport,
} from '../observability/shake-to-report'
import { mount } from '../testing/dom'
import { DRAG_SLOP, LONG_PRESS_HOLD_MS, MenuView } from './menu'

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  View: ({
    children,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
  }: {
    children?: ReactNode
    onTouchStart?: () => void
    onTouchMove?: () => void
    onTouchEnd?: () => void
  }) =>
    createElement(
      'div',
      { 'data-testid': 'hold', onTouchStart, onTouchMove, onTouchEnd },
      children,
    ),
}))
vi.mock('@expo/ui/community/menu', () => ({
  MenuView: ({
    onPressAction,
  }: {
    onPressAction?: (event: { nativeEvent: { event: string } }) => void
  }) =>
    createElement('button', {
      type: 'button',
      onClick: () => onPressAction?.({ nativeEvent: { event: 'delete' } }),
    }),
}))

const sentry = {
  enableFeedbackOnShake: vi.fn(),
  disableFeedbackOnShake: vi.fn(),
}

/** Whether shake is listening, after any release has settled. */
function listening() {
  act(() => {
    vi.advanceTimersByTime(DISMISS_SETTLE_MS)
  })
  const on = sentry.enableFeedbackOnShake.mock.invocationCallOrder.at(-1) ?? 0
  const off = sentry.disableFeedbackOnShake.mock.invocationCallOrder.at(-1) ?? 0
  return on > off
}

function touch(
  view: ReturnType<typeof mount>,
  type: 'touchstart' | 'touchmove' | 'touchend',
  at = { pageX: 0, pageY: 0 },
) {
  const target = view.container.querySelector('[data-testid="hold"]')
  act(() => {
    target?.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), at))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetShakeToReportForTests()
  sentry.enableFeedbackOnShake.mockClear()
  sentry.disableFeedbackOnShake.mockClear()
  startShakeToReport(sentry)
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

it('a tap menu holds from the touch until the next touch in the app', () => {
  const view = mount(<MenuView actions={[]} />)
  touch(view, 'touchstart')
  touch(view, 'touchend')
  expect(listening()).toBe(false)
  releaseTouchHolds()
  expect(listening()).toBe(true)
})

it('an action ends the hold at once', () => {
  const onPressAction = vi.fn()
  const view = mount(<MenuView actions={[]} onPressAction={onPressAction} />)
  touch(view, 'touchstart')
  act(() => {
    view.container.querySelector('button')?.click()
  })
  expect(onPressAction).toHaveBeenCalledWith({ nativeEvent: { event: 'delete' } })
  expect(listening()).toBe(true)
})

it('a tap on a hold menu row holds nothing', () => {
  const view = mount(<MenuView actions={[]} shouldOpenOnLongPress />)
  touch(view, 'touchstart')
  touch(view, 'touchend')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_HOLD_MS)
  })
  expect(sentry.disableFeedbackOnShake).not.toHaveBeenCalled()
})

it('a long press on a hold menu holds once it outlasts the threshold', () => {
  const view = mount(<MenuView actions={[]} shouldOpenOnLongPress />)
  touch(view, 'touchstart')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_HOLD_MS)
  })
  // Lifting the finger leaves the menu open, so the hold stays.
  touch(view, 'touchend')
  expect(listening()).toBe(false)
  releaseTouchHolds()
  expect(listening()).toBe(true)
})

it('a drag on a hold menu row holds nothing, however long it lasts', () => {
  const view = mount(<MenuView actions={[]} shouldOpenOnLongPress />)
  touch(view, 'touchstart')
  touch(view, 'touchmove', { pageX: 0, pageY: DRAG_SLOP + 1 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_HOLD_MS)
  })
  touch(view, 'touchend')
  expect(sentry.disableFeedbackOnShake).not.toHaveBeenCalled()
})

it('a finger that stays within the slop still opens the hold menu', () => {
  const view = mount(<MenuView actions={[]} shouldOpenOnLongPress />)
  touch(view, 'touchstart')
  touch(view, 'touchmove', { pageX: DRAG_SLOP - 1, pageY: 0 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_HOLD_MS)
  })
  expect(listening()).toBe(false)
})

it("the root's capture release cannot end the hold its own opening touch makes", () => {
  const view = mount(
    <div onTouchStartCapture={releaseTouchHolds}>
      <MenuView actions={[]} />
    </div>,
  )
  touch(view, 'touchstart')
  expect(listening()).toBe(false)
  touch(view, 'touchstart')
  expect(listening()).toBe(false)
})

it('unmounting ends the hold', () => {
  const view = mount(<MenuView actions={[]} />)
  touch(view, 'touchstart')
  view.unmount()
  expect(listening()).toBe(true)
})
