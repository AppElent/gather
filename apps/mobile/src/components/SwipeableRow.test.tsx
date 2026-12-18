// @vitest-environment jsdom
/**
 * The swipeable draws its Delete under the closed row too, so VoiceOver
 * reaches it only while the row is open (APP-1793).
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { SwipeableRow } from './SwipeableRow'

type Swipe = {
  onSwipeableWillOpen?: (direction: string) => void
  onSwipeableClose?: () => void
}

const state = vi.hoisted(() => ({ swipe: {} as Swipe, haptics: 0 }))

vi.mock('react-native', () => {
  const box =
    (tag: string) =>
    ({
      children,
      accessibilityElementsHidden,
      importantForAccessibility,
      accessibilityLabel,
    }: {
      children?: ReactNode
      accessibilityElementsHidden?: boolean
      importantForAccessibility?: string
      accessibilityLabel?: string
    }) =>
      createElement(
        tag,
        {
          'data-hidden': String(Boolean(accessibilityElementsHidden)),
          'data-important': importantForAccessibility ?? 'auto',
          'aria-label': accessibilityLabel,
        },
        children,
      )
  return {
    Pressable: box('button'),
    Text: box('span'),
    View: box('div'),
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: ({
    children,
    renderRightActions,
    ...swipe
  }: Swipe & {
    children?: ReactNode
    renderRightActions: (p: null, t: null, m: { close: () => void }) => ReactNode
  }) => {
    state.swipe = swipe
    return createElement(
      'section',
      null,
      children,
      renderRightActions(null, null, { close: () => {} }),
    )
  },
}))
vi.mock('../feedback/haptics', () => ({
  haptics: {
    swipeThresholdPassed: () => {
      state.haptics += 1
    },
  },
}))
vi.mock('../theme/tokens', () => ({ TYPE: {}, useTokens: () => ({}) }))

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe('SwipeableRow', () => {
  test('hides the Delete from screen readers until the row opens', () => {
    const view = mount(
      <SwipeableRow deleteLabel="Delete" onDelete={() => {}}>
        <span>Row</span>
      </SwipeableRow>,
    )
    unmount = view.unmount
    const panel = () =>
      view.container.querySelector('button[aria-label="Delete"]')
        ?.parentElement as HTMLElement

    expect(panel().dataset.hidden).toBe('true')
    expect(panel().dataset.important).toBe('no-hide-descendants')

    act(() => state.swipe.onSwipeableWillOpen?.('left'))
    expect(panel().dataset.hidden).toBe('false')
    expect(panel().dataset.important).toBe('auto')

    act(() => state.swipe.onSwipeableClose?.())
    expect(panel().dataset.hidden).toBe('true')
  })

  // Gesture Handler reports LEFT when the right-hand panel opens (APP-1873).
  test('plays the swipe haptic when the Delete opens', () => {
    const view = mount(
      <SwipeableRow deleteLabel="Delete" onDelete={() => {}}>
        <span>Row</span>
      </SwipeableRow>,
    )
    unmount = view.unmount
    state.haptics = 0

    act(() => state.swipe.onSwipeableWillOpen?.('left'))
    expect(state.haptics).toBe(1)
  })
})
