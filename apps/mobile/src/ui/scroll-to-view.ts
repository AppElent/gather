import { type ComponentRef, useMemo, useRef } from 'react'
import type { ScrollView, View } from 'react-native'

export type ViewRef = ComponentRef<typeof View>
export type ScrollViewRef = ComponentRef<typeof ScrollView>

/** Breathing room above the view, so it does not touch the header. */
const ABOVE = 16

/**
 * Brings a view inside a `ScrollView` to the top, and keeps it there while the
 * cards around it are still loading and change height. The first touch ends
 * that: from then on the scroll position is the reader's.
 *
 * Spread `scrollProps` on the `ScrollView` and call `show` with the view.
 */
export function useScrollToView() {
  const scroll = useRef<ScrollViewRef>(null)
  return useMemo(() => {
    let shown: ViewRef | null = null

    function follow() {
      const content = scroll.current?.getInnerViewRef()
      if (!shown || !content) return
      shown.measureLayout(content, (_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - ABOVE), animated: true })
      })
    }

    return {
      scrollProps: {
        ref: scroll,
        onContentSizeChange: follow,
        onTouchStart: () => {
          shown = null
        },
      },
      show: (view: ViewRef) => {
        shown = view
        follow()
      },
    }
  }, [])
}
