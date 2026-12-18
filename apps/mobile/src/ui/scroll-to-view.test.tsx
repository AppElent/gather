// @vitest-environment jsdom
/** An invite link's join card stays in view while cards above it load (APP-84). */
import { expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { type ScrollViewRef, useScrollToView, type ViewRef } from './scroll-to-view'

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
