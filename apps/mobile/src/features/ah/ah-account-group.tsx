/**
 * The Member's own AH account in Groceries' settings (screens 2 and 11 of
 * `designs/groceries/naar-ah_final.md`): link it, or see since when it is
 * linked on this phone and unlink it. Only this phone knows about it.
 */
import { useAuth } from '@clerk/expo'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetRow } from '../../ui/inset-list'
import { ModuleTile } from '../../ui/module-tile'
import { SettingsGroup } from '../../ui/settings-page'
import { AhExplain, AhPaste, useAhLogin } from './ah-login'
import {
  clearAhSession,
  loadAhSession,
  type StoredAhSession,
} from './ah-session-store'

export function AhAccountGroup() {
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  const { group } = useGroup()
  const { userId } = useAuth()
  // Undefined until the Keychain answered.
  const [session, setSession] = useState<StoredAhSession | null | undefined>()
  const [linking, setLinking] = useState(false)

  useEffect(() => {
    if (!userId) return
    let live = true
    void loadAhSession(userId).then((stored) => {
      if (live) setSession(stored)
    })
    return () => {
      live = false
    }
  }, [userId])

  const unlink = () =>
    confirmDestructive({
      title: words.unlinkTitle,
      message: words.unlinkBody,
      confirm: words.unlink,
      cancel: t.common.actions.cancel,
      onConfirm: () => {
        void clearAhSession()
        setSession(null)
        haptics.itemSaved()
      },
    })

  if (!userId || session === undefined) return null

  return (
    <>
      <SettingsGroup
        title={words.account}
        footer={fmt(words.accountFooter, { group: group.name })}
      >
        {session ? (
          [
            <InsetRow
              key="linked"
              testID="ah-account-linked"
              title={words.linked}
              subtitle={fmt(words.linkedSince, {
                date: new Date(session.linkedAt).toLocaleDateString(locale, {
                  day: 'numeric',
                  month: 'long',
                }),
              })}
            />,
            <InsetRow
              key="unlink"
              testID="ah-account-unlink"
              accessibilityLabel={words.unlinkLabel}
              onPress={unlink}
            >
              <Text style={[TYPE.body, { color: tokens.danger }]}>
                {words.unlink}
              </Text>
            </InsetRow>,
          ]
        ) : (
          <InsetRow
            testID="ah-account-link"
            leading={
              <ModuleTile group="kitchen" glyph={UI_ICONS.Link} size="s" />
            }
            title={words.link}
            subtitle={words.linkSub}
            chevron
            onPress={() => setLinking(true)}
          />
        )}
      </SettingsGroup>
      {linking ? (
        <AhLinkSheet
          userId={userId}
          onLinked={(stored) => {
            setSession(stored)
            setLinking(false)
          }}
          onClose={() => setLinking(false)}
        />
      ) : null}
    </>
  )
}

function AhLinkSheet({
  userId,
  onLinked,
  onClose,
}: {
  userId: string
  onLinked: (session: StoredAhSession) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const [paste, setPaste] = useState(false)
  // Moves on when the sheet closes or the account changes, so a login still
  // under way then stores nothing.
  const epoch = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another account ends this login
  useEffect(
    () => () => {
      epoch.current += 1
    },
    [userId],
  )
  const login = useAhLogin({ userId, epoch, onLinked })
  return (
    <NativeSheet
      title={paste ? words.pasteTitle : words.explainTitle}
      onClose={onClose}
      maxHeight={0.92}
      fill
      background="ground"
    >
      <ScrollView
        // Its own scroll per page: at large text the paste page would
        // otherwise open where the login page was left, past its steps.
        key={paste ? 'paste' : 'explain'}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={styles.body}
      >
        {paste ? (
          <AhPaste onLink={login.link} onBack={() => setPaste(false)} />
        ) : (
          <AhExplain login={login} onTrouble={() => setPaste(true)} />
        )}
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  body: { paddingBottom: SPACE[4] },
})
