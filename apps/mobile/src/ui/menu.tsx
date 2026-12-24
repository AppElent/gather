/**
 * The app's only `MenuView`: `@expo/ui`'s, pausing shake-to-report while its
 * menu may be open (APP-456).
 *
 * On iOS the menu is SwiftUI's, presented over the app the way an alert is, so
 * a shake under it would strand the report form's backdrop. It reports neither
 * opening nor closing there (`onOpenMenu` is Android's), so shake is held from
 * the touch that can open it until the menu runs an action or the app sees its
 * next touch, which an open menu never lets through. A menu dismissed by a tap
 * beside it leaves shake paused until that next touch.
 *
 * A tap menu holds from the touch's start. A hold menu (`shouldOpenOnLongPress`)
 * holds only once the touch has lasted `LONG_PRESS_HOLD_MS`, short of the
 * system's long press: a tap on its row, which opens a screen and no menu,
 * holds nothing, and neither does a touch that moves past `DRAG_SLOP` first,
 * which is a scroll.
 *
 * The holding view is `display: contents`: it lays out nothing, and touches on
 * the menu still reach it through the React tree. Android, where shake is off,
 * holds the same way.
 */
// biome-ignore lint/style/noRestrictedImports: this is the wrapper.
import type { MenuComponentProps, MenuComponentRef } from '@expo/ui/community/menu'
// biome-ignore lint/style/noRestrictedImports: this is the wrapper.
import { MenuView as ExpoMenuView } from '@expo/ui/community/menu'
import { type Ref, useEffect, useRef } from 'react'
import { View, type ViewStyle } from 'react-native'

import { holdUntilNextTouch } from '../observability/shake-to-report'

// biome-ignore lint/style/noRestrictedImports: the wrapper re-exports the types.
export type { MenuAction, NativeActionEvent } from '@expo/ui/community/menu'

/** How long a touch on a hold menu lasts before shake pauses for it. */
export const LONG_PRESS_HOLD_MS = 300

/** How far a touch on a hold menu moves before it is a drag and opens nothing. */
export const DRAG_SLOP = 10

interface TouchPoint {
  nativeEvent: { pageX: number; pageY: number }
}

const CONTENTS: ViewStyle = { display: 'contents' }

export function MenuView({
  onPressAction,
  ...props
}: MenuComponentProps & { ref?: Ref<MenuComponentRef> }) {
  const held = useRef<() => void>(undefined)
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const start = useRef({ x: 0, y: 0 })

  const wait = () => {
    clearTimeout(pending.current)
    pending.current = undefined
  }
  const release = () => {
    held.current?.()
    held.current = undefined
  }
  const hold = () => {
    pending.current = undefined
    release()
    held.current = holdUntilNextTouch()
  }
  useEffect(
    () => () => {
      clearTimeout(pending.current)
      held.current?.()
    },
    [],
  )

  return (
    <View
      style={CONTENTS}
      onTouchStart={({ nativeEvent }: TouchPoint) => {
        wait()
        if (props.shouldOpenOnLongPress) {
          start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY }
          pending.current = setTimeout(hold, LONG_PRESS_HOLD_MS)
        } else hold()
      }}
      onTouchMove={({ nativeEvent }: TouchPoint) => {
        if (pending.current === undefined) return
        const dx = nativeEvent.pageX - start.current.x
        const dy = nativeEvent.pageY - start.current.y
        if (Math.hypot(dx, dy) > DRAG_SLOP) wait()
      }}
      // A touch that ends before the long press opened no menu. A cancelled
      // one may be the menu taking the touch, so it still holds.
      onTouchEnd={wait}
    >
      <ExpoMenuView
        {...props}
        onPressAction={(event) => {
          release()
          onPressAction?.(event)
        }}
      />
    </View>
  )
}
