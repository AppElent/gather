/**
 * A chart card's header (APP-1314): its title with what stands at the right
 * of it. A selected bar's label covers it, so it fades out and the chart
 * stays where it is; at the accessibility text sizes, where the label may
 * wrap, the header grows with the label.
 */
import type { ReactNode } from 'react'
import { StyleSheet, useWindowDimensions } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated'

import { SPACE } from '../../../theme/tokens'
import { isAccessibilityTextSize } from '../../../ui/text-scale'
import type { EnergyChartSelection } from './energy-chart-selection'

const FADE = { duration: 120, reduceMotion: ReduceMotion.System }
/** The label's two lines (21 + 18), which grow with the text size. */
const LABEL_LINES = 39
const LABEL_PADDING = 12
/** Room around the header the label may use: the card's gap and padding. */
const AROUND = 16

export function EnergyChartHead({
  selection,
  children,
}: {
  selection: Pick<EnergyChartSelection, 'selected' | 'labelHeight'>
  children: ReactNode
}) {
  const { fontScale } = useWindowDimensions()
  const hidden = selection.selected !== null
  const fade = useAnimatedStyle(
    () => ({ opacity: withTiming(hidden ? 0 : 1, FADE) }),
    [hidden],
  )
  const room = isAccessibilityTextSize(fontScale)
    ? hidden
      ? selection.labelHeight - AROUND
      : 0
    : Math.ceil(LABEL_LINES * fontScale) + LABEL_PADDING - AROUND
  return (
    <Animated.View
      // What is faded out cannot be tapped.
      pointerEvents={hidden ? 'none' : 'auto'}
      style={[styles.head, { minHeight: Math.max(36, room) }, fade]}
    >
      {children}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE[2] },
})
