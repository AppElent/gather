/**
 * Where you are signed in, and how to stop being signed in there.
 *
 * The session you are holding is in the list and is not revocable from itself:
 * that is what Sign out already is, and a Sign out button next to This device
 * that did the same thing by a different route would be two answers to one
 * question.
 *
 * Revoking is permanent and asks first, naming the device
 * (`apps/mobile/DESIGN_SYSTEM.md`). The list is Clerk's and is fetched rather
 * than subscribed to, so it reloads after a revoke instead of hoping.
 *
 * Gather TVs signed in to the account follow in their own card (APP-1006).
 */
import { useSession, useUser } from '@clerk/expo'
import { useMutation } from 'convex/react'
import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { readThrown } from '../../../../../src/auth/clerkErrors'
import { AuthError } from '../../../../../src/components/AuthError'
import { SettingsCard } from '../../../../../src/components/SettingsCard'
import { api } from '../../../../../src/convex/api'
import { SignedInTvsCard } from '../../../../../src/features/account/tvs/signed-in-tvs-card'
import { confirmDestructive } from '../../../../../src/feedback/confirmDestructive'
import { fmt, useI18n } from '../../../../../src/i18n'
import { TYPE, useTokens } from '../../../../../src/theme/tokens'

interface Row {
  id: string
  device: string
  where: string | null
  lastActive: Date
  current: boolean
  revoke: () => Promise<unknown>
}

export default function Devices() {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const { user } = useUser()
  const { session } = useSession()
  const insets = useSafeAreaInsets()

  // A revoked session's phone stops getting this account's notifications.
  const forgetEnded = useMutation(api.notifications.forgetEndedSessions)

  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Loads the list; resolves to the active session ids, or null on failure. */
  const load = useCallback(async (): Promise<string[] | null> => {
    if (!user) return null
    try {
      const sessions = await user.getSessions()
      setRows(
        sessions.map((s) => ({
          id: s.id,
          device:
            [s.latestActivity?.browserName, s.latestActivity?.deviceType]
              .filter(Boolean)
              .join(' · ') || t.account.sessions.unknownDevice,
          where:
            [s.latestActivity?.city, s.latestActivity?.country]
              .filter(Boolean)
              .join(', ') || null,
          lastActive: s.lastActiveAt,
          current: s.id === session?.id,
          revoke: () => s.revoke(),
        })),
      )
      return sessions.map((s) => s.id)
    } catch (cause) {
      setError(readThrown(cause, t))
      return null
    }
  }, [user, session?.id, t])

  useEffect(() => {
    void load()
  }, [load])

  function confirmRevoke(row: Row) {
    confirmDestructive({
      title: fmt(t.account.sessions.revokeTitle, { device: row.device }),
      message: t.account.sessions.revokeBody,
      confirm: t.account.sessions.signOutOf,
      cancel: t.common.actions.cancel,
      onConfirm: () => {
        void (async () => {
          try {
            await row.revoke()
            const active = await load()
            if (active)
              await forgetEnded({
                activeSessionIds: active,
                endedSessionIds: [row.id],
              }).catch(() => {})
          } catch (cause) {
            setError(readThrown(cause, t))
          }
        })()
      },
    })
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: tokens.ground }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + 24 },
      ]}
    >
      <AuthError message={error} />

      <SettingsCard description={t.account.sessions.description}>
        {rows === null ? (
          <ActivityIndicator
            accessibilityLabel={t.actions.loading}
            style={styles.loading}
          />
        ) : (
          rows.map((row, index) => (
            <View
              key={row.id}
              style={[
                styles.row,
                index > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: tokens.hair,
                },
              ]}
            >
              <View style={styles.rowText}>
                <Text style={[styles.device, { color: tokens.ink }]}>
                  {row.current ? t.account.sessions.thisDevice : row.device}
                </Text>
                <Text style={[styles.detail, { color: tokens.muted }]}>
                  {[
                    row.where,
                    fmt(t.account.sessions.lastActive, {
                      when: row.lastActive.toLocaleDateString(locale, {
                        day: 'numeric',
                        month: 'short',
                      }),
                    }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {row.current ? null : (
                <Pressable
                  testID={`account-revoke-${row.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={fmt(t.account.sessions.revokeTitle, {
                    device: row.device,
                  })}
                  hitSlop={12}
                  onPress={() => confirmRevoke(row)}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <Text style={[styles.revoke, { color: tokens.danger }]}>
                    {t.account.sessions.signOutOf}
                  </Text>
                </Pressable>
              )}
            </View>
          ))
        )}
      </SettingsCard>

      <SignedInTvsCard onError={setError} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
  loading: { paddingVertical: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 8,
  },
  rowText: { flex: 1, gap: 2 },
  device: { ...TYPE.bodyStrong },
  detail: { ...TYPE.footnote },
  revoke: { ...TYPE.bodyStrong },
  pressed: { opacity: 0.6 },
})
