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

/**
 * Where a `ScrollView` scrolls to bring a part of its content into view when
 * the screen opens, or `null` when it is in view already (APP-1871).
 *
 * `top` and `bottom` are the part's edges in the content. `header` is the
 * room over the content at rest: on iOS a see-through header with
 * `contentInsetAdjustmentBehavior="automatic"` rests the content at offset
 * `-header`, so offset 0 already hides its top under the header. `viewport`
 * is the scroll view's height and `footer` the room the tab bar covers.
 *
 * It scrolls as little as it can: just far enough for the part's bottom to
 * clear the tab bar, and never so far that its top goes under the header.
 * The answer can be below 0, so the `ScrollView` needs
 * `scrollToOverflowEnabled`.
 */
export function revealOffset(part: {
  top: number
  bottom: number
  viewport: number
  header: number
  footer: number
}): number | null {
  const { top, bottom, viewport, header, footer } = part
  const visibleBottom = viewport - footer
  if (bottom + header <= visibleBottom) return null
  return Math.min(bottom - visibleBottom, top - header)
}
