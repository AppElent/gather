/**
 * Linking an AH account on this phone (Naar AH, screens 3, 4 and 4b of
 * `designs/groceries/naar-ah_final.md`): the explainer, AH's own login page in
 * the browser session, and the paste-the-link way out. Both the Naar AH sheet
 * and Groceries' settings open it.
 *
 * The login stays on this phone (`ah-session-store.ts`); only the stage it
 * stopped at is ever reported.
 */
import {
  AH_REDIRECT_URI,
  type AhLoginStage,
  ahAuthorizeUrl,
  exchangeAhCode,
  parseAhCallback,
} from '@gather/core/grocery-ah'
import { type RefObject, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { haptics } from '../../feedback/haptics'
import { fmt, useI18n } from '../../i18n'
import { openAuthSessionAsync } from '../../observability/native-presentation'
import { shareSheet } from '../../observability/presented'
import { reportAhLogin } from '../../observability/report'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import {
  ahInstallationId,
  type StoredAhSession,
  saveAhSession,
} from './ah-session-store'
import { ahHosts, fetchAh } from './ah-transport'

/** Where a login stopped, and AH's HTTP status when it answered. */
export type LoginFailure = { stage: AhLoginStage; status?: number }

/**
 * A login on AH's own page, then its code as this account's session. `epoch`
 * is the sheet's: an answer that arrives after it moved on (closed, another
 * account) stores nothing.
 */
export function useAhLogin({
  userId,
  epoch,
  onLinked,
}: {
  userId: string | null | undefined
  epoch: RefObject<number>
  onLinked: (session: StoredAhSession) => void
}) {
  const [logging, setLogging] = useState(false)
  const [failed, setFailed] = useState<LoginFailure | null>(null)
  const linking = useRef(false)
  const opening = useRef(false)

  /**
   * A login code becomes this account's session. Null when it did (or the
   * answer came too late to matter); otherwise where it stopped, already
   * reported.
   */
  const link = async (
    code: string,
    at: number = epoch.current,
  ): Promise<LoginFailure | null> => {
    if (!userId || linking.current || at !== epoch.current) return null
    linking.current = true
    try {
      const installationId = await ahInstallationId()
      const answer = await exchangeAhCode(
        code,
        installationId,
        fetchAh,
        Date.now(),
        ahHosts(),
      )
      if (answer.kind !== 'ok') {
        const failure: LoginFailure =
          answer.kind === 'offline'
            ? { stage: 'offline' }
            : { stage: answer.kind, status: answer.status }
        reportAhLogin(failure.stage, failure.status)
        return failure
      }
      if (at !== epoch.current) return null
      const stored = { ...answer.session, userId, linkedAt: Date.now() }
      await saveAhSession(stored)
      haptics.itemSaved()
      setFailed(null)
      onLinked(stored)
      return null
    } catch {
      reportAhLogin('threw')
      return { stage: 'threw' }
    } finally {
      linking.current = false
    }
  }

  const login = async () => {
    // A ref, not the state: two taps in one frame open one browser.
    if (opening.current || linking.current) return
    opening.current = true
    setLogging(true)
    setFailed(null)
    // Taken before the browser opens: a sign-out or close while it is open
    // makes its answer stale.
    const at = epoch.current
    try {
      const result = await openAuthSessionAsync(
        ahAuthorizeUrl(ahHosts()),
        AH_REDIRECT_URI,
      )
      if (at !== epoch.current) return
      // Closed without an answer: the Member cancelled, or the AH app on
      // this phone took the appie:// redirect. Nothing is stored either way.
      if (result.type !== 'success') {
        reportAhLogin('dismissed')
        setFailed({ stage: 'dismissed' })
        return
      }
      const code = parseAhCallback(result.url)
      if (!code) reportAhLogin('no-code')
      const failure = code ? await link(code, at) : { stage: 'no-code' as const }
      if (failure && at === epoch.current) {
        haptics.actionFailed()
        setFailed(failure)
      }
    } catch {
      reportAhLogin('threw')
      haptics.actionFailed()
      setFailed({ stage: 'threw' })
    } finally {
      opening.current = false
      setLogging(false)
    }
  }

  return { logging, failed, login, link }
}

/** 3: what linking does, AH's login, and the way out when it will not work. */
export function AhExplain({
  login,
  onTrouble,
}: {
  login: ReturnType<typeof useAhLogin>
  onTrouble: () => void
}) {
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  return (
    <View style={styles.body}>
      <Text style={[TYPE.body, { color: tokens.ink }]}>{words.explainBody}</Text>
      <Fact icon={UI_ICONS.KeyRound} text={words.factLogin} />
      <Fact icon={UI_ICONS.Smartphone} text={words.factPhone} />
      <NotAnAhFeature />
      {login.failed ? (
        <Text
          accessibilityRole="alert"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {loginMessage(words, login.failed)}
        </Text>
      ) : null}
      <Button
        testID="ah-login"
        label={words.login}
        group="kitchen"
        busy={login.logging}
        onPress={() => void login.login()}
      />
      <Button
        testID="ah-login-trouble"
        label={words.loginTrouble}
        variant="ghost"
        onPress={onTrouble}
      />
    </View>
  )
}

/** The warning every way to Mijn lijst carries. */
export function NotAnAhFeature() {
  const { t } = useI18n()
  const tokens = useTokens()
  return (
    <View style={styles.fact}>
      <UI_ICONS.TriangleAlert size={18} color={tokens.danger} strokeWidth={2} />
      <Text style={[TYPE.footnote, styles.factText, { color: tokens.danger }]}>
        {t.tasks.grocery.ah.notAh}
      </Text>
    </View>
  )
}

function Fact({
  icon: Icon,
  text,
}: {
  icon: (typeof UI_ICONS)[keyof typeof UI_ICONS]
  text: string
}) {
  const tokens = useTokens()
  return (
    <View style={styles.fact}>
      <Icon size={18} color={tokens.muted} strokeWidth={2} />
      <Text style={[TYPE.subhead, styles.factText, { color: tokens.ink }]}>
        {text}
      </Text>
    </View>
  )
}

type AhWords = ReturnType<typeof useI18n>['t']['tasks']['grocery']['ah']

/** AH down or rate-limiting: the code may still be good. */
const isUnavailable = (failure: LoginFailure) =>
  failure.stage === 'refused' &&
  (failure.status === 429 || (failure.status ?? 0) >= 500)

/** The short message for where a login stopped. */
function loginMessage(words: AhWords, failure: LoginFailure): string {
  switch (failure.stage) {
    case 'dismissed':
      return words.loginDismissed
    case 'no-code':
      return words.loginNoCode
    case 'refused':
      return isUnavailable(failure)
        ? fmt(words.loginUnavailable, { status: failure.status ?? '' })
        : fmt(words.loginRefused, { status: failure.status ?? '' })
    case 'offline':
      return words.loginOffline
    default:
      return words.loginFailed
  }
}

/**
 * 4b: log in on a computer, where the AH app cannot take the appie://
 * redirect, and paste the address it ended on.
 */
export function AhPaste({
  onLink,
  onBack,
}: {
  onLink: (code: string) => Promise<LoginFailure | null>
  onBack: () => void
}) {
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  const [value, setValue] = useState('')
  const [failure, setFailure] = useState<LoginFailure | null>(null)
  const [busy, setBusy] = useState(false)
  const code = parseAhCallback(value)
  const unparsed = value.trim() !== '' && !code

  const submit = async () => {
    if (!code || busy) return
    setBusy(true)
    const failed = await onLink(code)
    setBusy(false)
    if (failed) {
      haptics.actionFailed()
      setFailure(failed)
    }
  }

  // The login runs on a computer, where no AH app takes the appie://
  // redirect; the link is how it gets there.
  const onShare = () =>
    void shareSheet({ message: ahAuthorizeUrl(ahHosts()) }).catch(() => {})

  const steps = [words.pasteStep1, words.pasteStep2, words.pasteStep3]
  return (
    <View style={styles.body}>
      {steps.map((step, index) => (
        <View key={step} style={styles.fact}>
          <Text style={[TYPE.bodyStrong, { color: tokens.muted }]}>
            {index + 1}.
          </Text>
          <Text style={[TYPE.subhead, styles.factText, { color: tokens.ink }]}>
            {step}
          </Text>
        </View>
      ))}
      <Button
        testID="ah-paste-share"
        label={words.pasteShare}
        variant="secondary"
        onPress={onShare}
      />
      <Field
        testID="ah-paste-field"
        label={words.pasteField}
        value={value}
        onChangeText={(text) => {
          setValue(text)
          setFailure(null)
        }}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        invalid={failure !== null || unparsed}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />
      {failure || unparsed ? (
        <Text
          accessibilityRole="alert"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {failure && (failure.stage !== 'refused' || isUnavailable(failure))
            ? loginMessage(words, failure)
            : words.pasteInvalid}
        </Text>
      ) : null}
      <Button
        testID="ah-paste-submit"
        label={words.pasteSubmit}
        group="kitchen"
        disabled={!code}
        busy={busy}
        onPress={() => void submit()}
      />
      <Button label={t.common.actions.back} variant="ghost" onPress={onBack} />
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: SPACE[3], paddingBottom: SPACE[4] },
  fact: { flexDirection: 'row', gap: SPACE[3], alignItems: 'flex-start' },
  factText: { flex: 1 },
})
