// @vitest-environment jsdom
/** An invite link's join card stays in view while cards above it load (APP-84). */
import { expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import {
  revealOffset,
  type ScrollViewRef,
  useScrollToView,
  type ViewRef,
} from './scroll-to-view'

test('follows the view as the content grows, until the first touch', () => {
  let hook!: ReturnType<typeof useScrollToView>
  function Probe() {
    hook = useScrollToView()
    return null
  }
  const probe = mount(<Probe />)
  const scrollTo = vi.fn()
  hook.scrollProps.ref.current = {
    getInnerViewRef: () => ({}),
    scrollTo,
  } as unknown as ScrollViewRef
  let y = 500
  const card = {
    measureLayout: (_content: unknown, done: (x: number, y: number) => void) =>
      done(0, y),
  } as unknown as ViewRef

  hook.scrollProps.onContentSizeChange()
  expect(scrollTo).not.toHaveBeenCalled()

  hook.show(card)
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 484, animated: true })

  y = 700
  hook.scrollProps.onContentSizeChange()
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 684, animated: true })

  // A touch between the measurement and its answer wins too.
  let answer = () => {}
  hook.show({
    measureLayout: (_content: unknown, done: (x: number, y: number) => void) => {
      answer = () => done(0, 900)
    },
  } as unknown as ViewRef)
  hook.scrollProps.onTouchStart()
  answer()
  hook.scrollProps.onContentSizeChange()
  expect(scrollTo).toHaveBeenCalledTimes(2)
  probe.unmount()
})

// Opening the planner on a day brings it into view below the header (APP-1871).
// An iPhone 17 Pro Max: the content rests 168 pt down, the tab bar covers 83.
const screen = { viewport: 956, header: 168, footer: 83 }

test('a day already in view at rest does not scroll', () => {
  expect(revealOffset({ ...screen, top: 268, bottom: 356 })).toBeNull()
  expect(revealOffset({ ...screen, top: 617, bottom: 705 })).toBeNull()
})

test('a day below the fold scrolls just far enough to clear the tab bar', () => {
  // Friday: 67 pt past rest, so the week and its buttons stay in view.
  expect(revealOffset({ ...screen, top: 684, bottom: 772 })).toBe(-101)
  // Sunday: its bottom lands on the tab bar's top edge, 873 pt down.
  expect(revealOffset({ ...screen, top: 951, bottom: 1098 })).toBe(225)
})

test('a day taller than the room keeps its top below the header', () => {
  expect(revealOffset({ ...screen, top: 951, bottom: 2400 })).toBe(783)
})

test('with no inset (Android) the content rests at offset 0', () => {
  expect(
    revealOffset({ viewport: 800, header: 0, footer: 100, top: 650, bottom: 750 }),
  ).toBe(50)
})
