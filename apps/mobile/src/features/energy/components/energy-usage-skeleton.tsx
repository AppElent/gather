/**
 * Verbruik while its first data loads (APP-1313, `usage_final.md`, States):
 * the period's shape, so nothing jumps when the data arrives. The total on
 * its wash, the chart with the period's number of bars, and the comparison's
 * three lines.
 */
import { StyleSheet, View } from 'react-native'

import { RADIUS, SPACE, useTokens } from '../../../theme/tokens'

const COMPARE_LINES = ['current', 'previous', 'yearEarlier'] as const

export function EnergyUsageSkeleton({
  bars,
  label,
  testID,
}: {
  bars: number
  label: string
  testID?: string
}) {
  const tokens = useTokens()
  const fill = { backgroundColor: tokens.surface2 }
  const card = [styles.card, { backgroundColor: tokens.surface }]
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={label}
      style={styles.stack}
    >
      <View
        style={[styles.total, { backgroundColor: tokens.tintOf('home').wash }]}
      />
      <View style={card}>
        <View style={[styles.title, fill]} />
        <View
          style={[
            styles.bars,
            { gap: bars > 26 ? 2 : 3, borderColor: tokens.hairStrong },
          ]}
        >
          {Array.from({ length: bars }, (_, index) => (
            <View
              key={index}
              testID={testID ? `${testID}-bar` : undefined}
              style={[styles.bar, fill, { height: `${30 + ((index * 37) % 45)}%` }]}
            />
          ))}
        </View>
      </View>
      <View style={card}>
        <View style={[styles.title, fill]} />
        {COMPARE_LINES.map((line) => (
          <View key={line} style={[styles.line, fill]} />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: SPACE[4] },
  total: { height: 140, borderRadius: RADIUS.now },
  card: { borderRadius: RADIUS.card, padding: SPACE[4], gap: SPACE[3] },
  title: { width: 110, height: 18, borderRadius: 4 },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 130,
    borderBottomWidth: 1,
  },
  bar: { flex: 1, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  line: { height: 14, borderRadius: 4 },
})
