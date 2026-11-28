import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import { useColors } from '../theme'

/**
 * A focusable TV button. On react-native-tvos 0.88 `Pressable` needs
 * `focusable` and its `focused` style state does not fire, so focus is kept in
 * state (APP-642).
 */
export function TvButton({
  label,
  onPress,
  scale,
}: {
  label: string
  onPress: () => void
  /** One percent of the screen width. */
  scale: number
}) {
  const colors = useColors()
  const [focused, setFocused] = useState(false)
  return (
    <Pressable
      focusable
      accessibilityRole="button"
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        alignSelf: 'flex-start',
        paddingVertical: scale * 1.1,
        paddingHorizontal: scale * 2.4,
        borderRadius: scale * 1.2,
        backgroundColor: focused ? colors.ink : colors.surface2,
        transform: [{ scale: focused ? 1.05 : 1 }],
      }}
    >
      <Text
        style={{
          fontSize: scale * 1.6,
          fontWeight: '600',
          color: focused ? colors.onInk : colors.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  )
}
