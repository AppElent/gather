import {
  addDays,
  isoWeekday,
  localIsoDate,
  parseIsoDate,
} from '@gather/core/civil-date'
import {
  describeEventRepeat,
  EVENT_REPEAT_COUNT_MAX,
  EVENT_REPEAT_EVERY_MAX,
  EVENT_REPEAT_UNITS,
  type EventMonthRule,
  type EventRepeat,
  type EventRepeatNth,
  nthWord,
  occurrenceDates,
  presetRepeat,
  repeatPreset,
} from '@gather/core/event-repeat'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { DateTimeChip, DateTimeWheel } from '../../components/DateTimeField'
import { fmt, plural, useI18n } from '../../i18n'
import { RADIUS, TABULAR, TYPE, useTokens } from '../../theme/tokens'

/** Monday 2 November 2026: weekday `n` (Monday 1) is `n - 1` days on. */
const A_MONDAY = '2026-11-02'

function dayDate(iso: string) {
  const date = new Date(`${iso}T12:00`)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

/** "Weekly on Tuesday", in the app's language: a rule in a line. */
export function useRepeatSummary() {
  const { t, locale } = useI18n()
  const words = t.calendar.repeat
  const weekday = (day: number, style: 'long' | 'short') =>
    dayDate(addDays(A_MONDAY, day - 1)).toLocaleDateString(locale, {
      weekday: style,
    })
  const names = {
    weekday: (day: number) => weekday(day, 'long'),
    weekdayShort: (day: number) => weekday(day, 'short'),
    date: (date: string) =>
      dayDate(date).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    dayAndMonth: (date: string) =>
      dayDate(date).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
      }),
  }
  return {
    names,
    summary: (repeat: EventRepeat, start: string) =>
      describeEventRepeat(repeat, start, words.summary, words.nth, names),
  }
}

/** The week of the month a date falls in: the 3rd Tuesday is 3. */
function nthOf(date: string): EventRepeatNth {
  const day = parseIsoDate(date)?.day ?? 1
  return Math.min(4, Math.ceil(day / 7)) as EventRepeatNth
}

function Chip({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string
  selected: boolean
  onPress: () => void
  testID?: string
}) {
  const tokens = useTokens('home')
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          borderColor: selected ? tokens.ink : tokens.hair,
          backgroundColor: selected ? tokens.surface2 : tokens.surface,
        },
      ]}
    >
      <Text style={{ color: tokens.ink }}>{label}</Text>
    </Pressable>
  )
}

function Stepper({
  value,
  label,
  min,
  max,
  onChange,
  testID,
}: {
  value: number
  label: string
  min: number
  max: number
  onChange: (value: number) => void
  testID: string
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  return (
    <View style={styles.stepper}>
      <Pressable
        testID={`${testID}-less`}
        accessibilityRole="button"
        accessibilityLabel={`${t.calendar.repeat.every} −`}
        disabled={value <= min}
        onPress={() => onChange(Math.max(min, value - 1))}
        style={[styles.step, { borderColor: tokens.hair }]}
      >
        <Text style={{ color: value <= min ? tokens.muted : tokens.ink }}>−</Text>
      </Pressable>
      <Text testID={testID} style={[styles.stepValue, { color: tokens.ink }]}>
        {label}
      </Text>
      <Pressable
        testID={`${testID}-more`}
        accessibilityRole="button"
        accessibilityLabel={`${t.calendar.repeat.every} +`}
        disabled={value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
        style={[styles.step, { borderColor: tokens.hair }]}
      >
        <Text style={{ color: value >= max ? tokens.muted : tokens.ink }}>+</Text>
      </Pressable>
    </View>
  )
}

/**
 * The editor's Repeat row (APP-330): the presets, and Custom… for every N
 * days, weeks, months or years, the weekdays, a month rule and when it ends.
 */
export function CalendarRepeatField({
  repeat,
  start,
  error,
  onChange,
}: {
  repeat: EventRepeat | null
  /** The event's first day, which presets and month rules read from. */
  start: string
  error?: string
  onChange: (repeat: EventRepeat | null) => void
}) {
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const words = t.calendar.repeat
  const { summary, names } = useRepeatSummary()
  const preset = repeatPreset(repeat, start)
  const [custom, setCustom] = useState(preset === 'custom')
  const [pickingUntil, setPickingUntil] = useState(false)
  const showCustom = Boolean(repeat) && (custom || preset === 'custom')
  const startDay = parseIsoDate(start)?.day ?? 1
  const startWeekday = isoWeekday(start)
  const next =
    repeat && parseIsoDate(start)
      ? occurrenceDates(repeat, start, start, addDays(start, 3700)).slice(0, 3)
      : []
  const patch = (changes: Partial<EventRepeat>) => {
    if (!repeat) return
    const merged = { ...repeat, ...changes }
    if (merged.unit !== 'week') delete merged.weekdays
    if (merged.unit !== 'month') delete merged.monthRule
    onChange(merged)
  }
  const presets = [
    { id: 'never' as const, label: words.never },
    ...EVENT_REPEAT_UNITS.map((unit) => ({
      id: unit,
      label: words.presets[unit],
    })),
  ]
  const monthRules: { rule: EventMonthRule; label: string }[] = [
    { rule: { day: startDay }, label: fmt(words.onDay, { day: startDay }) },
    {
      rule: { nth: nthOf(start), weekday: startWeekday },
      label: fmt(words.onNth, {
        nth: nthWord(nthOf(start), words.nth),
        weekday: names.weekday(startWeekday),
      }),
    },
    { rule: { last: true }, label: words.onLast },
  ]
  const monthRule = repeat?.monthRule ?? { day: startDay }
  const until = repeat && 'until' in repeat.ends ? repeat.ends.until : null
  const count = repeat && 'count' in repeat.ends ? repeat.ends.count : null
  return (
    <View style={styles.field} testID="calendar-repeat">
      <Text style={[styles.label, { color: tokens.muted }]}>{words.label}</Text>
      <View style={styles.chips}>
        {presets.map((option) => (
          <Chip
            key={option.id}
            testID={`calendar-repeat-${option.id}`}
            label={option.label}
            selected={!showCustom && preset === option.id}
            onPress={() => {
              setCustom(false)
              onChange(
                option.id === 'never' ? null : presetRepeat(option.id, start),
              )
            }}
          />
        ))}
        <Chip
          testID="calendar-repeat-custom"
          label={words.custom}
          selected={showCustom}
          onPress={() => {
            setCustom(true)
            if (!repeat) onChange(presetRepeat('week', start))
          }}
        />
      </View>
      {showCustom && repeat ? (
        <View
          style={[styles.custom, { borderColor: tokens.hair }]}
          testID="calendar-repeat-custom-panel"
        >
          <Text style={[styles.label, { color: tokens.muted }]}>
            {words.unit}
          </Text>
          <View style={styles.chips}>
            {EVENT_REPEAT_UNITS.map((unit) => (
              <Chip
                key={unit}
                testID={`calendar-repeat-unit-${unit}`}
                label={words.units[unit]}
                selected={repeat.unit === unit}
                onPress={() =>
                  patch({
                    unit,
                    weekdays: unit === 'week' ? [startWeekday] : undefined,
                  })
                }
              />
            ))}
          </View>
          <Text style={[styles.label, { color: tokens.muted }]}>
            {words.every}
          </Text>
          <Stepper
            testID="calendar-repeat-every"
            value={repeat.every}
            min={1}
            max={EVENT_REPEAT_EVERY_MAX}
            label={plural(locale, repeat.every, words.everyCount[repeat.unit])}
            onChange={(every) => patch({ every })}
          />
          {repeat.unit === 'week' ? (
            <>
              <Text style={[styles.label, { color: tokens.muted }]}>
                {words.on}
              </Text>
              <View style={styles.chips}>
                {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                  const days = repeat.weekdays ?? [startWeekday]
                  const selected = days.includes(day)
                  return (
                    <Chip
                      key={day}
                      testID={`calendar-repeat-weekday-${day}`}
                      label={names.weekdayShort(day)}
                      selected={selected}
                      onPress={() => {
                        const nextDays = selected
                          ? days.filter((d) => d !== day)
                          : [...days, day].sort()
                        // A weekly rule falls on at least one day.
                        if (nextDays.length) patch({ weekdays: nextDays })
                      }}
                    />
                  )
                })}
              </View>
            </>
          ) : null}
          {repeat.unit === 'month' ? (
            <>
              <Text style={[styles.label, { color: tokens.muted }]}>
                {words.on}
              </Text>
              <View style={styles.chips}>
                {monthRules.map((option) => (
                  <Chip
                    key={option.label}
                    label={option.label}
                    selected={
                      JSON.stringify(option.rule) === JSON.stringify(monthRule)
                    }
                    onPress={() => patch({ monthRule: option.rule })}
                  />
                ))}
              </View>
              {'day' in monthRule && monthRule.day > 28 ? (
                <Text style={[styles.note, { color: tokens.muted }]}>
                  {fmt(words.skipsNote, { day: monthRule.day })}
                </Text>
              ) : null}
            </>
          ) : null}
          <Text style={[styles.label, { color: tokens.muted }]}>
            {words.endsLabel}
          </Text>
          <View style={styles.chips}>
            <Chip
              testID="calendar-repeat-ends-never"
              label={words.endsNever}
              selected={'never' in repeat.ends}
              onPress={() => patch({ ends: { never: true } })}
            />
            <Chip
              testID="calendar-repeat-ends-until"
              label={words.endsOn}
              selected={until !== null}
              onPress={() =>
                patch({ ends: { until: until ?? addDays(start, 90) } })
              }
            />
            <Chip
              testID="calendar-repeat-ends-count"
              label={words.endsAfter}
              selected={count !== null}
              onPress={() => patch({ ends: { count: count ?? 10 } })}
            />
          </View>
          {until !== null ? (
            <>
              <DateTimeChip
                testID="calendar-repeat-until"
                mode="date"
                value={dayDate(until)}
                open={pickingUntil}
                onPress={() => setPickingUntil((open) => !open)}
                accessibilityLabel={words.endsOn}
              />
              {pickingUntil ? (
                <DateTimeWheel
                  mode="date"
                  value={dayDate(until)}
                  onChange={(date) =>
                    patch({ ends: { until: localIsoDate(date) } })
                  }
                  onClose={() => setPickingUntil(false)}
                />
              ) : null}
            </>
          ) : null}
          {count !== null ? (
            <Stepper
              testID="calendar-repeat-count"
              value={count}
              min={1}
              max={EVENT_REPEAT_COUNT_MAX}
              label={plural(locale, count, words.times)}
              onChange={(value) => patch({ ends: { count: value } })}
            />
          ) : null}
        </View>
      ) : null}
      {repeat ? (
        <Text
          testID="calendar-repeat-summary"
          style={[styles.note, { color: tokens.muted }]}
        >
          {summary(repeat, start)}
          {next.length
            ? ` · ${fmt(words.next, { dates: next.map(names.date).join(', ') })}`
            : ''}
        </Text>
      ) : null}
      {error ? (
        <Text style={[styles.note, { color: tokens.danger }]}>{error}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: { ...TYPE.footnoteStrong },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    minHeight: 38,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  custom: {
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    padding: 12,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  step: {
    width: 44,
    height: 38,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { ...TYPE.body, ...TABULAR, minWidth: 90, textAlign: 'center' },
  note: { ...TYPE.footnote },
})
