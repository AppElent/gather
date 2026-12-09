/**
 * One bar per hour of electricity's price (designs/energy sections 1 and 3).
 * The cheapest three hours are `ink`, past hours `surface2`, the rest
 * `hairStrong`; an `ink` outline marks now, or tomorrow's most expensive
 * hour. `highlight` off (Home) leaves the cheapest uncoloured. Touching it
 * shows an hour's price (`EnergyChartTouch`).
 */
import type {
  EnergyChartValues,
  EnergyPriceChart,
} from '@gather/core/energy-present'
import { StyleSheet, View } from 'react-native'

import { useTokens } from '../../../theme/tokens'
import { HOUR_TICKS } from '../energy-chart-text'
import type { EnergyChartSelection } from './energy-chart-selection'
import { EnergyChartTouch, energyBarOpacity } from './energy-chart-touch'
import { EnergyChartTicks } from './energy-mirror-chart'

const GAP = 3

export function EnergyPriceBars({
  bars,
  values,
  selection,
  height,
  highlight,
  label,
  testID,
}: {
  bars: EnergyPriceChart['bars']
  values: EnergyChartValues
  selection: EnergyChartSelection
  height: number
  highlight: boolean
  label: string
  testID?: string
}) {
  const tokens = useTokens()
  const barHeight = (share: number) => Math.max(4, share * height)
  return (
    <EnergyChartTouch
      testID={testID}
      values={values}
      selection={selection}
      gap={GAP}
      label={label}
      lineEnd={(index) => height - barHeight(bars[index]?.height ?? 0)}
    >
      <View style={[styles.row, { height }]}>
        {bars.map((bar, index) => {
          const cheapest = highlight && bar.cheapest
          return (
            <View
              key={bar.key}
              style={[
                styles.bar,
                {
                  opacity: energyBarOpacity(selection.selected, index),
                  height: barHeight(bar.height),
                  backgroundColor: cheapest
                    ? tokens.ink
                    : bar.marked
                      ? 'transparent'
                      : bar.past
                        ? tokens.surface2
                        : tokens.hairStrong,
                },
                bar.marked && styles.marked,
                bar.marked && { borderColor: tokens.ink },
              ]}
            />
          )
        })}
      </View>
      <EnergyChartTicks ticks={HOUR_TICKS} />
    </EnergyChartTouch>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: GAP },
  bar: { flex: 1, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  marked: { borderWidth: 2 },
})
