/**
 * The notice over a grocery list (APP-1255), in the offline fallback's notice
 * pattern: "Offline · 2 changes waiting" without signal, and once the signal
 * is back, what the server did not apply ("1 change not applied: melk was
 * removed") until it is dismissed. Nothing when there is neither. The
 * offline line waits a moment (`OFFLINE_BANNER_DELAY_MS`), so a short
 * reconnect does not flash it (APP-2128).
 */
import { useIsFocused } from 'expo-router'
import { useEffect } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, type Messages, plural, useI18n } from '../../../i18n'
import { UI_ICONS } from '../../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { type DroppedChange, useGroceryOffline } from './grocery-offline-context'
import { changesOf } from './grocery-outbox'

/** "Offline", or "Offline · N changes waiting". */
export function offlineBanner(t: Messages, locale: string, waiting: number) {
  const words = t.tasks.grocery.offline.banner
  return waiting === 0 ? words.zero : plural(locale, waiting, words)
}

/** "1 change not applied: melk was removed", one reason per change. */
export function notAppliedText(
  t: Messages,
  locale: string,
  dropped: readonly DroppedChange[],
) {
  const words = t.tasks.grocery.offline
  const reasons = [
    ...new Set(
      dropped.map((each) => fmt(words.reason[each.reason], { name: each.title })),
    ),
  ]
  return `${plural(locale, dropped.length, words.notApplied)}: ${reasons.join(', ')}`
}

export function GroceryOfflineNoticeView({
  offline,
  waiting,
  dropped,
  onDismiss,
}: {
  offline: boolean
  waiting: number
  dropped: readonly DroppedChange[]
  onDismiss: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  if (!offline && dropped.length === 0) return null
  return (
    <View style={styles.stack}>
      {offline ? (
        <View
          testID="grocery-offline-banner"
          accessibilityLiveRegion="polite"
          style={[styles.notice, { backgroundColor: tokens.surface2 }]}
        >
          <UI_ICONS.CloudOff
            size={16}
            color={tokens.muted}
            strokeWidth={2}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[TYPE.footnote, styles.text, { color: tokens.ink }]}>
            {offlineBanner(t, locale, waiting)}
          </Text>
        </View>
      ) : null}
      {dropped.length > 0 ? (
        <View
          testID="grocery-offline-dropped"
          accessibilityRole="alert"
          style={[styles.notice, { backgroundColor: tokens.surface2 }]}
        >
          <Text style={[TYPE.footnote, styles.text, { color: tokens.ink }]}>
            {notAppliedText(t, locale, dropped)}
          </Text>
          <Pressable
            testID="grocery-offline-dismiss"
            accessibilityRole="button"
            accessibilityLabel={t.tasks.grocery.offline.dismiss}
            hitSlop={12}
            onPress={onDismiss}
          >
            <UI_ICONS.X size={16} color={tokens.muted} strokeWidth={2.2} />
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

/**
 * The notice for the running app: the provider's state, this Group's count.
 * Refusals it shows on a focused screen count as seen, so the notice over
 * other screens (`GroceryDroppedNotice`) leaves them to it (APP-2128).
 */
export function GroceryOfflineNotice() {
  const offline = useGroceryOffline()
  const { group } = useGroup()
  const focused = useIsFocused()
  const { dropped, seeDropped } = offline
  useEffect(() => {
    if (focused && dropped.length > 0) seeDropped()
  }, [focused, dropped, seeDropped])
  return (
    <GroceryOfflineNoticeView
      offline={offline.offline}
      waiting={changesOf(offline.changes, group._id).length}
      dropped={offline.dropped}
      onDismiss={offline.dismissDropped}
    />
  )
}

const styles = StyleSheet.create({
  stack: { gap: SPACE[2] },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    borderRadius: RADIUS.card,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  text: { flex: 1 },
})
