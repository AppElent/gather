/**
 * Verbruik's stacked bar chart (APP-1313, `designs/energy/usage_final.md`,
 * decision 1): where the home's power came from. Above a `hairStrong`
 * baseline one bar per slot, from the grid in `ink` at the bottom and from
 * solar and battery on top in the Home group's `text` (light) or `fill`
 * (dark). Below it only what went back to the grid, hatched. In euro the
 * bar above is what the grid import cost, below it what export earned; export
 * that cost money is hatched above the line, import that was paid for `ink`
 * below it. Gas is one `ink` bar.
 *
 * Above and below share one scale. The running slot is a 2 pt `ink`
 * outline, a slot still to come a dashed `hairStrong` outline at 28%, a slot
 * without data a finer dotted outline at half height: never a zero bar.
 *
 * Touching it shows a bar's value (`EnergyChartTouch`); the selected bar
 * keeps its look and the others dim.
 */
import {
  type UsageMeasure,
  type UsageSlot,
  usageBars,
  usageCallout,
  usageFirstFocus,
} from '@gather/core/energy-present'
import { StyleSheet, View } from 'react-native'

import { fmt, useI18n } from '../../../i18n'
import { useTokens } from '../../../theme/tokens'
import { EnergyChartTouch } from './energy-chart-touch'
import { EnergyHatch } from './energy-hatch'
import { EnergyChartTicks, energySolarColour } from './energy-mirror-chart'

const FUTURE_SHARE = 0.28
const MISSING_SHARE = 0.5
const DIMMED = 0.32

export function EnergyUsageChart({
  slots,
  measure,
  upHeight,
  downHeight,
  label,
  ticks,
  selected,
  onSelect,
  onCalloutHeight,
  testID,
}: {
  slots: readonly UsageSlot[]
  measure: UsageMeasure
  upHeight: number
  downHeight: number
  /** The answer in words, for VoiceOver. */
  label: string
  /** The axis: one label per bar, or fewer spread evenly. */
  ticks: readonly string[]
  selected: number | null
  onSelect: (index: number | null) => void
  /** The open label's height, for the card's header. */
  onCalloutHeight: (height: number) => void
  testID?: string
}) {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const words = t.energy
  const bars = usageBars(slots, measure)
  const solar = energySolarColour(tokens)
  const gap = bars.length > 26 ? 2 : 3
  // One scale for both sides: the taller side fills its own room.
  const maxAbove = Math.max(0, ...bars.map((bar) => bar.lower + bar.upper))
  const maxBelow = Math.max(
    0,
    ...bars.map((bar) => bar.below + bar.belowGrid),
  )
  const scale = Math.min(
    maxAbove > 0 ? upHeight / maxAbove : Number.POSITIVE_INFINITY,
    maxBelow > 0 ? downHeight / maxBelow : Number.POSITIVE_INFINITY,
  )
  const px = (share: number) =>
    share > 0 && Number.isFinite(scale) ? Math.max(2, share * scale) : 0
  const showBelow = maxBelow > 0

  const aboveHeight = (index: number) => {
    const bar = bars[index]
    if (!bar) return 0
    if (bar.state === 'future') return upHeight * FUTURE_SHARE
    if (bar.state === 'missing') return upHeight * MISSING_SHARE
    return px(bar.lower + bar.upper)
  }
  const slot = selected !== null ? slots[selected] : undefined
  const callout = slot ? usageCallout(slot, measure, words, locale) : null
  const hint = fmt(words.usage.calloutHint, {
    slot: slots[0]?.hourStart != null ? words.usage.slotHour : words.usage.slotDay,
  })

  return (
    <EnergyChartTouch
      testID={testID}
      count={slots.length}
      selected={selected}
      onSelect={onSelect}
      onCalloutHeight={onCalloutHeight}
      firstFocus={usageFirstFocus(slots)}
      label={label}
      hint={hint}
      spoken={callout?.spoken ?? null}
      callout={callout}
      lineEnd={(index) => upHeight - aboveHeight(index)}
    >
      <View style={[styles.row, styles.up, { height: upHeight, gap }]}>
        {bars.map((bar, index) => {
          const dim = selected !== null && selected !== index ? DIMMED : 1
          const open = bar.state === 'future' || bar.state === 'missing'
          const running = bar.state === 'running'
          // The outline sits inside a column: a border on the flex item itself
          // would make it wider than its neighbours and the bars below it.
          return (
            <View key={bar.key} style={styles.flex}>
              <View
                style={[
                  styles.bar,
                  styles.barUp,
                  {
                    opacity: dim,
                    height: running
                      ? Math.max(4, aboveHeight(index))
                      : aboveHeight(index),
                  },
                  open && {
                    borderWidth:
                      bar.state === 'future' ? 1 : StyleSheet.hairlineWidth,
                    borderStyle: bar.state === 'future' ? 'dashed' : 'dotted',
                    borderColor: tokens.hairStrong,
                  },
                  running && {
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: tokens.ink,
                  },
                ]}
              >
                {bar.state === 'past' && bar.upper > 0 ? (
                  <View
                    style={[
                      styles.bar,
                      { height: px(bar.upper) },
                      measure === 'euro' ? null : { backgroundColor: solar },
                    ]}
                  >
                    {measure === 'euro' ? <EnergyHatch /> : null}
                  </View>
                ) : null}
                {bar.state === 'past' && bar.lower > 0 ? (
                  <View style={[styles.flex, { backgroundColor: tokens.ink }]} />
                ) : null}
              </View>
            </View>
          )
        })}
      </View>
      <View style={[styles.baseline, { backgroundColor: tokens.hairStrong }]} />
      {showBelow ? (
        <View style={[styles.row, { height: downHeight, gap }]}>
          {bars.map((bar, index) => (
            <View
              key={bar.key}
              style={[
                styles.flex,
                styles.bar,
                styles.barDown,
                {
                  opacity: selected !== null && selected !== index ? DIMMED : 1,
                  height: px(bar.below) + px(bar.belowGrid),
                },
              ]}
            >
              {bar.below > 0 ? (
                <View style={{ height: px(bar.below) }}>
                  <EnergyHatch />
                </View>
              ) : null}
              {bar.belowGrid > 0 ? (
                <View
                  style={{
                    height: px(bar.belowGrid),
                    backgroundColor: tokens.ink,
                  }}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      <EnergyChartTicks
        ticks={ticks}
        gap={ticks.length === slots.length ? gap : undefined}
      />
    </EnergyChartTouch>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  up: { alignItems: 'flex-end' },
  bar: { overflow: 'hidden' },
  flex: { flex: 1 },
  barUp: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  barDown: { borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  baseline: { height: 1 },
})
