import { useAuth } from '@clerk/expo'
import { normalizeCalendarEvent } from '@gather/core/calendar'
import { minutesToClock } from '@gather/core/civil-date'
import {
  type EventReminderSetting,
  reminderChoiceLabel,
} from '@gather/core/event-reminders'
import { useMutation } from 'convex/react'
import { Stack } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { onSheetsClosing } from '../../components/openSheets'
import { api, type Id } from '../../convex/api'
import { usePaginatedQuery, useQuery } from '../../convex/queries'
import { EventReminderSheet } from '../../features/notifications/event-reminder-sheet'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { useRecordRecent } from '../../search/recentRecordsStore'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'
import { draftKey, keepDraft, keptDraft } from '../../ui/composer-drafts'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'
import { CalendarEditor } from './CalendarEditor'
import { useRepeatSummary } from './CalendarRepeatField'
import { isDraftDirty } from './calendarDraft'
import { useCalendarEditor } from './useCalendarEditor'

function time(value?: number) {
  return value === undefined ? null : minutesToClock(value)
}

export function CalendarEventScreen({
  eventId,
  occurrenceDate,
}: {
  eventId: string
  /** One occurrence of a series, by the date it fell on. */
  occurrenceDate?: string
}) {
  const { group } = useGroup()
  const { userId } = useAuth()
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const event = useQuery(api.calendar.getCalendarEvent, {
    groupSlug: group.slug,
    id: eventId as Id<'calendarEvents'>,
    ...(occurrenceDate ? { occurrenceDate } : {}),
  })
  const calendars = usePaginatedQuery(
    api.calendar.listCalendars,
    { groupSlug: group.slug },
    { initialNumItems: 100 },
  )
  const members = useQuery(api.groups.members, { slug: group.slug })
  // The caller's own reminder (APP-333): theirs only, set on any event.
  const reminder = useQuery(api.calendar.reminder, {
    groupSlug: group.slug,
    eventId: eventId as Id<'calendarEvents'>,
  })
  const setReminder = useMutation(
    api.calendar.setReminder,
  ).withOptimisticUpdate((store, args) => {
    const query = { groupSlug: args.groupSlug, eventId: args.eventId }
    const current = store.getQuery(api.calendar.reminder, query)
    if (current)
      store.setQuery(api.calendar.reminder, query, {
        ...current,
        setting: args.minutes,
      })
  })
  const [choosingReminder, setChoosingReminder] = useState(false)
  const [editing, setEditing] = useState(false)
  const controller = useCalendarEditor()
  const { summary } = useRepeatSummary()
  // A share closed the editor (APP-622): which draft it was on, so Edit comes
  // back on that one, a copy included. The draft itself is the editor's own.
  const keptKey = draftKey(userId, group._id, `calendar:event:${eventId}`)
  const onScreen = useRef(editing ? controller.draft : null)
  onScreen.current = editing ? controller.draft : null
  useEffect(
    () =>
      onSheetsClosing(() => {
        const draft = onScreen.current
        if (draft && isDraftDirty(draft)) keepDraft(keptKey, draft.draftId)
      }),
    [keptKey],
  )
  useRecordRecent(
    event && event !== null
      ? {
          id: event._id,
          type: 'calendarEvent',
          title: event.title,
          detail: event.date,
        }
      : null,
  )

  if (event === undefined)
    return <View style={{ flex: 1, backgroundColor: tokens.ground }} />
  if (event === null)
    return (
      <>
        <Stack.Screen
          options={{ headerShown: true, title: t.modules.byId.calendar.label }}
        />
        <View style={[styles.center, { backgroundColor: tokens.ground }]}>
          <Text style={{ color: tokens.muted }}>{t.search.noResults}</Text>
        </View>
      </>
    )

  const reminderWords = t.notifications.eventReminders
  const start = time(event.startMinutes)
  const end = time(event.endMinutes)
  const model = normalizeCalendarEvent({
    ...event,
    id: event._id,
    assigneeIds: event.assigneeIds,
    location: event.location,
    notes: event.notes,
    revision: event.revision,
    endDate: event.endDate,
    repeat: event.repeat,
  })
  const day = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  // A multi-day event runs from its first day to its last (APP-331).
  const when = event.endDate
    ? `${day(event.date)} – ${day(event.endDate)}`
    : day(event.date)
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: event.title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: tokens.ink }]}
        >
          {event.title}
        </Text>
        {event.readOnly ? (
          <View
            testID="calendar-event-read-only"
            style={[
              styles.readOnly,
              { backgroundColor: tokens.tintOf('home').wash },
            ]}
          >
            <Text style={[styles.value, { color: tokens.ink }]}>
              {fmt(t.calendar.subscriptions.source, {
                calendar: event.calendarName,
              })}
            </Text>
          </View>
        ) : (
        <Pressable
          testID="calendar-event-edit"
          onPress={() => {
            const kept = keptDraft<string>(keptKey)
            keepDraft(keptKey, undefined)
            const draft = controller.draft
            if (kept === undefined || draft?.draftId !== kept)
              controller.openEdit(model)
            // One whose save failed since is still shown, with why.
            else if (draft.status === 'dismissed') controller.resume()
            setEditing(true)
          }}
          style={[styles.edit, { borderColor: tokens.hair }]}
        >
          <Text style={{ color: tokens.accentText }}>
            {t.common.actions.edit}
          </Text>
        </Pressable>
        )}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.surface, borderColor: tokens.hair },
          ]}
        >
          <Text style={[styles.label, { color: tokens.muted }]}>
            {event.calendarName}
          </Text>
          <Text style={[styles.value, { color: tokens.ink }]}>{when}</Text>
          <Text style={[styles.value, { color: tokens.ink }]}>
            {event.allDay
              ? t.calendar.allDay
              : start && end
                ? `${start}–${end}`
                : t.calendar.time}
          </Text>
          {event.repeat ? (
            <Text
              testID="calendar-event-repeat"
              style={[styles.value, { color: tokens.ink }]}
            >
              ↻ {summary(event.repeat, event.date)}
            </Text>
          ) : null}
          <Text style={[styles.value, { color: tokens.ink }]}>
            {event.assigneeIds.length
              ? event.assigneeIds
                  .map(
                    (id) =>
                      members?.find((member) => member.userId === id)?.name ??
                      t.calendar.formerMember,
                  )
                  .join(', ')
              : t.calendar.unassigned}
          </Text>
          {event.location ? (
            <Text style={[styles.value, { color: tokens.ink }]}>
              {event.location}
            </Text>
          ) : null}
          {event.notes ? (
            <Text style={[styles.value, { color: tokens.ink }]}>
              {event.notes}
            </Text>
          ) : null}
        </View>
        {reminder ? (
          <View style={styles.section}>
            <SectionLabel>{reminderWords.forYou}</SectionLabel>
            <InsetList>
              <InsetRow
                testID="calendar-event-reminder"
                title={reminderWords.reminder}
                trailing={
                  <Text style={{ color: tokens.muted }}>
                    {reminderChoiceLabel(
                      shownReminder(reminder, event.allDay),
                      event.allDay,
                      reminderWords.choices,
                    )}
                  </Text>
                }
                chevron
                onPress={() => setChoosingReminder(true)}
              />
            </InsetList>
            <Text style={[styles.label, { color: tokens.muted }]}>
              {reminderWords.onlyYou}
            </Text>
          </View>
        ) : null}
      </ScrollView>
      {choosingReminder && reminder ? (
        <EventReminderSheet
          allDay={event.allDay}
          selected={shownReminder(reminder, event.allDay)}
          personDefault={
            event.allDay || !reminder.assigned ? undefined : reminder.personDefault
          }
          footnote={reminderWords.onlyYou}
          onClose={() => setChoosingReminder(false)}
          onChoose={(choice) => {
            // A real default chosen again is no choice: it follows the
            // default. Anyone else's choice is kept as made: somebody on one
            // occurrence only is reminded by default, and an all-day series
            // can have a timed occurrence, so "Off" there is kept too.
            const isDefault =
              !event.allDay &&
              reminder.assigned &&
              choice === reminder.personDefault
            const minutes = isDefault ? null : choice
            setReminder({
              groupSlug: group.slug,
              eventId: event._id,
              minutes,
            }).catch(() => showAlert(reminderWords.failed))
          }}
        />
      ) : null}
      {editing && controller.draft ? (
        <CalendarEditor
          controller={controller}
          people={(members ?? []).map((member) => ({
            id: member.userId,
            name: member.name,
          }))}
          calendars={calendars.results
            .filter((calendar) => !calendar.subscription)
            .map((calendar) => ({ id: calendar._id, name: calendar.name }))}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  )
}

/**
 * What the Reminder row shows: the person's choice, else what they get
 * without one: their default on a timed event they are on, none otherwise.
 */
function shownReminder(
  reminder: {
    setting: EventReminderSetting | null
    personDefault: EventReminderSetting
    assigned: boolean
  },
  allDay: boolean,
): EventReminderSetting {
  return (
    reminder.setting ??
    (allDay || !reminder.assigned ? 'off' : reminder.personDefault)
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 14 },
  title: { ...TYPE.title2, letterSpacing: -0.6 },
  card: {
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    padding: 14,
  },
  readOnly: {
    borderRadius: RADIUS.card,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  edit: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: { ...TYPE.footnote },
  section: { gap: 7 },
  value: { ...TYPE.body },
})
