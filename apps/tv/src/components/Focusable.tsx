import { type ReactNode, useState } from 'react'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import { useColors, useFocusShadow } from '../theme'

/**
 * Something the remote can focus, drawn as the design's focus state: it
 * scales to 1.08, takes the inverted fill (ink ground, ground text) and a
 * soft shadow. On react-native-tvos 0.88 `Pressable` needs `focusable` and
 * its `focused` style state does not fire, so focus is kept in state
 * (APP-642). `children` gets whether it is focused, to colour its text.
 */
export function Focusable({
  onPress,
  unit,
  label,
  style,
  restBackground,
  children,
}: {
  onPress: () => void
  /** One design pixel (1/1920 of the screen width). */
  unit: number
  label?: string
  style?: StyleProp<ViewStyle>
  restBackground: string
  children: (focused: boolean) => ReactNode
}) {
  const colors = useColors()
  const shadow = useFocusShadow(unit)
  const [focused, setFocused] = useState(false)
  return (
    <Pressable
      focusable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        style,
        {
          backgroundColor: focused ? colors.ink : restBackground,
          transform: [{ scale: focused ? 1.08 : 1 }],
        },
        focused ? shadow : null,
      ]}
    >
      {children(focused)}
    </Pressable>
  )
}
