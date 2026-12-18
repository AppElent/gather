/** One radio of a choice in the Naar AH sheets: a product, or a way to send. */
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useI18n } from '../../i18n'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { useInsetSeparator } from '../../ui/inset-list'
import { radioProps } from '../../ui/radio-props'

export function AhChoiceRow({
  testID,
  leading,
  title,
  meta,
  tag,
  selected,
  onPress,
}: {
  testID: string
  leading?: ReactNode
  title: string
  meta?: string
  tag?: string
  selected: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const separator = useInsetSeparator()
  return (
    <Pressable
      testID={testID}
      {...radioProps(selected, t.a11y.radioButton)}
      accessibilityLabel={[title, meta, tag].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      {leading}
      <View style={[styles.rowContent, separator]}>
        <View style={styles.rowText}>
          <Text style={[TYPE.body, { color: tokens.ink }]}>{title}</Text>
          {meta || tag ? (
            <View style={styles.meta}>
              {meta ? (
                <Text style={[TYPE.footnote, TABULAR, { color: tokens.muted }]}>
                  {meta}
                </Text>
              ) : null}
              {tag ? (
                <View style={[styles.tag, { backgroundColor: tokens.surface2 }]}>
                  <Text style={[TYPE.footnoteStrong, { color: tokens.ink }]}>
                    {tag}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        <View
          style={[
            styles.radio,
            selected
              ? { borderWidth: 7, borderColor: tokens.accentText }
              : { borderWidth: 2, borderColor: tokens.muted },
          ]}
        />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    paddingLeft: SPACE[4],
  },
  rowContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 62,
    paddingVertical: SPACE[2],
    paddingRight: SPACE[4],
  },
  rowText: { flex: 1, gap: 2 },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE[2],
  },
  tag: {
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[2],
    paddingVertical: 1,
  },
  radio: { width: 22, height: 22, borderRadius: 11 },
})
