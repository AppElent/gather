/**
 * The battery's state of charge over a day (designs/energy, section 11): a
 * 2.5 pt `ink` line over a light Home `fill` area, with gridlines at 0, 50
 * and 100 %. Hours without a figure break nothing: the line joins the hours
 * that have one. Under it, a strip of one cell per hour says what the battery
 * did (designs/energy 1.4). Touching the plot shows an hour's charge with a dot on
 * the line (`EnergyChartTouch`).
 */
import type {
  EnergyBatteryStrip,
  EnergyChartValues,
} from '@gather/core/energy-present'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Line, Polygon, Polyline } from 'react-native-svg'

import { SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import type { EnergyChartSelection } from './energy-chart-selection'
import { EnergyChartTouch, energyBarOpacity } from './energy-chart-touch'
import { EnergyChartTicks, energySolarColour } from './energy-mirror-chart'

const WIDTH = 240
const HEIGHT = 100
/** The selected hour's dot: 10 pt `ink` inside a 2 pt `surface` ring. */
const DOT = 14
/** The line and its area step back less than a bar: they are one shape. */
const LINE_DIMMED = 0.45

export function EnergySocChart({
  percents,
  values,
  selection,
  strip = [],
  label,
  ticks,
  testID,
}: {
  /** One per hour of the day; null where the hour has no figure. */
  percents: readonly (number | null)[]
  values: EnergyChartValues
  selection: EnergyChartSelection
  strip?: EnergyBatteryStrip['cells']
  label: string
  ticks: readonly string[]
  testID?: string
}) {
  const tokens = useTokens()
  const home = tokens.tintOf('home')
  const yOf = (percent: number) =>
    HEIGHT - (Math.min(100, Math.max(0, percent)) / 100) * HEIGHT
  const points = percents
    .map((percent, index) =>
      percent === null
        ? null
        : { x: ((index + 0.5) / percents.length) * WIDTH, y: yOf(percent) },
    )
    .filter((point): point is { x: number; y: number } => point !== null)
  const { selected } = selection
  const picked = selected === null ? null : (percents[selected] ?? null)
  const line = points.map((point) => `${point.x},${point.y}`).join(' ')
  const first = points[0]
  const last = points[points.length - 1]
  const area =
    first && last ? `${first.x},${HEIGHT} ${line} ${last.x},${HEIGHT}` : ''

  const lineOpacity = selected === null ? 1 : LINE_DIMMED

  return (
    <View style={styles.wrap}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.axis}
      >
        {['100', '50', '0'].map((value) => (
          <Text
            key={value}
            style={[TYPE.footnote, TABULAR, { color: tokens.muted }]}
          >
            {value}
          </Text>
        ))}
      </View>
      <View style={styles.plot}>
        <EnergyChartTouch
          testID={testID}
          values={values}
          selection={selection}
          gap={0}
          label={label}
          lineEnd={(index) => {
            const percent = percents[index] ?? null
            return percent === null ? HEIGHT : yOf(percent)
          }}
        >
          <Svg
            width="100%"
            height={HEIGHT}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
          >
            <Line x1={0} y1={1} x2={WIDTH} y2={1} stroke={tokens.hair} strokeWidth={1} />
            <Line
              x1={0}
              y1={50}
              x2={WIDTH}
              y2={50}
              stroke={tokens.hair}
              strokeWidth={1}
            />
            <Line
              x1={0}
              y1={HEIGHT - 1}
              x2={WIDTH}
              y2={HEIGHT - 1}
              stroke={tokens.hairStrong}
              strokeWidth={1}
            />
            {area ? (
              <Polygon points={area} fill={home.fill} fillOpacity={0.25 * lineOpacity} />
            ) : null}
            {line ? (
              <Polyline
                points={line}
                fill="none"
                stroke={tokens.ink}
                strokeOpacity={lineOpacity}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </Svg>
          {strip.length > 0 ? (
            <View style={styles.strip}>
              {strip.map((cell, index) => (
                <View
                  key={cell.key}
                  testID={`energy-strip-${cell.mode}`}
                  style={[
                    styles.cell,
                    { opacity: energyBarOpacity(selected, index) },
                    cell.mode === 'future'
                      ? {
                          borderWidth: 1,
                          borderStyle: 'dashed',
                          borderColor: tokens.hairStrong,
                        }
                      : {
                          backgroundColor:
                            cell.mode === 'charging'
                              ? tokens.ink
                              : cell.mode === 'discharging'
                                ? energySolarColour(tokens)
                                : cell.mode === 'idle'
                                  ? tokens.surface2
                                  : undefined,
                        },
                  ]}
                />
              ))}
            </View>
          ) : null}
          {picked !== null && selected !== null ? (
            <View
              testID="energy-soc-dot"
              style={[
                styles.dot,
                {
                  left: `${((selected + 0.5) / percents.length) * 100}%`,
                  top: yOf(picked) - DOT / 2,
                  backgroundColor: tokens.ink,
                  borderColor: tokens.surface,
                },
              ]}
            />
          ) : null}
          <EnergyChartTicks ticks={ticks} />
        </EnergyChartTouch>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: SPACE[2] },
  axis: { height: HEIGHT, justifyContent: 'space-between', alignItems: 'flex-end' },
  plot: { flex: 1 },
  dot: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    marginLeft: -DOT / 2,
    borderRadius: DOT / 2,
    borderWidth: 2,
  },
  strip: { flexDirection: 'row', gap: 2, marginTop: SPACE[1] },
  cell: { flex: 1, height: 8, borderRadius: 2 },
})
