/**
 * Asks an account with no name for one, once (APP-665).
 *
 * Without a name the household sees "Member". The answer goes to Clerk, where
 * Account → Name edits it later, and `useEnsureUser` sends it on to the
 * `users` row. Save and Later both mark the account as asked in Clerk's
 * `unsafeMetadata`, so neither app asks again; closing the sheet by hand means
 * Later. A share or link that closes every sheet (`openSheets.ts`) is not an
 * answer, so the next open asks again.
 */
import { useUser } from '@clerk/expo'
import {
  NAME_ASKED_KEY,
  namePromptUpdate,
  shouldAskForName,
} from '@gather/core/member-names'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { isTestAccount } from '../../../auth/config'
import { AuthError } from '../../../components/AuthError'
import { NativeSheet } from '../../../components/NativeSheet'
import { onSheetsClosing } from '../../../components/openSheets'
import { useI18n } from '../../../i18n'
import { SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { Button } from '../../../ui/button'
import { Field } from '../../../ui/field'

export function NamePromptSheet() {
  const { user } = useUser()
  const [answered, setAnswered] = useState(false)
  if (answered || !shouldAskForName(user)) return null
  // The shared test account cannot change its name (Account locks it).
  if (isTestAccount(user?.primaryEmailAddress?.emailAddress)) return null
  return <NamePromptContent onAnswered={() => setAnswered(true)} />
}

function NamePromptContent({ onAnswered }: { onAnswered: () => void }) {
  const { user } = useUser()
  const { t } = useI18n()
  const tokens = useTokens()
  const words = t.account.namePrompt
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set once the sheet is going away for a reason that already decided what
  // it means: saved, or closed by a share or link.
  const settled = useRef(false)

  useEffect(
    () =>
      onSheetsClosing(() => {
        settled.current = true
      }),
    [],
  )

  const markAsked = () =>
    user
      ?.updateMetadata({ unsafeMetadata: { [NAME_ASKED_KEY]: true } })
      .catch(() => {
        // Best effort: at worst the next open asks once more.
      })

  const later = () => {
    // Dragged away mid-save: the save decides (a failed one asks again).
    if (!settled.current && !busy) void markAsked()
    settled.current = true
    onAnswered()
  }

  async function save() {
    if (busy || !user) return
    const update = namePromptUpdate(name)
    if (!update) {
      setError(words.required)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await user.update(update)
    } catch {
      setError(words.failed)
      setBusy(false)
      return
    }
    settled.current = true
    void markAsked()
    onAnswered()
  }

  return (
    <NativeSheet
      title={words.title}
      onClose={later}
      footer={
        <View style={styles.actions}>
          <Button
            testID="name-prompt-save"
            label={words.save}
            busy={busy}
            onPress={() => void save()}
          />
          <Button
            testID="name-prompt-later"
            variant="ghost"
            label={words.later}
            disabled={busy}
            onPress={later}
          />
        </View>
      }
    >
      <View style={styles.body}>
        {/* In the body, not the sheet's subtitle: a subtitle is one short
            line, and this sentence needs to wrap. */}
        <Text style={[styles.description, { color: tokens.muted }]}>
          {words.description}
        </Text>
        <Field
          testID="name-prompt-name"
          label={words.label}
          value={name}
          onChangeText={(text) => {
            setName(text)
            setError(null)
          }}
          invalid={error !== null}
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          maxLength={80}
          returnKeyType="done"
          onSubmitEditing={() => void save()}
        />
        <AuthError message={error} />
      </View>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  body: { gap: SPACE[3] },
  description: { ...TYPE.subhead },
  actions: { gap: SPACE[2] },
})
