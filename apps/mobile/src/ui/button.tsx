/**
 * The app's button: the weights of action a screen needs, from the front door
 * to Account and the Group forms. Reach for this before writing another.
 *
 * Every variant is a pill. A label that wraps is centred and keeps the corners
 * of a one-line button (`cornerRadius`): a full pill grows rounder with each
 * line, until its curve cuts through the first letters.
 *
 * `primary` is filled with `tokens.accent` and labelled in `tokens.onAccent`.
 * On a Module's screen it takes that Module's `group`, so its primary button
 * is the group's fill — one of the three places group colour may appear.
 * Without a group it is ink with an `onInk` label: the front door
 * belongs to no Module, and ADR-0017's accent rule says the accent is ink
 * where you are looking at everything. A tinted Sign in would be claiming the
 * person is somewhere they have not arrived yet.
 *
 * `busy` keeps the label in place and swaps in a spinner beside it rather than
 * replacing the text — the button must not change width mid-tap.
 *
 * `danger` is the fourth, and it exists for deleting what cannot come back:
 * your account, or a Group. It is filled with `tokens.danger` and labelled in
 * `tokens.onInk`, rather than outlined, because it is the last thing on its
 * screen and it must not read as the quiet way out.
 */
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native'

import { type ModuleGroup, TYPE, useTokens } from '../theme/tokens'

const PADDING_VERTICAL = 15
const GHOST_PADDING_VERTICAL = 11

/**
 * Half the height of a one-line button, border included, so one line is a pill
 * and more lines are a rounded rectangle with the same corners.
 */
function cornerRadius(fontScale: number, paddingVertical: number): number {
  const line = TYPE.bodyStrong.lineHeight * fontScale
  return Math.ceil(line / 2 + paddingVertical + 1)
}

interface ButtonProps {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  busy?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  /** The Module whose primary button this is; ink where there is none. */
  group?: ModuleGroup
  /** So a verification run can reach the button without matching its words. */
  testID?: string
  /** A mark drawn before the label, such as a sign-in provider's logo. */
  icon?: ReactNode
  /** Overrides the variant's label colour, for a surface `style` repaints. */
  labelColor?: string
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
  style,
  group,
  testID,
  icon,
  labelColor,
}: ButtonProps) {
  const tokens = useTokens(group)
  const { fontScale } = useWindowDimensions()
  const paddingVertical =
    variant === 'ghost' ? GHOST_PADDING_VERTICAL : PADDING_VERTICAL
  const inert = disabled || busy

  const surface =
    variant === 'primary'
      ? { backgroundColor: tokens.accent }
      : variant === 'danger'
        ? { backgroundColor: tokens.danger }
        : variant === 'secondary'
          ? {
              backgroundColor: 'transparent',
              borderWidth: 1,
              borderColor: tokens.hair,
            }
          : { backgroundColor: 'transparent' }

  const color =
    labelColor ??
    (variant === 'primary'
      ? tokens.onAccent
      : variant === 'danger'
        ? tokens.onInk
        : tokens.ink)

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inert}
      accessibilityRole="button"
      accessibilityState={{ disabled: inert, busy }}
      style={({ pressed }) => [
        styles.base,
        {
          paddingVertical,
          borderRadius: cornerRadius(fontScale, paddingVertical),
        },
        surface,
        pressed && !inert && styles.pressed,
        inert && styles.inert,
        style,
      ]}
    >
      <View style={styles.row}>
        {icon}
        <Text style={[styles.label, { color }]}>{label}</Text>
        {busy ? <ActivityIndicator size="small" color={color} /> : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  label: { ...TYPE.bodyStrong, flexShrink: 1, textAlign: 'center' },
  pressed: { opacity: 0.82 },
  inert: { opacity: 0.5 },
})
