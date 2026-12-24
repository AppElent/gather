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
import { StyleSheet, Text, View } from 'react-native'

import { SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import type { EnergyChartSelection } from './energy-chart-selection'
import { EnergyChartTouch, energyBarOpacity } from './energy-chart-touch'

const GAP = 3

export function EnergyPriceBars({
  bars,
  ticks,
  values,
  selection,
  height,
  highlight,
  label,
  testID,
}: {
  bars: EnergyPriceChart['bars']
  /** Where each hour stands, so a day of 23 or 25 hours is labelled right. */
  ticks: EnergyPriceChart['ticks']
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
      <PriceTicks ticks={ticks} />
    </EnergyChartTouch>
  )
}

const TICK_WIDTH = 48

/**
 * The hours under the bars, each at its own bar (APP-704). An unseen label
 * keeps the row as tall as the text size makes it.
 */
function PriceTicks({ ticks }: { ticks: EnergyPriceChart['ticks'] }) {
  const tokens = useTokens()
  const text = [TYPE.footnote, TABULAR, { color: tokens.muted }]
  return (
    <View style={styles.ticks}>
      <Text style={[text, styles.unseen]}>00</Text>
      {ticks.map((tick) => (
        <View
          key={tick.label}
          testID={`energy-price-tick-${tick.label}`}
          style={[
            styles.tick,
            tick.at === 0
              ? styles.tickStart
              : tick.at === 1
                ? styles.tickEnd
                : { left: `${tick.at * 100}%`, marginLeft: -TICK_WIDTH / 2 },
          ]}
        >
          <Text style={text}>{tick.label}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: GAP },
  bar: { flex: 1, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  marked: { borderWidth: 2 },
  ticks: { marginTop: SPACE[1] },
  unseen: { opacity: 0 },
  tick: {
    position: 'absolute',
    top: 0,
    width: TICK_WIDTH,
    alignItems: 'center',
  },
  tickStart: { left: 0, alignItems: 'flex-start' },
  tickEnd: { right: 0, alignItems: 'flex-end' },
})
