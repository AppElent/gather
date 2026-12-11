/**
 * A row of mutually exclusive choices, which is what both of #164's settings
 * are: three appearances, two languages, one of each selected.
 *
 * Not `@react-native-segmented-control/segmented-control` and not `expo-ui`'s
 * picker. ADR-0017 keeps the phone on plain React Native primitives styled from
 * `theme/tokens`, and a platform segmented control would be the one control in
 * the app that cannot take the palette — including in the case that matters
 * most here, a person reading the appearance switch in the appearance they are
 * about to leave.
 *
 * The track is `surface2`; the selected option is a `surface` pill on it and
 * the others are transparent, all labelled in ink. No group colour and no
 * accent: a selected state is not a tile (ADR-0017).
 *
 * Selection is announced rather than only drawn: `accessibilityState.selected`
 * is what makes this a set of choices to a screen reader instead of five
 * buttons that happen to have different backgrounds.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { haptics } from '../feedback/haptics'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../theme/tokens'

export interface SegmentedOption<Value extends string> {
  value: Value
  label: string
  /** Spoken instead of the label, where the label alone is not a sentence. */
  accessibilityLabel?: string
  /** Shown but not choosable, at reduced opacity (Verbruik's € without prices). */
  disabled?: boolean
}

export function Segmented<Value extends string>({
  options,
  value,
  onChange,
  compact = false,
  shrinkToFit = false,
}: {
  options: readonly SegmentedOption<Value>[]
  value: Value
  onChange: (next: Value) => void
  /**
   * The 36 pt switch under a Module's native bar (Calendar's views, APP-627):
   * a smaller label, and the options not chosen in the muted ink.
   */
  compact?: boolean
  /**
   * Each label is one word and shrinks to fit at a large text size instead of
   * breaking inside it ("Maan-d"), for a row of four (Verbruik, APP-1313).
   */
  shrinkToFit?: boolean
}) {
  const tokens = useTokens()

  return (
    <View
      style={[
        styles.track,
        compact && styles.compactTrack,
        { backgroundColor: tokens.surface2 },
      ]}
    >
      {options.map((option) => {
        const isOn = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: isOn, disabled: option.disabled }}
            disabled={option.disabled}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            // A compact segment is 32 pt: reach the 44 pt minimum vertically.
            hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
            onPress={() => {
              if (!isOn) haptics.selectionChanged()
              onChange(option.value)
            }}
            style={({ pressed }) => [
              styles.option,
              compact && styles.compactOption,
              { backgroundColor: isOn ? tokens.surface : 'transparent' },
              pressed && styles.pressed,
              option.disabled && styles.disabled,
            ]}
          >
            <Text
              {...(shrinkToFit ? ONE_WORD : null)}
              style={[
                styles.label,
                compact && styles.compactLabel,
                { color: compact && !isOn ? tokens.muted : tokens.ink },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const ONE_WORD = {
  numberOfLines: 1,
  adjustsFontSizeToFit: true,
  minimumFontScale: 0.6,
} as const

/** (44 − 32) / 2: a compact segment is 32 pt tall; this meets `SIZE.hitMin`. */
const COMPACT_HIT_SLOP = { top: 6, bottom: 6 }

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    gap: SPACE[1],
    padding: SPACE[1],
    borderRadius: RADIUS.pill,
  },
  // A label wraps rather than truncating ("Prefer not to say" at a large text
  // size), and the option grows to hold it.
  option: {
    flex: 1,
    minHeight: SIZE.hitMin,
    paddingVertical: SPACE[1],
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
  },
  label: { ...TYPE.bodyStrong, textAlign: 'center' },
  compactTrack: { gap: 0, padding: 2 },
  // 32 pt inside the 2 pt track: 36 pt in all, as the approved design draws.
  compactOption: { minHeight: 32, paddingVertical: 0 },
  compactLabel: { ...TYPE.subhead, fontWeight: '600' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.35 },
})
