/**
 * The app's only `MenuView`: `@expo/ui`'s, pausing shake-to-report while its
 * menu may be open (APP-456).
 *
 * On iOS the menu is SwiftUI's, presented over the app the way an alert is, so
 * a shake under it would strand the report form's backdrop. It reports neither
 * opening nor closing there (`onOpenMenu` is Android's), so the touch that can
 * open it holds shake-to-report until the menu runs an action or the app sees
 * its next touch, which an open menu never lets through. A touch that opened
 * nothing only pauses shake until the next one.
 *
 * The holding view is `display: contents`: it lays out nothing, and touches on
 * the menu still reach it through the React tree. Android, where shake is off,
 * holds the same way; it costs nothing there. `biome.json` bans importing
 * `@expo/ui/community/menu` anywhere else.
 */
import {
  MenuView as ExpoMenuView,
  type MenuComponentProps,
  type MenuComponentRef,
} from '@expo/ui/community/menu'
import { type Ref, useEffect, useRef } from 'react'
import { View, type ViewStyle } from 'react-native'

import { holdUntilNextTouch } from '../observability/shake-to-report'

export type { MenuAction, NativeActionEvent } from '@expo/ui/community/menu'

const CONTENTS: ViewStyle = { display: 'contents' }

export function MenuView({
  onPressAction,
  ...props
}: MenuComponentProps & { ref?: Ref<MenuComponentRef> }) {
  const held = useRef<() => void>(undefined)
  useEffect(() => () => held.current?.(), [])

  return (
    <View
      style={CONTENTS}
      onTouchStart={(event) => {
        held.current?.()
        held.current = holdUntilNextTouch(event.nativeEvent.timestamp)
      }}
    >
      <ExpoMenuView
        {...props}
        onPressAction={(event) => {
          held.current?.()
          held.current = undefined
          onPressAction?.(event)
        }}
      />
    </View>
  )
}

