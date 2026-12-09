/**
 * Vergeleken (APP-1313, `designs/energy/usage_final.md`, decision 2): this
 * period, the one before and the same one a year earlier as three horizontal
 * bars, this one in `ink` and the others `muted`, each with its value on the
 * right, and one sentence with the differences. A running period compares
 * only the part that has passed; the title says up to where.
 *
 * One VoiceOver element: the title, each row and the sentence.
 */
import {
  type UsageCompareRow,
  usageCompareLabel,
  usageCompareSentence,
  usageCompareValue,
  usageCompareWidths,
} from '@gather/core/energy-present'
import { StyleSheet, Text, View } from 'react-native'

import { useI18n } from '../../../i18n'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'

export function EnergyCompareCard({
  title,
  rows,
  testID,
}: {
  title: string
  rows: readonly UsageCompareRow[]
  testID?: string
}) {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const words = t.energy
  const widths = usageCompareWidths(rows)
  const sentence = usageCompareSentence(rows, words)
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={usageCompareLabel(title, rows, sentence, words, locale)}
      style={[styles.card, { backgroundColor: tokens.surface }]}
    >
      <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>{title}</Text>
      {rows.map((row, index) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.head}>
            <Text style={[TYPE.subhead, styles.flex, { color: tokens.ink }]}>
              {row.label}
              {row.sub ? (
                <Text style={{ color: tokens.muted }}>{` · ${row.sub}`}</Text>
              ) : null}
            </Text>
            <Text style={[TYPE.subhead, TABULAR, { color: tokens.ink }]}>
              {usageCompareValue(row, words, locale)}
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: tokens.surface2 }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${Math.round((widths[index] ?? 0) * 100)}%`,
                  backgroundColor:
                    row.key === 'current' ? tokens.ink : tokens.muted,
                },
              ]}
            />
          </View>
        </View>
      ))}
      {sentence ? (
        <Text style={[TYPE.subhead, { color: tokens.ink }]}>{sentence}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.card,
    paddingHorizontal: SPACE[4],
    paddingTop: 14,
    paddingBottom: SPACE[3],
    gap: SPACE[2],
  },
  row: { gap: SPACE[1] },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: SPACE[2] },
  flex: { flex: 1 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
})
