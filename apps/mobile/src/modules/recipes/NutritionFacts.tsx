/**
 * The eight figures, per serving, wherever a recipe has any.
 *
 * Read-only on the phone, deliberately. The web has a grid of eight number
 * inputs and keeps it; typing eight numbers on a phone keyboard is the same
 * problem as typing fourteen ingredients, and the phone's answer to that
 * problem is the estimate button rather than a smaller grid. What lands here
 * came from an import or from an estimate somebody asked for, and the badge
 * says which (ADR-0011's `nutrients.sources`).
 *
 * Folded by default (APP-1258): the cook reads ingredients and steps, and the
 * eight figures wait behind one row that already says the calories.
 */
import {
  type NutritionFacts as Facts,
  NUTRIENT_KEYS,
} from '@gather/core/domain'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, TABULAR, TYPE, useTokens } from '../../theme/tokens'

export interface NutritionFactsProps {
  nutrition: Facts
  /** Already formatted: "per serving", or "per serving · 4 servings". */
  unitLabel: string
  source?: 'imported' | 'ai' | 'manual'
}

export function NutritionFacts({
  nutrition,
  unitLabel,
  source,
}: NutritionFactsProps) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const present = NUTRIENT_KEYS.filter((key) => nutrition[key] !== undefined)
  if (present.length === 0) return null
  const kcal =
    nutrition.calories !== undefined
      ? fmt(t.recipes.detail.caloriesPerServing, { kcal: nutrition.calories })
      : null

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: tokens.surface, borderColor: tokens.hair },
      ]}
    >
      <Pressable
        testID="nutrition-toggle"
        accessibilityRole="button"
        accessibilityLabel={
          kcal ? `${t.recipes.detail.nutrition}, ${kcal}` : t.recipes.detail.nutrition
        }
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((was) => !was)}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
      >
        <Text style={[styles.title, { color: tokens.ink }]}>
          {t.recipes.detail.nutrition}
        </Text>
        {kcal ? (
          <Text style={[styles.kcal, { color: tokens.muted }]}>{kcal}</Text>
        ) : null}
        {open ? (
          <UI_ICONS.ChevronUp size={18} color={tokens.muted} strokeWidth={2} />
        ) : (
          <UI_ICONS.ChevronDown size={18} color={tokens.muted} strokeWidth={2} />
        )}
      </Pressable>
      {open ? (
        <View testID="nutrition-figures" style={styles.body}>
          {source ? (
          <Text
            style={[
              styles.badge,
              { color: tokens.muted, borderColor: tokens.hair },
            ]}
          >
            {t.nutrients.sources[source]}
          </Text>
        ) : null}
      <Text style={[styles.unit, { color: tokens.muted }]}>{unitLabel}</Text>
      <View style={styles.grid}>
        {present.map((key) => (
          <View key={key} style={styles.cell}>
            <Text style={[styles.label, { color: tokens.muted }]}>
              {t.nutrients.labels[key]}
            </Text>
            <Text style={[styles.value, { color: tokens.ink }]}>
              {nutrition[key]}
            </Text>
          </View>
        ))}
      </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    padding: 14,
    gap: 4,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  kcal: { ...TYPE.subhead, ...TABULAR },
  pressed: { opacity: 0.6 },
  body: { gap: 4, paddingTop: 6 },
  title: { ...TYPE.bodyStrong, flex: 1, letterSpacing: -0.2 },
  badge: {
    alignSelf: 'flex-start',
    ...TYPE.footnote,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  unit: { ...TYPE.footnote, marginBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, columnGap: 12 },
  // Two per row at every phone width, without measuring.
  cell: { flexBasis: '46%', flexGrow: 1, gap: 1 },
  label: { ...TYPE.footnote },
  value: { ...TYPE.bodyStrong, ...TABULAR },
})
