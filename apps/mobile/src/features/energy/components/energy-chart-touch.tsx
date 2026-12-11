/**
 * Touch a bar chart for one bar's value (APP-1314,
 * `designs/energy/chart-callout_final.md`), built with Verbruik (APP-1313) so
 * every Energy bar chart can take it.
 *
 * A tap selects the bar under the finger; a horizontal drag follows the
 * finger; each new bar gives one selection tick. A vertical swipe goes to the
 * ScrollView (`failOffsetY`). The label stays after release and closes on a
 * second tap on the same bar; the screen clears it on a tap beside the chart
 * (`EnergyChartDismiss`) and when the period or unit changes. The whole column
 * is the hit area.
 *
 * For VoiceOver the chart is one adjustable element: its summary is the
 * label, swiping up or down steps through the bars, and the selected bar's
 * spoken value is its value. The bars, the line and the label are hidden from
 * it.
 */
import { type ReactNode, useRef, useState } from 'react'
import {
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'

import { haptics } from '../../../feedback/haptics'
import { SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'

/** How far the label may reach past the plot, into the card's padding. */
const EDGE = SPACE[1]

export function EnergyChartTouch({
  count,
  selected,
  onSelect,
  firstFocus,
  label,
  hint,
  spoken,
  callout,
  lineEnd,
  onCalloutHeight,
  children,
  testID,
}: {
  count: number
  selected: number | null
  onSelect: (index: number | null) => void
  /** Where VoiceOver's first step lands: the running bar or the last with data. */
  firstFocus: number
  /** The chart's answer in words. */
  label: string
  hint: string
  /** The selected bar's value as one sentence. */
  spoken: string | null
  /** The selected bar's label: the value, then the period. */
  callout: { value: string; period: string } | null
  /** Where the line from the label ends, from the plot's top, for a bar. */
  lineEnd: (index: number) => number
  /** The label's measured height, so the card's header can make room for it. */
  onCalloutHeight?: (height: number) => void
  children: ReactNode
  testID?: string
}) {
  const tokens = useTokens()
  const [width, setWidth] = useState(0)
  const [calloutWidth, setCalloutWidth] = useState(0)
  // The gesture's callbacks read the latest selection, not the render's.
  const current = useRef(selected)
  current.current = selected

  const indexAt = (x: number) =>
    width > 0
      ? Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)))
      : null
  const choose = (index: number | null) => {
    if (index === null || index === current.current) return
    current.current = index
    haptics.selectionChanged()
    onSelect(index)
  }
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-8, 8])
    .failOffsetY([-8, 8])
    .onStart((event) => choose(indexAt(event.x)))
    .onUpdate((event) => choose(indexAt(event.x)))
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((event, success) => {
      if (!success) return
      const index = indexAt(event.x)
      if (index !== null && index === current.current) {
        current.current = null
        onSelect(null)
      } else choose(index)
    })
  const gesture = Gesture.Exclusive(pan, tap)

  const step = (event: AccessibilityActionEvent) => {
    const by = event.nativeEvent.actionName === 'increment' ? 1 : -1
    const next =
      current.current === null
        ? firstFocus
        : Math.min(count - 1, Math.max(0, current.current + by))
    choose(next)
  }

  const centre =
    selected !== null && width > 0 ? ((selected + 0.5) / count) * width : null
  const left =
    centre === null
      ? 0
      : Math.min(
          Math.max(centre - calloutWidth / 2, -EDGE),
          width - calloutWidth + EDGE,
        )

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityValue={spoken ? { text: spoken } : undefined}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={step}
    >
      <GestureDetector gesture={gesture}>
        <View
          collapsable={false}
          // Keeps a tap on the chart from reaching EnergyChartDismiss.
          onStartShouldSetResponder={() => true}
          onLayout={(event: LayoutChangeEvent) =>
            setWidth(event.nativeEvent.layout.width)
          }
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {children}
        </View>
      </GestureDetector>
      {selected !== null && callout ? (
        <>
          {centre !== null ? (
            <View
              pointerEvents="none"
              style={[
                styles.line,
                {
                  left: centre - 0.5,
                  height: Math.max(0, lineEnd(selected)),
                  backgroundColor: tokens.ink,
                },
              ]}
            />
          ) : null}
          <View
            testID={testID ? `${testID}-callout` : undefined}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={(event: LayoutChangeEvent) => {
              setCalloutWidth(event.nativeEvent.layout.width)
              onCalloutHeight?.(event.nativeEvent.layout.height)
            }}
            style={[
              styles.callout,
              { left, backgroundColor: tokens.surface2 },
            ]}
          >
            <Text style={[TYPE.cardLabel, TABULAR, { color: tokens.ink }]}>
              {callout.value}
            </Text>
            <Text style={[TYPE.footnote, TABULAR, { color: tokens.muted }]}>
              {callout.period}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  )
}

/**
 * Around a screen's cards: a tap beside the chart closes the open label. A
 * button, a row or a chart inside takes its own tap, and a scroll takes the
 * touch over, so neither of those closes it here.
 */
export function EnergyChartDismiss({
  active,
  onDismiss,
  style,
  children,
}: {
  active: boolean
  onDismiss: () => void
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  return (
    <View
      testID="energy-chart-dismiss"
      onStartShouldSetResponder={() => active}
      onResponderRelease={onDismiss}
      style={style}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  line: { position: 'absolute', top: 0, width: 1 },
  callout: {
    position: 'absolute',
    bottom: '100%',
    maxWidth: '100%',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
})
