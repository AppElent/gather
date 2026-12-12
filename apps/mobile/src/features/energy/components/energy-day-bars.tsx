/**
 * One bar per day or hour, in `ink` (Costs per month, designs/energy section 5)
 * or the colour given,
 * with an average as a dashed `ink` line on a `surface` edge when given, so it
 * reads across the bars. A day still to come is a 4 pt dashed `hairStrong` outline; a past day without a
 * figure stays empty, never a zero bar. Touching it shows a bar's amount
 * (`EnergyChartTouch`).
 */
import type { EnergyChartValues } from '@gather/core/energy-present'
import { StyleSheet, View } from 'react-native'

import { useTokens } from '../../../theme/tokens'
import type { EnergyChartSelection } from './energy-chart-selection'
import { EnergyChartTouch, energyBarOpacity } from './energy-chart-touch'
import { EnergyChartTicks } from './energy-mirror-chart'

const GAP = 2
const FUTURE_HEIGHT = 4

/** iOS draws no dashed border on one side only. */
const DASHES = Array.from({ length: 40 }, (_, index) => index)

interface DayBar {
  key: string
  value: number | null
  future: boolean
}

export function EnergyDayBars({
  bars,
  values,
  selection,
  height,
  average,
  colour,
  label,
  ticks,
  testID,
}: {
  bars: readonly DayBar[]
  /** What each bar says when touched. */
  values: EnergyChartValues
  selection: EnergyChartSelection
  height: number
  /** On the bars' own scale. */
  average?: number
  colour?: string
  label: string
  ticks: readonly string[]
  testID?: string
}) {
  const tokens = useTokens()
  const max = Math.max(0, average ?? 0, ...bars.map((bar) => bar.value ?? 0))
  const barHeight = (bar: DayBar | undefined) =>
    !bar
      ? 0
      : bar.future
        ? FUTURE_HEIGHT
        : bar.value !== null && bar.value > 0 && max > 0
          ? Math.max(2, (bar.value / max) * height)
          : 0

  return (
    <EnergyChartTouch
      testID={testID}
      values={values}
      selection={selection}
      gap={GAP}
      label={label}
      lineEnd={(index) => height - barHeight(bars[index])}
    >
      <View style={[styles.row, { height }]}>
        {bars.map((bar, index) => (
          <View
            key={bar.key}
            style={[
              styles.bar,
              {
                opacity: energyBarOpacity(selection.selected, index),
                height: barHeight(bar),
              },
              bar.future
                ? {
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: tokens.hairStrong,
                  }
                : { backgroundColor: colour ?? tokens.ink },
            ]}
          />
        ))}
        {average !== undefined && max > 0 ? (
          <View
            testID="energy-average"
            style={[
              styles.average,
              {
                bottom: (average / max) * height - 2,
                backgroundColor: tokens.surface,
              },
            ]}
          >
            {DASHES.map((dash) => (
              <View
                key={dash}
                style={[styles.dash, { backgroundColor: tokens.ink }]}
              />
            ))}
          </View>
        ) : null}
      </View>
      <EnergyChartTicks ticks={ticks} gap={ticks.length === bars.length ? GAP : undefined} />
    </EnergyChartTouch>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: GAP },
  average: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dash: { flex: 1, height: 1.5 },
  bar: { flex: 1, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
})
