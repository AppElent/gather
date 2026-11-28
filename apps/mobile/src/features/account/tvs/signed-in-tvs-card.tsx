/**
 * The Gather TVs signed in to this account, under Devices (APP-1006,
 * `designs/tv/devices_final.md`): one row per TV with its name, when it signed
 * in and when it was last used, and a Sign out that asks first, naming the TV.
 *
 * Not rendered until the list answers, nor when there are no TVs. The list is
 * a Convex subscription, so a signed-out TV leaves it by itself; the TV loses
 * access at once.
 */
import { tvDetail } from '@gather/core/signed-in-tvs'
import { useMutation } from 'convex/react'
import TvMinimal from 'lucide-react-native/icons/tv-minimal'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SettingsCard } from '../../../components/SettingsCard'
import { api } from '../../../convex/api'
import { useLiveQuery } from '../../../convex/queries'
import { confirmDestructive } from '../../../feedback/confirmDestructive'
import { fmt, useI18n } from '../../../i18n'
import { glyph } from '../../../theme/glyph'
import { TYPE, useTokens } from '../../../theme/tokens'

const TvGlyph = glyph(TvMinimal, 'tv')

export function SignedInTvsCard({ onError }: { onError: (message: string) => void }) {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const words = t.account.tvs
  const tvs = useLiveQuery(api.tvGrants.list, {})
  const revoke = useMutation(api.tvGrants.revoke)

  if (!tvs || tvs.length === 0) return null
  const now = Date.now()

  return (
    <SettingsCard title={words.title} description={words.description}>
      {tvs.map((tv, index) => {
        const name = tv.name || words.unnamed
        const title = fmt(words.revokeTitle, { tv: name })
        return (
          <View
            key={tv.grantId}
            style={[
              styles.row,
              index > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: tokens.hair,
              },
            ]}
          >
            <View
              style={[styles.glyph, { backgroundColor: tokens.surface2 }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <TvGlyph size={20} color={tokens.ink} />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.name, { color: tokens.ink }]}>{name}</Text>
              <Text style={[styles.detail, { color: tokens.muted }]}>
                {tvDetail(tv, { now, locale, words })}
              </Text>
            </View>
            <Pressable
              testID={`account-revoke-tv-${tv.grantId}`}
              accessibilityRole="button"
              accessibilityLabel={title.replace(/\?$/, '')}
              hitSlop={12}
              onPress={() =>
                confirmDestructive({
                  title,
                  message: words.revokeBody,
                  confirm: words.signOut,
                  cancel: t.common.actions.cancel,
                  onConfirm: () => {
                    revoke({ grantId: tv.grantId }).catch(() => onError(words.failed))
                  },
                })
              }
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Text style={[styles.revoke, { color: tokens.danger }]}>
                {words.signOut}
              </Text>
            </Pressable>
          </View>
        )
      })}
    </SettingsCard>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 8,
  },
  glyph: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, gap: 2 },
  name: { ...TYPE.bodyStrong },
  detail: { ...TYPE.footnote },
  revoke: { ...TYPE.bodyStrong },
  pressed: { opacity: 0.6 },
})
