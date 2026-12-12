/**
 * Touch a bar chart for one bar's value (APP-1314,
 * `designs/energy/chart-callout_final.md`): every Energy bar chart draws its
 * bars inside this.
 *
 * A tap selects the bar under the finger; a horizontal drag follows the
 * finger; each new bar gives one selection tick. A vertical swipe goes to the
 * ScrollView (`failOffsetY`). The label stays after release and closes on a
 * second tap on the same bar; `useEnergyChartSelection` closes it for the
 * rest. The whole column is the hit area.
 *
 * For VoiceOver the chart is one adjustable element: its summary is the
 * label, swiping up or down steps through the bars, and the selected bar's
 * spoken value is its value; a double tap closes it. The bars, the line and
 * the label are hidden from it.
 */
import {
  type EnergyChartValues,
  energyChartHint,
} from '@gather/core/energy-present'
import { type ReactNode, useRef, useState } from 'react'
import {
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'

import { haptics } from '../../../feedback/haptics'
import { useI18n } from '../../../i18n'
import { SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import { isAccessibilityTextSize } from '../../../ui/text-scale'
import type { EnergyChartSelection } from './energy-chart-selection'

/** The card's padding beside the plot, and how far the label may reach into it. */
const CARD_PADDING = SPACE[4]
const EDGE = SPACE[1]
/** A finger that moves this far drags (sideways) or scrolls (up and down). */
const SLOP = 8
/** Resting on a bar still selects it, however long. */
const HOLD_MS = 60_000

const DIMMED = 0.32

/** A bar's opacity: every bar but the selected one steps back. */
export const energyBarOpacity = (selected: number | null, index: number) =>
  selected === null || selected === index ? 1 : DIMMED

export function EnergyChartTouch({
  values,
  selection,
  gap,
  label,
  lineEnd,
  children,
  testID,
}: {
  values: EnergyChartValues
  selection: EnergyChartSelection
  /** Between two columns, so the line stands on the middle of a bar. */
  gap: number
  /** The chart's answer in words. */
  label: string
  /** Where the line from the label ends, from the plot's top, for a bar. */
  lineEnd: (index: number) => number
  children: ReactNode
  testID?: string
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  const { fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const [labelWidth, setLabelWidth] = useState(0)
  const { count } = values
  const { selected, onSelect } = selection
  // The gesture's callbacks read the latest selection, not the render's.
  const current = useRef(selected)
  current.current = selected

  const column = (width + gap) / count
  const choose = (index: number) => {
    if (index === current.current) return
    current.current = index
    haptics.selectionChanged()
    onSelect(index)
  }
  const close = () => {
    current.current = null
    onSelect(null)
  }
  const within = (index: number) => Math.min(count - 1, Math.max(0, index))
  const indexAt = (x: number) => within(Math.floor((x + gap / 2) / column))
  const follow = (event: { x: number }) => {
    if (width > 0 && count > 0) choose(indexAt(event.x))
  }
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-SLOP, SLOP])
    .failOffsetY([-SLOP, SLOP])
    .onStart(follow)
    .onUpdate(follow)
  const tap = Gesture.Tap()
    .runOnJS(true)
    .maxDistance(SLOP)
    .maxDuration(HOLD_MS)
    .onEnd((event, success) => {
      if (!success) return
      if (width > 0 && indexAt(event.x) === current.current) close()
      else follow(event)
    })
  const gesture = Gesture.Exclusive(pan, tap)

  const activate = () => {
    if (current.current === null) choose(values.firstFocus)
    else close()
  }
  const onAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent
    if (actionName === 'activate') activate()
    else if (current.current === null) choose(values.firstFocus)
    else choose(within(current.current + (actionName === 'increment' ? 1 : -1)))
  }

  const callout = selected === null ? null : values.at(selected)
  const centre = selected === null ? 0 : selected * column + (column - gap) / 2
  const left = Math.max(
    -EDGE,
    Math.min(centre - labelWidth / 2, width - labelWidth + EDGE),
  )

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint={energyChartHint(values.slot, t.energy)}
      accessibilityValue={callout ? { text: callout.spoken } : undefined}
      accessibilityActions={[
        { name: 'increment' },
        { name: 'decrement' },
        { name: 'activate' },
      ]}
      onAccessibilityAction={onAction}
      onAccessibilityTap={activate}
      onTouchStart={selection.onTouchStart}
    >
      <GestureDetector gesture={gesture}>
        <View
          collapsable={false}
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
          <View
            testID={testID ? `${testID}-callout` : undefined}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={(event: LayoutChangeEvent) => {
              setLabelWidth(event.nativeEvent.layout.width)
              selection.onLabelHeight(event.nativeEvent.layout.height)
            }}
            style={[
              styles.callout,
              { left, backgroundColor: tokens.surface2 },
              isAccessibilityTextSize(fontScale) && {
                maxWidth: (width + 2 * CARD_PADDING) * 0.78,
              },
            ]}
          >
            <Text style={[TYPE.cardLabel, TABULAR, { color: tokens.ink }]}>
              {callout.parts.map((part, index) =>
                part.quiet ? (
                  <Text
                    key={index}
                    style={[TYPE.footnoteStrong, { color: tokens.muted }]}
                  >
                    {part.text}
                  </Text>
                ) : (
                  part.text
                ),
              )}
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

const styles = StyleSheet.create({
  line: { position: 'absolute', top: 0, width: 1 },
  callout: {
    position: 'absolute',
    bottom: '100%',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
})
