/**
 * The one selected bar of a screen (APP-1314): touching another chart moves
 * it there. It closes on a tap beside the chart and on leaving the screen;
 * the screen calls `clear` when its period, unit or tab changes. Scrolling
 * leaves it open.
 */
import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import type { GestureResponderEvent } from 'react-native'

/** How far a finger may move and still have tapped. */
const TAP_SLOP = 10

/** What one chart and its header share. */
export interface EnergyChartSelection {
  selected: number | null
  onSelect: (index: number | null) => void
  /** A touch began on the chart, so the screen must not close it. */
  onTouchStart: () => void
  /** The visible label's height, which the header makes room for. */
  labelHeight: number
  onLabelHeight: (height: number) => void
}

export function useEnergyChartSelection() {
  const [selection, setSelection] = useState<{
    chart: string
    index: number
  } | null>(null)
  const [labelHeight, setLabelHeight] = useState(0)
  const clear = useCallback(() => setSelection(null), [])
  useFocusEffect(useCallback(() => clear, [clear]))

  // A touch reaches the chart before the ScrollView around it.
  const onChart = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  return {
    clear,
    of: (chart: string): EnergyChartSelection => ({
      selected: selection?.chart === chart ? selection.index : null,
      onSelect: (index) =>
        setSelection(index === null ? null : { chart, index }),
      onTouchStart: () => {
        onChart.current = true
      },
      labelHeight,
      onLabelHeight: setLabelHeight,
    }),
    /**
     * For the screen's ScrollView. Plain touches, not a gesture: a gesture
     * that wins would take the press from the rows and buttons under it.
     */
    beside: {
      onTouchStart: (event: GestureResponderEvent) => {
        const { pageX, pageY } = event.nativeEvent
        start.current = onChart.current ? null : { x: pageX, y: pageY }
        onChart.current = false
      },
      onTouchEnd: (event: GestureResponderEvent) => {
        const from = start.current
        start.current = null
        const { pageX, pageY } = event.nativeEvent
        if (
          from &&
          Math.abs(pageX - from.x) < TAP_SLOP &&
          Math.abs(pageY - from.y) < TAP_SLOP
        ) {
          clear()
        }
      },
    },
  }
}
