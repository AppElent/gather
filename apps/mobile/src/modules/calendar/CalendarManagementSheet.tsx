import type {
  CalendarEvent,
  CalendarSubscriptionStatus,
} from '@gather/core/calendar'
import { useMutation } from 'convex/react'
import { useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useAvailability } from '../../availability/AvailabilityProvider'
import { NativeSheet } from '../../components/NativeSheet'
import { api } from '../../convex/api'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { fmt, useI18n } from '../../i18n'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'
import { useSheetDraft } from '../../ui/sheet-drafts'
import { SubscribeForm, SubscriptionStatus } from './CalendarSubscriptions'

type ManagedCalendar = {
  id: string
  name: string
  color?: CalendarEvent['color']
  subscription?: CalendarSubscriptionStatus
}

export function CalendarManagementSheet({
  groupSlug,
  timeZone,
  calendars,
  hiddenCalendarIds,
  onVisibility,
  onCreated,
  onClose,
}: {
  groupSlug: string
  /** The Group's zone, for when a subscription was last updated. */
  timeZone: string
  calendars: ManagedCalendar[]
  hiddenCalendarIds: readonly string[]
  onVisibility: (id: string, visible: boolean) => void
  onCreated?: (id: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const tokens = useTokens('home')
  const { serviceActionsEnabled } = useAvailability()
  const add = useMutation(api.calendar.addCalendar)
  const update = useMutation(api.calendar.updateCalendar)
  const remove = useMutation(api.calendar.removeCalendar)
  // A share keeps the new calendar's name (APP-622).
  const draft = useSheetDraft<{ name: string }>('calendar:new-calendar')
  const [name, setName] = useState(draft.kept?.name ?? '')
  const [adding, setAdding] = useState(false)
  draft.track({ name }, { holding: adding })
  const colors: CalendarEvent['color'][] = [
    'home',
    'kitchen',
    'money',
    'tasting',
  ]
  const own = calendars.filter((calendar) => !calendar.subscription)
  const subscriptions = calendars.filter((calendar) => calendar.subscription)
  const renderRow = (calendar: ManagedCalendar) => {
          const visible = !hiddenCalendarIds.includes(calendar.id)
          return (
            <View
              key={calendar.id}
              style={[styles.row, { borderColor: tokens.hair }]}
            >
              <Pressable
                disabled={!serviceActionsEnabled}
                onPress={() => onVisibility(calendar.id, !visible)}
              >
                <Text
                  style={{ color: visible ? tokens.ink : tokens.muted }}
                >
                  {visible ? '✓' : '○'}
                </Text>
              </Pressable>
              <View
                style={[
                  styles.swatch,
                  {
                    backgroundColor: tokens.tintOf(calendar.color ?? 'home').fill,
                  },
                ]}
              />
              <View style={styles.name}>
                <Text style={[TYPE.subhead, { color: tokens.ink }]}>
                  {calendar.name}
                </Text>
                {calendar.subscription ? (
                  <SubscriptionStatus
                    groupSlug={groupSlug}
                    calendarId={calendar.id}
                    status={calendar.subscription}
                    timeZone={timeZone}
                  />
                ) : null}
              </View>
              <View style={styles.colorChoices}>
                {colors.map((color) => (
                  <Pressable
                    key={color}
                    accessibilityLabel={color}
                    onPress={() => {
                      if (serviceActionsEnabled)
                        void update({
                          groupSlug,
                          id: calendar.id as never,
                          color,
                        })
                    }}
                    style={[
                      styles.color,
                      { backgroundColor: tokens.tintOf(color).fill },
                      calendar.color === color && [
                        styles.chosen,
                        { borderColor: tokens.ink },
                      ],
                    ]}
                  />
                ))}
              </View>
              <Pressable
                disabled={!serviceActionsEnabled}
                onPress={() =>
                  confirmDestructive({
                    title: fmt(t.calendar.confirmDelete, {
                      title: calendar.name,
                    }),
                    message: calendar.subscription
                      ? t.calendar.subscriptions.removeBody
                      : t.calendar.deleteCalendarBody,
                    confirm: t.common.actions.delete,
                    cancel: t.common.actions.cancel,
                    onConfirm: () =>
                      void remove({ groupSlug, id: calendar.id as never }),
                  })
                }
              >
                <Text style={{ color: tokens.danger }}>×</Text>
              </Pressable>
            </View>
          )
  }
  return (
    <NativeSheet title={t.calendar.calendars} onClose={onClose} maxHeight={0.8}>
      <ScrollView contentContainerStyle={styles.content}>
        {own.map(renderRow)}
        <View style={[styles.add, { borderColor: tokens.hair }]}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={t.calendar.addCalendar}
            placeholderTextColor={tokens.muted}
            style={[styles.input, { color: tokens.ink }]}
          />
          <Pressable
            disabled={!serviceActionsEnabled || !name.trim() || adding}
            onPress={() => {
              setAdding(true)
              void add({ groupSlug, name: name.trim() })
                .then(
                  (id) => {
                    onCreated?.(id)
                    setName('')
                  },
                  (caught) => {
                    draft.failed()
                    throw caught
                  },
                )
                .finally(() => setAdding(false))
            }}
          >
            <Text style={{ color: tokens.accentText }}>
              {t.calendar.addCalendar}
            </Text>
          </Pressable>
        </View>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: tokens.muted }]}
        >
          {t.calendar.subscriptions.heading}
        </Text>
        {subscriptions.map(renderRow)}
        <SubscribeForm groupSlug={groupSlug} />
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  content: { gap: 10 },
  row: {
    minHeight: 58,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  swatch: { width: 10, height: 10, borderRadius: 5 },
  name: { flex: 1, paddingVertical: 8, gap: 2 },
  heading: { ...TYPE.footnoteStrong, marginTop: 12, textTransform: 'uppercase' },
  colorChoices: { flexDirection: 'row', gap: 4 },
  color: { width: 18, height: 18, borderRadius: 9 },
  chosen: { borderWidth: 2 },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    paddingHorizontal: 12,
  },
  input: { ...TYPE.body, flex: 1, minHeight: 48 },
})
