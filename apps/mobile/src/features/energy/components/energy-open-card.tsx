/**
 * A Home card with a chart (APP-1314, decision 5): a tap beside the chart
 * opens the screen, a tap on the chart selects a bar. The button lies behind
 * the content and the words let touches through to it, so only the chart has
 * touches of its own. VoiceOver reaches the button, which says where it leads,
 * and then the chart, whose label is the words.
 */
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import { RADIUS, SPACE, useTokens } from '../../../theme/tokens'
import { EnergyChartHead } from './energy-chart-head'
import type { EnergyChartSelection } from './energy-chart-selection'

export function EnergyOpenCard({
  label,
  onPress,
  selection,
  head,
  chart,
  children,
  testID,
}: {
  label: string
  onPress: () => void
  selection: EnergyChartSelection
  /** The title and where a tap goes; a selected bar's label covers it. */
  head: ReactNode
  chart: ReactNode
  /** The words under the chart. */
  children: ReactNode
  testID: string
}) {
  const tokens = useTokens('home')
  return (
    <View>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [
          StyleSheet.absoluteFill,
          styles.card,
          { backgroundColor: pressed ? tokens.surface2 : tokens.surface },
        ]}
      />
      <View pointerEvents="box-none" style={styles.content}>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <EnergyChartHead selection={selection}>{head}</EnergyChartHead>
        </View>
        {chart}
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.words}
        >
          {children}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.card },
  content: {
    paddingHorizontal: SPACE[4],
    paddingTop: 14,
    paddingBottom: SPACE[3],
    gap: SPACE[2],
  },
  words: { gap: SPACE[2] },
})
