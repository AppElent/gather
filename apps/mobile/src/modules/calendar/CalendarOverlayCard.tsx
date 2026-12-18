import type {
  OverlayDay,
  OverlayMeal,
  OverlayTask,
} from '@gather/core/calendar-overlay'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { fmt, useI18n } from '../../i18n'
import { MODULE_ICONS, UI_ICONS } from '../../theme/icons'
import { SIZE, TYPE, useTokens } from '../../theme/tokens'

/**
 * A day's dinner and due tasks under its events (APP-343, design A): one quiet
 * card on `surface2`, smaller than an event and with no colour bar, so it is
 * never mistaken for one. A tap opens the record in its own Module; a task's
 * ring ticks it off there too.
 */
export function CalendarOverlayCard({
  date,
  day,
  onMeal,
  onTask,
  onToggleTask,
}: {
  date: string
  day: OverlayDay
  onMeal: (meal: OverlayMeal) => void
  onTask: (task: OverlayTask) => void
  onToggleTask: (task: OverlayTask) => void
}) {
  const { t } = useI18n()
  const tokens = useTokens('home')
  const kitchen = tokens.tintOf('kitchen')
  const Fork = MODULE_ICONS.ChefHat
  const Check = UI_ICONS.Check
  const rows: { key: string; node: React.ReactNode }[] = []
  if (day.meal) {
    const meal = day.meal
    const title = fmt(t.calendar.overlay.dinner, { title: meal.title })
    rows.push({
      key: `meal:${meal.id}`,
      node: (
        <Pressable
          testID={`calendar-overlay-meal-${date}`}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${t.calendar.overlay.mealsTag}`}
          onPress={() => onMeal(meal)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <View
            style={[styles.icon, { backgroundColor: kitchen.fill }]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            <Fork size={14} color={kitchen.on} strokeWidth={2.2} />
          </View>
          <Text style={[styles.title, { color: tokens.ink }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.tag, { color: tokens.muted }]}>
            {t.calendar.overlay.mealsTag}
          </Text>
        </Pressable>
      ),
    })
  }
  for (const task of day.tasks) {
    // A timed task says its time before the tag (APP-1259).
    const tag = task.dueTime
      ? `${task.dueTime} · ${t.calendar.overlay.tasksTag}`
      : t.calendar.overlay.tasksTag
    rows.push({
      key: `task:${task.id}`,
      node: (
        <View style={styles.row}>
          <Pressable
            testID={`calendar-overlay-toggle-${task.id}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: task.done }}
            accessibilityLabel={fmt(
              task.done ? t.calendar.overlay.markOpen : t.calendar.overlay.markDone,
              { title: task.title },
            )}
            hitSlop={10}
            onPress={() => onToggleTask(task)}
            style={[
              styles.ring,
              task.done
                ? { backgroundColor: tokens.ink, borderColor: tokens.ink }
                : { borderColor: tokens.muted },
            ]}
          >
            {task.done ? (
              <Check size={13} color={tokens.onInk} strokeWidth={3} />
            ) : null}
          </Pressable>
          <Pressable
            testID={`calendar-overlay-task-${task.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${task.title}, ${tag}`}
            onPress={() => onTask(task)}
            style={({ pressed }) => [styles.open, pressed && styles.pressed]}
          >
            <Text
              style={[
                styles.title,
                { color: task.done ? tokens.muted : tokens.ink },
                task.done && styles.done,
              ]}
              numberOfLines={1}
            >
              {task.title}
            </Text>
            <Text style={[styles.tag, { color: tokens.muted }]}>{tag}</Text>
          </Pressable>
        </View>
      ),
    })
  }
  if (rows.length === 0) return null
  return (
    <View
      testID={`calendar-overlay-${date}`}
      style={[styles.card, { backgroundColor: tokens.surface2 }]}
    >
      {rows.map((row, index) => (
        <View
          key={row.key}
          style={
            index > 0 && {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: tokens.hair,
            }
          }
        >
          {row.node}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, overflow: 'hidden', marginBottom: 8 },
  row: {
    minHeight: SIZE.hitMin,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  open: {
    flex: 1,
    minHeight: SIZE.hitMin,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...TYPE.subhead, flex: 1 },
  done: { textDecorationLine: 'line-through' },
  tag: { ...TYPE.footnote },
  pressed: { opacity: 0.6 },
})
