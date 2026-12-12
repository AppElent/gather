/**
 * Usage against solar, one mirrored bar chart (designs/energy, section 11):
 * usage above a `hairStrong` baseline in `ink`, solar below it in the Home
 * group's `text` (light) or `fill` (dark), on one shared scale. A slot still
 * to come is a 4 pt dashed `hairStrong` outline, never a zero bar; a past
 * slot without a figure stays empty.
 *
 * Touching it shows a slot's usage and solar (`EnergyChartTouch`). The caller
 * puts the label's sentence under the chart for everyone.
 */
import {
  type EnergyChartValues,
  type MirrorSlot,
  mirrorHeights,
} from '@gather/core/energy-present'
import { StyleSheet, Text, View } from 'react-native'

import { SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import type { EnergyChartSelection } from './energy-chart-selection'
import { EnergyChartTouch, energyBarOpacity } from './energy-chart-touch'
import { EnergyHatch } from './energy-hatch'

/** The 4 pt outline of a slot still to come. */
const FUTURE_HEIGHT = 4

export function EnergyMirrorChart({
  slots,
  values,
  selection,
  upHeight,
  downHeight,
  label,
  ticks,
  testID,
}: {
  slots: readonly MirrorSlot[]
  /** What each slot says when touched. */
  values: EnergyChartValues
  selection: EnergyChartSelection
  upHeight: number
  downHeight: number
  /** The answer in words, for VoiceOver. */
  label: string
  /** The axis under the bars, evenly spread ("00", "06", …). */
  ticks: readonly string[]
  testID?: string
}) {
  const tokens = useTokens()
  const solar = energySolarColour(tokens)
  const bars = mirrorHeights(slots)
  const gap = bars.length > 26 ? 2 : 3
  const showDown = slots.some((slot) => slot.down !== null)

  return (
    <EnergyChartTouch
      testID={testID}
      values={values}
      selection={selection}
      gap={gap}
      label={label}
      lineEnd={(index) => (bars[index]?.future ? upHeight - FUTURE_HEIGHT : upHeight)}
    >
      <View style={[styles.row, styles.up, { height: upHeight, gap }]}>
        {bars.map((bar, index) => (
          <View
            key={bar.key}
            style={[
              styles.bar,
              styles.barUp,
              { opacity: energyBarOpacity(selection.selected, index) },
              bar.future
                ? {
                    height: FUTURE_HEIGHT,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: tokens.hairStrong,
                  }
                : {
                    height: bar.up > 0 ? Math.max(2, bar.up * upHeight) : 0,
                    backgroundColor: tokens.ink,
                  },
            ]}
          />
        ))}
      </View>
      <View style={[styles.baseline, { backgroundColor: tokens.hairStrong }]} />
      {showDown ? (
        <View style={[styles.row, { height: downHeight, gap }]}>
          {bars.map((bar, index) => (
            <View
              key={bar.key}
              style={[
                styles.bar,
                styles.barDown,
                {
                  opacity: energyBarOpacity(selection.selected, index),
                  height:
                    bar.down > 0 ? Math.max(2, bar.down * downHeight) : 0,
                  backgroundColor: solar,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
      <EnergyChartTicks ticks={ticks} />
    </EnergyChartTouch>
  )
}

/** Solar's colour: the Home group's `text` in light, its `fill` in dark. */
export function energySolarColour(tokens: ReturnType<typeof useTokens>) {
  const home = tokens.tintOf('home')
  return tokens.scheme === 'dark' ? home.fill : home.text
}

/**
 * The axis under a chart. `gap` is set when there is a label for every bar:
 * each then sits under its bar; without it fewer labels spread evenly.
 */
export function EnergyChartTicks({
  ticks,
  gap,
}: {
  ticks: readonly string[]
  gap?: number
}) {
  const tokens = useTokens()
  const perBar = gap !== undefined
  return (
    <View style={[styles.ticks, perBar && { gap }]}>
      {ticks.map((tick, index) => (
        <Text
          key={`${tick}-${index}`}
          style={[
            TYPE.footnote,
            TABULAR,
            perBar && styles.tickPerBar,
            { color: tokens.muted },
          ]}
        >
          {tick}
        </Text>
      ))}
    </View>
  )
}

/** A small legend: a swatch and its word, wrapping at large text sizes. */
export function EnergyChartLegend({
  items,
}: {
  items: readonly {
    label: string
    /** `hatch` is Verbruik's "teruggeleverd" (APP-1313); its colour is unused. */
    kind: 'fill' | 'dashed' | 'dotted' | 'outline' | 'hatch'
    colour: string
  }[]
}) {
  const tokens = useTokens()
  return (
    <View style={styles.legend}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendItem}>
          <View
            style={[
              styles.swatch,
              item.kind === 'fill'
                ? { backgroundColor: item.colour }
                : item.kind === 'hatch'
                  ? styles.hatch
                  : {
                      borderWidth: item.kind === 'outline' ? 1.5 : 1,
                      borderStyle:
                        item.kind === 'dashed' || item.kind === 'dotted'
                          ? item.kind
                          : 'solid',
                      borderColor: item.colour,
                    },
            ]}
          >
            {item.kind === 'hatch' ? (
              <EnergyHatch />
            ) : null}
          </View>
          <Text style={[TYPE.footnote, { color: tokens.muted }]}>
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  up: { alignItems: 'flex-end' },
  bar: { flex: 1 },
  barUp: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  barDown: { borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  baseline: { height: 1 },
  tickPerBar: { flex: 1, textAlign: 'center' },
  ticks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACE[1],
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACE[4], rowGap: SPACE[1] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  hatch: { overflow: 'hidden' },
})
