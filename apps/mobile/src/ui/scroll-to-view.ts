import { type ComponentRef, useMemo, useRef } from 'react'
import type { ScrollView, View } from 'react-native'

export type ViewRef = ComponentRef<typeof View>
export type ScrollViewRef = ComponentRef<typeof ScrollView>

/**
 * Brings a view inside a `ScrollView` to the top, and keeps it there while the
 * cards around it are still loading and change height. The first touch ends
 * that: from then on the scroll position is the reader's.
 *
 * Spread `scrollProps` on the `ScrollView` and call `show` with the view.
 * `above` is the room left over it, so it does not touch the header.
 */
export function useScrollToView(above = 16) {
  const scroll = useRef<ScrollViewRef>(null)
  return useMemo(() => {
    let shown: ViewRef | null = null

    function follow() {
      const view = shown
      const content = scroll.current?.getInnerViewRef()
      if (!view || !content) return
      view.measureLayout(content, (_x, y) => {
        // A touch can land before the measurement does.
        if (shown !== view) return
        scroll.current?.scrollTo({ y: Math.max(0, y - above), animated: true })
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
  }, [above])
}
