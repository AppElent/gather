/**
 * Open evenings folded into one row (APP-1260): "3 evenings open", one chip
 * per day, and "Plan these", which opens Plan mijn week on just those days.
 * A day's chip unfolds that day back to its dashed slot.
 */
import { weekdayIndex } from '@gather/core/meal-planner'
import { shortDate, weekdayName } from '@gather/core/week-menu'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { haptics } from '../../../feedback/haptics'
import { fmt, plural, useI18n } from '../../../i18n'
import { UI_ICONS } from '../../../theme/icons'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { isAccessibilityTextSize } from '../../../ui/text-scale'
import { EmptyThumb } from './parts'

/** The chips are 32 pt; their hit area is the 44 pt minimum. */
const CHIP = 32

export function OpenEvenings({
  dates,
  onShow,
  onPlan,
}: {
  dates: readonly string[]
  /** Unfold one day back to its slots. */
  onShow: (date: string) => void
  onPlan: () => void
}) {
  const { t, locale } = useI18n()
  const words = t.mealPlanner
  const tokens = useTokens('kitchen')
  const tint = tokens.tintOf('kitchen')
  const bare = isAccessibilityTextSize(useWindowDimensions().fontScale)
  const names = dates.map((date) => weekdayName(date, locale))
  const slop = (SIZE.hitMin - CHIP) / 2

  return (
    <View
      testID="meal-open-evenings"
      style={[
        styles.card,
        { backgroundColor: tokens.surface, borderColor: tint.text },
      ]}
    >
      <View style={[styles.row, bare && styles.wrap]}>
        {bare ? null : <EmptyThumb />}
        <Text
          accessibilityRole="header"
          style={[styles.title, bare && styles.titleWide, { color: tokens.ink }]}
        >
          {plural(locale, dates.length, words.openEvenings)}
        </Text>
        <Pressable
          testID="meal-plan-these"
          accessibilityRole="button"
          accessibilityLabel={fmt(words.planTheseLabel, {
            days: names.join(', '),
          })}
          onPress={onPlan}
          style={({ pressed }) => [
            styles.plan,
            { backgroundColor: tokens.accent },
            pressed && styles.pressed,
          ]}
        >
          <UI_ICONS.Spark size={16} color={tokens.onAccent} strokeWidth={2} />
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.planLabel, { color: tokens.onAccent }]}
          >
            {words.planThese}
          </Text>
        </Pressable>
      </View>
      <View style={styles.chips}>
        {dates.map((date, index) => (
          <Pressable
            key={date}
            testID={`meal-open-${date}`}
            accessibilityRole="button"
            accessibilityLabel={fmt(words.showDay, {
              day: `${names[index]} ${shortDate(date, locale)}`,
            })}
            hitSlop={slop}
            onPress={() => {
              haptics.selectionChanged()
              onShow(date)
            }}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: tokens.surface2 },
              pressed && styles.pressed,
            ]}
          >
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.chipLabel, { color: tokens.ink }]}
            >
              {`${t.mealPreferences.dayShort[weekdayIndex(date)]} ${Number(date.slice(8))}`}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[3],
    gap: SPACE[3],
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE[3] },
  wrap: { flexWrap: 'wrap' },
  // The title wraps before "Plan these" may leave the card (iPhone SE).
  title: { ...TYPE.bodyStrong, flex: 1, minWidth: 0 },
  // At accessibility sizes the row wraps: a narrow title drops "Plan these" below.
  titleWide: { minWidth: 120 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE[2] },
  chip: {
    minHeight: CHIP,
    minWidth: CHIP + SPACE[3],
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[3],
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipLabel: { ...TYPE.footnoteStrong },
  plan: {
    minHeight: SIZE.hitMin,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[1],
    paddingHorizontal: SPACE[4],
  },
  planLabel: { ...TYPE.bodyStrong },
  pressed: { opacity: 0.7 },
})
