/**
 * The scroll view of a page with text fields under a native header: it rests
 * below the header and follows the keyboard on iOS (APP-1881).
 *
 * React Native 0.88 handles every keyboard change in each mounted scroll view
 * that asks for keyboard insets, and clamps the new offset to
 * `contentInset.top`, which leaves out the header inset that
 * `contentInsetAdjustmentBehavior="automatic"` adds. A short page then jumps up
 * by the header's height, and a page still mounted below the focused one stays
 * there after Back (APP-1872). `scrollToOverflowEnabled` skips that clamp; the
 * focused field still scrolls above the keyboard when it would be covered. It
 * drops the bottom limit too, so a page scrolled to its end could keep an
 * offset past it as the keyboard hides; UIKit pulls it back as the inset
 * shrinks (checked on an iPhone SE in APP-1872). Scrolling it programmatically
 * is not clamped either, so a caller that does must keep its offsets in range.
 *
 * Only pages with fields use this: a page without them has no reason to follow
 * the keyboard. A page that needs another scroll view (Gesture Handler's, for
 * dragging inside it) spreads `fieldsScrollProps` on that one instead.
 */
import type { ComponentProps } from 'react'
import { ScrollView, type ScrollViewProps } from 'react-native'

export const fieldsScrollProps = {
  contentInsetAdjustmentBehavior: 'automatic',
  keyboardShouldPersistTaps: 'handled',
  keyboardDismissMode: 'interactive',
  automaticallyAdjustKeyboardInsets: true,
  scrollToOverflowEnabled: true,
} as const satisfies ScrollViewProps

export function FieldsScrollView(props: ComponentProps<typeof ScrollView>) {
  return <ScrollView {...fieldsScrollProps} {...props} />
}
