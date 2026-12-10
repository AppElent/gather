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
  note = null,
  testID,
}: {
  title: string
  rows: readonly UsageCompareRow[]
  /** What the comparison leaves out, when a period has gaps. */
  note?: string | null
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
      accessibilityLabel={[
        usageCompareLabel(title, rows, sentence, words, locale),
        note,
      ]
        .filter(Boolean)
        .join(' ')}
      style={[styles.card, { backgroundColor: tokens.surface }]}
    >
      <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>{title}</Text>
      {rows.map((row, index) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.label}>
            <Text style={[TYPE.subhead, { color: tokens.ink }]}>{row.label}</Text>
            {row.sub ? (
              <Text style={[TYPE.footnote, { color: tokens.muted }]}>
                {row.sub}
              </Text>
            ) : null}
          </View>
          <View style={styles.track}>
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
          <Text
            style={[TYPE.subhead, TABULAR, styles.value, { color: tokens.ink }]}
          >
            {usageCompareValue(row, words, locale)}
          </Text>
        </View>
      ))}
      {sentence ? (
        <Text style={[TYPE.subhead, { color: tokens.ink }]}>{sentence}</Text>
      ) : null}
      {note ? (
        <Text style={[TYPE.footnote, { color: tokens.muted }]}>{note}</Text>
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
  // Fixed shares, so the three bars share one start and one scale.
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { width: '34%' },
  track: { flex: 1 },
  fill: { height: 14, borderRadius: 4 },
  value: { width: '27%', fontWeight: '600', textAlign: 'right' },
})
