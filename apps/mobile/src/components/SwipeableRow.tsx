import { type ReactNode, useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native'
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable'

import { haptics } from '../feedback/haptics'
import { TYPE, useTokens } from '../theme/tokens'

/**
 * A trailing Delete that a screen reader reaches only while it is open.
 *
 * The swipeable draws its panel under the closed row too, so VoiceOver would
 * land on a Delete nobody can see and that does not name the row (APP-1793).
 * Spread `hidden` on the panel and call `opened` / `closed` from the
 * swipeable; the row's own element carries a Delete action for VoiceOver.
 */
export function useTrailingPanel() {
  const [open, setOpen] = useState(false)
  return {
    opened: () => setOpen(true),
    closed: () => setOpen(false),
    hidden: open
      ? {}
      : {
          accessibilityElementsHidden: true,
          importantForAccessibility: 'no-hide-descendants' as const,
        },
  }
}

/**
 * Swipe-left exposes, but never immediately performs, a permanent delete.
 *
 * The caller gives the row's spoken element a `delete` accessibility action,
 * since the panel is hidden from VoiceOver while the row is closed.
 */
export function SwipeableRow({
  children,
  deleteLabel,
  onDelete,
}: {
  children: ReactNode
  deleteLabel: string
  onDelete: () => void
}) {
  const tokens = useTokens('home')
  const panel = useTrailingPanel()

  return (
    <ReanimatedSwipeable
      rightThreshold={72}
      overshootRight={false}
      // The row has only the right-hand panel, so every open is the Delete.
      // (Gesture Handler reports LEFT here: the way the finger went.)
      onSwipeableWillOpen={() => {
        haptics.swipeThresholdPassed()
        panel.opened()
      }}
      onSwipeableClose={panel.closed}
      renderRightActions={(_progress, _translation, swipeable) => (
        <View
          style={[styles.actionWrap, { backgroundColor: tokens.danger }]}
          {...panel.hidden}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={deleteLabel}
            onPress={() => {
              swipeable.close()
              onDelete()
            }}
            style={styles.action}
          >
            <Text style={[styles.label, { color: tokens.onInk }]}>
              {deleteLabel}
            </Text>
          </Pressable>
        </View>
      )}
    >
      {children}
    </ReanimatedSwipeable>
  )
}

const styles = StyleSheet.create<{
  actionWrap: ViewStyle
  action: ViewStyle
  label: TextStyle
}>({
  actionWrap: { justifyContent: 'center' },
  action: {
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  label: { ...TYPE.bodyStrong },
})
