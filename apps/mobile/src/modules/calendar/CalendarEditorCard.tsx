import {
  CALENDAR_VALIDATION_KEYS,
  type CalendarColor,
  type CalendarFieldErrors,
  type CalendarPerson,
} from '@gather/core/calendar'
import {
  addDays,
  daysBetween,
  localIsoDate,
  minutesToClock,
} from '@gather/core/civil-date'
import { useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { DateTimeChip, DateTimeWheel } from '../../components/DateTimeField'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'
import { CalendarRepeatField } from './CalendarRepeatField'
import type { CalendarDraft, DraftValue } from './calendarDraft'

/** The draft stores an ISO day; the picker wants a Date. Noon dodges DST edges. */
function dayDate(iso: string) {
  const date = new Date(`${iso}T12:00`)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

/** The draft stores minutes since midnight; the picker wants a Date that day. */
function timeDate(iso: string, minutes: number) {
  const date = dayDate(iso)
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return date
}

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes()

/** A timed event with no time yet starts at nine and lasts an hour. */
const DEFAULT_START = 9 * 60
const DEFAULT_LENGTH = 60
const LAST_MINUTE = 24 * 60 - 1

export interface CalendarEditorProps {
  draft: CalendarDraft
  people: CalendarPerson[]
  calendars: { id: string; name: string; color?: CalendarColor }[]
  errors: CalendarFieldErrors
  onChange: (
    field: keyof CalendarDraft['values'],
    value: DraftValue,
  ) => void
  onSave: () => void
  onClose: () => void
  onExpand?: () => void
  onDuplicate?: () => void
  onDelete?: () => void
  onCreateCalendar?: () => void
  saving?: boolean
  overlay?: boolean
  full?: boolean
}

function Field({
  label,
  error,
  children,
}: {
  label: string
  error?: string
  children: React.ReactNode
}) {
  const tokens = useTokens('home')
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: tokens.muted }]}>{label}</Text>
      {children}
      {error ? (
        <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text>
      ) : null}
    </View>
  )
}

export function CalendarEditorCard({
  draft,
  people,
  calendars,
  errors,
  onChange,
  onSave,
  onClose,
  onExpand,
  onDuplicate,
  onDelete,
  onCreateCalendar,
  saving,
  overlay = true,
  full = false,
}: CalendarEditorProps) {
  const { t, locale } = useI18n()
  // Inside a tab this includes the tab bar (`TabSafeArea`), which is drawn
  // over the bottom of the screen the card is pinned to.
  const insets = useSafeAreaInsets()
  const [picking, setPicking] = useState<
    'date' | 'start' | 'endDate' | 'end' | null
  >(null)
  const toggle = (which: 'date' | 'start' | 'endDate' | 'end') =>
    setPicking((current) => (current === which ? null : which))
  const startDate = timeDate(
    draft.values.date,
    draft.values.startMinutes ?? DEFAULT_START,
  )
  const endDay = draft.values.endDate ?? draft.values.date
  const multiDay = endDay !== draft.values.date
  const endDate = timeDate(
    endDay,
    draft.values.endMinutes ??
      (draft.values.startMinutes ?? DEFAULT_START) + DEFAULT_LENGTH,
  )
  const tokens = useTokens('home')
  // Where the end goes wrong, the Ends row says so (APP-331).
  const endError =
    errors.endDate ?? (errors.time === 'endBeforeStart' ? errors.time : undefined)
  const startMinutes = draft.values.startMinutes ?? DEFAULT_START
  const fixed = draft.values.allDay
    ? { endDate: null, endMinutes: null }
    : startMinutes + DEFAULT_LENGTH < 1440
      ? { endDate: null, endMinutes: startMinutes + DEFAULT_LENGTH }
      : {
          endDate: addDays(draft.values.date, 1),
          endMinutes: startMinutes + DEFAULT_LENGTH - 1440,
        }
  const fixLabel = [
    dayDate(fixed.endDate ?? draft.values.date).toLocaleDateString(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }),
    fixed.endMinutes === null ? null : minutesToClock(fixed.endMinutes),
  ]
    .filter(Boolean)
    .join(' · ')
  const fixEnd = () => {
    onChange('endDate', fixed.endDate)
    if (fixed.endMinutes !== null) onChange('endMinutes', fixed.endMinutes)
  }
  const errorText = (key?: string) =>
    key
      ? t.calendar.validation[key as keyof typeof t.calendar.validation]
      : undefined
  const validationKey = CALENDAR_VALIDATION_KEYS.find(
    (key) => key === draft.error,
  )
  const draftError = !draft.error
    ? null
    : validationKey
      ? t.calendar.validation[validationKey]
      : draft.error === 'conflict'
        ? t.calendar.errors.conflict
        : draft.error === 'deleted'
          ? t.calendar.errors.deleted
          : draft.error === 'read-only'
            ? t.calendar.errors.readOnly
            : draft.error === 'storage'
            ? t.calendar.errors.storage
            : draft.error === 'offline'
              ? t.calendar.errors.offline
              : t.calendar.errors.save
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={overlay ? styles.overlay : undefined}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: tokens.surface, borderColor: tokens.hair },
          overlay && { paddingBottom: insets.bottom + 12 },
        ]}
        testID="calendar-editor-card"
      >
        <View style={styles.heading}>
          <Text style={[styles.headingText, { color: tokens.ink }]}>
            {draft.mode === 'edit' ? t.calendar.edit : t.calendar.newEvent}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t.calendar.close}
            hitSlop={12}
          >
            <UI_ICONS.X size={22} color={tokens.muted} strokeWidth={2} />
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.body}
        >
          {/* Locked while it saves; `calendarDraft.ts` refuses changes too. */}
          <View
            pointerEvents={saving ? 'none' : 'auto'}
            style={[styles.fields, saving && styles.locked]}
          >
          <Field label={t.calendar.title} error={errorText(errors.title)}>
            <TextInput
              editable={!saving}
              testID="calendar-title"
              // Not in the sheet: focusing while the native sheet presents
              // leaves it blank, and All details arrives there with a title.
              autoFocus={draft.mode === 'create' && !full}
              value={draft.values.title}
              onChangeText={(value) => onChange('title', value)}
              placeholder={t.calendar.titlePlaceholder}
              placeholderTextColor={tokens.muted}
              style={[
                styles.input,
                { color: tokens.ink, borderColor: tokens.hair },
              ]}
              returnKeyType="done"
              onSubmitEditing={onSave}
            />
          </Field>
          <View style={styles.switchRow}>
            <Text style={[styles.label, { color: tokens.muted }]}>
              {t.calendar.allDay}
            </Text>
            <Switch
              value={draft.values.allDay}
              onValueChange={(value) => onChange('allDay', value)}
            />
          </View>
          {/* Starts and Ends (APP-331): dates, and times unless all day. */}
          <Field
            label={t.calendar.starts}
            error={errorText(
              errors.date ??
                (errors.time === 'endBeforeStart' ? undefined : errors.time),
            )}
          >
            <View style={styles.timeRow}>
              <DateTimeChip
                testID="calendar-date"
                mode="date"
                value={dayDate(draft.values.date)}
                open={picking === 'date'}
                onPress={() => toggle('date')}
                accessibilityLabel={t.calendar.starts}
              />
              {!draft.values.allDay ? (
                <DateTimeChip
                  testID="calendar-start"
                  mode="time"
                  value={startDate}
                  open={picking === 'start'}
                  onPress={() => toggle('start')}
                  accessibilityLabel={t.calendar.startTime}
                />
              ) : null}
            </View>
            {picking === 'date' ? (
              <DateTimeWheel
                mode="date"
                value={dayDate(draft.values.date)}
                onChange={(next) => {
                  const date = localIsoDate(next)
                  onChange('date', date)
                  // Moving the start moves the end with it: same length.
                  if (draft.values.endDate)
                    onChange(
                      'endDate',
                      addDays(date, daysBetween(draft.values.date, draft.values.endDate)),
                    )
                }}
                onClose={() => setPicking(null)}
              />
            ) : null}
            {picking === 'start' ? (
              <DateTimeWheel
                mode="time"
                value={startDate}
                onChange={(next) => {
                  const start = minutesOf(next)
                  onChange('startMinutes', start)
                  const end = draft.values.endMinutes
                  // On one day, moving the start past the end keeps an hour
                  // rather than leaving an end that comes first.
                  if (!multiDay && (end == null || end <= start)) {
                    onChange(
                      'endMinutes',
                      Math.min(start + DEFAULT_LENGTH, LAST_MINUTE),
                    )
                  }
                }}
                onClose={() => setPicking(null)}
              />
            ) : null}
          </Field>
          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.muted }]}>
              {t.calendar.ends}
            </Text>
            <View style={styles.timeRow}>
              <DateTimeChip
                testID="calendar-end-date"
                mode="date"
                value={dayDate(endDay)}
                open={picking === 'endDate'}
                onPress={() => toggle('endDate')}
                accessibilityLabel={t.calendar.ends}
              />
              {!draft.values.allDay ? (
                <DateTimeChip
                  testID="calendar-end"
                  mode="time"
                  value={endDate}
                  open={picking === 'end'}
                  onPress={() => toggle('end')}
                  accessibilityLabel={t.calendar.endTime}
                />
              ) : null}
            </View>
            {picking === 'endDate' ? (
              <DateTimeWheel
                mode="date"
                value={dayDate(endDay)}
                onChange={(next) => {
                  const date = localIsoDate(next)
                  onChange('endDate', date === draft.values.date ? null : date)
                }}
                onClose={() => setPicking(null)}
              />
            ) : null}
            {picking === 'end' ? (
              <DateTimeWheel
                mode="time"
                value={endDate}
                onChange={(next) => onChange('endMinutes', minutesOf(next))}
                onClose={() => setPicking(null)}
              />
            ) : null}
            {endError ? (
              <>
                <Text
                  testID="calendar-end-error"
                  style={[styles.error, { color: tokens.danger }]}
                >
                  {errorText(endError)}
                </Text>
                {endError === 'endBeforeStart' ? (
                  <Pressable
                    testID="calendar-fix-end"
                    accessibilityRole="button"
                    onPress={fixEnd}
                    style={styles.fix}
                  >
                    <Text style={{ color: tokens.accentText }}>
                      {fmt(t.calendar.fixEnd, { date: fixLabel })}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
            {!draft.values.allDay ? (
              <Text style={[styles.helper, { color: tokens.muted }]}>
                {t.calendar.overnightNote}
              </Text>
            ) : null}
          </View>
          <CalendarRepeatField
            repeat={draft.values.repeat}
            start={draft.values.date}
            error={errorText(errors.repeat)}
            onChange={(repeat) => onChange('repeat', repeat)}
          />
          <Field label={t.calendar.who} error={errorText(errors.assigneeIds)}>
            <View style={styles.chips}>
              {people.map((person) => {
                const selected = draft.values.assigneeIds.includes(person.id)
                const next = selected
                  ? draft.values.assigneeIds.filter((id) => id !== person.id)
                  : [...draft.values.assigneeIds, person.id]
                return (
                  <Pressable
                    key={person.id}
                    onPress={() => onChange('assigneeIds', next)}
                    style={[
                      styles.chip,
                      {
                        borderColor: selected ? tokens.ink : tokens.hair,
                        backgroundColor: selected
                          ? tokens.surface2
                          : tokens.surface,
                      },
                    ]}
                  >
                    <Text style={{ color: tokens.ink }}>{person.name}</Text>
                  </Pressable>
                )
              })}
            </View>
            <Text style={[styles.helper, { color: tokens.muted }]}>
              {draft.values.assigneeIds.length === 0
                ? t.calendar.unassigned
                : ''}
            </Text>
          </Field>
          <Field
            label={t.calendar.calendar}
            error={errorText(errors.calendarId)}
          >
            <View style={styles.chips}>
              {calendars.map((calendar) => (
                <Pressable
                  key={calendar.id}
                  onPress={() => onChange('calendarId', calendar.id)}
                  style={[
                    styles.chip,
                    {
                      borderColor:
                        calendar.id === draft.values.calendarId
                          ? tokens.ink
                          : tokens.hair,
                    },
                  ]}
                >
                  <Text style={{ color: tokens.ink }}>{calendar.name}</Text>
                </Pressable>
              ))}
            </View>
            {calendars.length === 0 && onCreateCalendar ? (
              <Pressable
                testID="calendar-add-calendar"
                onPress={onCreateCalendar}
                style={styles.addCalendar}
              >
                <Text style={{ color: tokens.accentText }}>
                  {t.calendar.addCalendar}
                </Text>
              </Pressable>
            ) : null}
          </Field>
          {full ? (
            <>
              <Field
                label={t.calendar.location}
                error={errorText(errors.location)}
              >
                <TextInput
                  editable={!saving}
                  value={draft.values.location ?? ''}
                  onChangeText={(value) => onChange('location', value)}
                  placeholder={t.calendar.locationPlaceholder}
                  placeholderTextColor={tokens.muted}
                  style={[
                    styles.input,
                    { color: tokens.ink, borderColor: tokens.hair },
                  ]}
                />
              </Field>
              <Field label={t.calendar.notes} error={errorText(errors.notes)}>
                <TextInput
                  editable={!saving}
                  multiline
                  value={draft.values.notes ?? ''}
                  onChangeText={(value) => onChange('notes', value)}
                  placeholder={t.calendar.notesPlaceholder}
                  placeholderTextColor={tokens.muted}
                  style={[
                    styles.input,
                    styles.notes,
                    { color: tokens.ink, borderColor: tokens.hair },
                  ]}
                />
              </Field>
            </>
          ) : null}
          {onExpand ? (
            <Pressable
              testID="calendar-expand"
              onPress={onExpand}
              style={styles.more}
            >
              <Text style={{ color: tokens.accentText }}>{t.calendar.expand}</Text>
            </Pressable>
          ) : null}
          </View>
        </ScrollView>
        {draftError ? (
          <Text style={[styles.error, { color: tokens.danger }]}>
            {draftError}
          </Text>
        ) : null}
        <View style={styles.footer}>
          <Pressable onPress={onClose} style={styles.footerButton}>
            <Text style={{ color: tokens.muted }}>{t.calendar.close}</Text>
          </Pressable>
          <Pressable
            testID="calendar-save"
            disabled={saving || Boolean(endError)}
            accessibilityState={{ disabled: saving || Boolean(endError) }}
            onPress={onSave}
            style={[
              styles.save,
              { backgroundColor: tokens.accent },
              endError && styles.locked,
            ]}
          >
            <Text style={{ color: tokens.onAccent }}>
              {saving ? '...' : '✓'} {t.calendar.save}
            </Text>
          </Pressable>
        </View>
        {draft.mode === 'edit' ? (
          <View style={styles.secondary}>
            <Pressable disabled={saving} onPress={onDuplicate}>
              <Text style={{ color: tokens.accentText }}>
                {t.calendar.duplicate}
              </Text>
            </Pressable>
            <Pressable disabled={saving} onPress={onDelete}>
              <Text style={{ color: tokens.danger }}>
                {t.calendar.deleteEvent}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    backgroundColor: '#00000030',
    zIndex: 10,
  },
  card: {
    maxHeight: '88%',
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headingText: { ...TYPE.title2 },
  body: { paddingVertical: 12 },
  fields: { gap: 12 },
  locked: { opacity: 0.6 },
  field: { gap: 5 },
  label: { ...TYPE.footnoteStrong },
  input: {
    ...TYPE.body,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
  },
  notes: { minHeight: 96, textAlignVertical: 'top' },
  error: { ...TYPE.footnote },
  switchRow: {
    minHeight: 44,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    minHeight: 38,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  helper: { ...TYPE.footnote },
  fix: { minHeight: 44, justifyContent: 'center' },
  more: { paddingVertical: 8 },
  addCalendar: { minHeight: 44, justifyContent: 'center' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  footerButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  save: {
    minHeight: 44,
    borderRadius: RADIUS.pill,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
  },
})
