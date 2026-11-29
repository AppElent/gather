import type {
  CalendarEvent,
  CalendarSubscriptionStatus,
} from '@gather/core/calendar'
import {
  previewLine,
  subscribeErrorText,
  subscriptionStatusLine,
} from '@gather/core/calendar-subscriptions'
import { readCalendarRefusal } from '@gather/core/refusals'
import { useAction } from 'convex/react'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useAvailability } from '../../availability/AvailabilityProvider'
import { api } from '../../convex/api'
import { useI18n } from '../../i18n'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'

/**
 * A subscribed calendar's status under its name (APP-332): when it was last
 * updated, or that the latest refresh failed, with Retry.
 */
export function SubscriptionStatus({
  groupSlug,
  calendarId,
  status,
  timeZone,
}: {
  groupSlug: string
  calendarId: string
  status: CalendarSubscriptionStatus
  timeZone: string
}) {
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const { serviceActionsEnabled } = useAvailability()
  const refresh = useAction(api.calendarSubscriptions.refresh)
  const [retrying, setRetrying] = useState(false)
  const words = t.calendar.subscriptions
  const line = subscriptionStatusLine(words, status, {
    locale,
    timeZone,
    now: Date.now(),
  })
  return (
    <View style={styles.status}>
      <Text
        testID={`calendar-subscription-status-${calendarId}`}
        style={[TYPE.footnote, { color: line.failed ? tokens.danger : tokens.muted }]}
      >
        {status.feedHint ? `${line.text} · ${status.feedHint}` : line.text}
      </Text>
      {line.failed ? (
        <Pressable
          testID={`calendar-subscription-retry-${calendarId}`}
          accessibilityRole="button"
          disabled={!serviceActionsEnabled || retrying}
          onPress={() => {
            setRetrying(true)
            void refresh({ groupSlug, calendarId: calendarId as never })
              .catch(() => undefined)
              .finally(() => setRetrying(false))
          }}
        >
          <Text style={[TYPE.footnote, { color: tokens.accentText }]}>
            {retrying ? words.checking : words.retry}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * Subscribe to a link (APP-332): paste it, check what it holds, name it and
 * subscribe. The link goes to the server and never comes back.
 */
export function SubscribeForm({
  groupSlug,
  onSubscribed,
}: {
  groupSlug: string
  onSubscribed?: (id: string) => void
}) {
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const { serviceActionsEnabled } = useAvailability()
  const preview = useAction(api.calendarSubscriptions.preview)
  const subscribe = useAction(api.calendarSubscriptions.subscribe)
  const words = t.calendar.subscriptions
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [color, setColor] = useState<CalendarEvent['color']>('money')
  const [busy, setBusy] = useState<'check' | 'subscribe' | null>(null)
  const [found, setFound] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fail = (caught: unknown) =>
    setError(
      subscribeErrorText(
        t.calendar.errors,
        readCalendarRefusal(caught),
        t.common.errors.didNotWork,
      ),
    )

  if (!open)
    return (
      <Pressable
        testID="calendar-subscribe-open"
        accessibilityRole="button"
        disabled={!serviceActionsEnabled}
        onPress={() => setOpen(true)}
        style={[styles.box, styles.opener, { borderColor: tokens.hair }]}
      >
        <Text style={[TYPE.body, { color: tokens.accentText }]}>
          + {words.add}
        </Text>
      </Pressable>
    )

  const colors: CalendarEvent['color'][] = ['home', 'kitchen', 'money', 'tasting']
  return (
    <View
      testID="calendar-subscribe-form"
      style={[styles.box, styles.form, { borderColor: tokens.hair }]}
    >
      <Text style={[TYPE.subhead, { color: tokens.ink }]}>{words.add}</Text>
      <TextInput
        testID="calendar-subscribe-url"
        value={url}
        onChangeText={(value) => {
          setUrl(value)
          setFound(null)
          setError(null)
        }}
        accessibilityLabel={words.url}
        placeholder={words.urlPlaceholder}
        placeholderTextColor={tokens.muted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={[styles.input, { color: tokens.ink, borderColor: tokens.hair }]}
      />
      <Text style={[TYPE.footnote, { color: tokens.muted }]}>
        {words.urlHelp}
      </Text>
      <TextInput
        testID="calendar-subscribe-name"
        value={name}
        onChangeText={setName}
        accessibilityLabel={words.name}
        placeholder={words.name}
        placeholderTextColor={tokens.muted}
        maxLength={100}
        style={[styles.input, { color: tokens.ink, borderColor: tokens.hair }]}
      />
      <View style={styles.colors}>
        {colors.map((each) => (
          <Pressable
            key={each}
            accessibilityRole="radio"
            accessibilityLabel={each}
            accessibilityState={{ selected: color === each }}
            onPress={() => setColor(each)}
            style={[
              styles.color,
              { backgroundColor: tokens.tintOf(each).fill },
              color === each && [styles.chosen, { borderColor: tokens.ink }],
            ]}
          />
        ))}
      </View>
      {found ? (
        <Text
          testID="calendar-subscribe-found"
          style={[TYPE.footnote, { color: tokens.ink }]}
        >
          {found}
        </Text>
      ) : null}
      {error ? (
        <Text
          testID="calendar-subscribe-error"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="calendar-subscribe-check"
          accessibilityRole="button"
          disabled={!serviceActionsEnabled || !url.trim() || busy !== null}
          onPress={() => {
            setBusy('check')
            setError(null)
            void preview({ groupSlug, url })
              .then((result) => setFound(previewLine(words, result, locale)), fail)
              .finally(() => setBusy(null))
          }}
        >
          <Text style={[TYPE.body, { color: tokens.accentText }]}>
            {busy === 'check' ? words.checking : words.check}
          </Text>
        </Pressable>
        <Pressable
          testID="calendar-subscribe-submit"
          accessibilityRole="button"
          disabled={
            !serviceActionsEnabled || !url.trim() || !name.trim() || busy !== null
          }
          onPress={() => {
            setBusy('subscribe')
            setError(null)
            void subscribe({ groupSlug, url, name: name.trim(), color })
              .then((id) => {
                setOpen(false)
                setUrl('')
                setName('')
                setFound(null)
                onSubscribed?.(id)
              }, fail)
              .finally(() => setBusy(null))
          }}
        >
          <Text style={[TYPE.bodyStrong, { color: tokens.accentText }]}>
            {busy === 'subscribe' ? words.checking : words.subscribe}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)}>
          <Text style={[TYPE.body, { color: tokens.muted }]}>
            {t.common.actions.cancel}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  box: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    paddingHorizontal: 12,
  },
  opener: { minHeight: 48, justifyContent: 'center' },
  form: { paddingVertical: 12, gap: 8 },
  input: {
    ...TYPE.body,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.thumb,
    paddingHorizontal: 10,
  },
  colors: { flexDirection: 'row', gap: 8 },
  color: { width: 24, height: 24, borderRadius: 12 },
  chosen: { borderWidth: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 18, minHeight: 44 },
})
