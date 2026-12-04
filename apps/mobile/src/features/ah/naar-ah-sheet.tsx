/**
 * Naar AH (APP-1092, slice 1 of `designs/groceries/naar-ah_final.md`): every
 * unchecked item of a grocery list onto Mijn lijst in the AH app, as text.
 *
 * One sheet, in pages: the link explainer (3) and its paste-the-link fallback
 * (4b) when this phone has no AH login for this account; the confirm (5,
 * without products) with the link's own row and Unlink (11); then pending
 * (7a), done (7b) or failed (8), where the rest can be shared as text.
 *
 * Gather's items do not change. The AH login stays on this phone
 * (`ah-session-store.ts`), and a refusal never deletes it.
 */
import { useAuth } from '@clerk/expo'
import {
  AH_BATCH_SIZE,
  AH_REDIRECT_URI,
  type AhListItem,
  type AhPushResult,
  ahAuthorizeUrl,
  ahCopyText,
  exchangeAhCode,
  parseAhCallback,
  pushToAh,
} from '@gather/core/grocery-ah'
import { useEffect, useRef, useState } from 'react'
import { Linking, Share, StyleSheet, Text, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { fmt, plural, useI18n } from '../../i18n'
import { openAuthSessionAsync } from '../../observability/native-presentation'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { InsetList, InsetRow } from '../../ui/inset-list'
import {
  ahInstallationId,
  clearAhSession,
  loadAhSession,
  type StoredAhSession,
  saveAhSession,
} from './ah-session-store'
import { ahHosts, fetchAh } from './ah-transport'

type Page =
  | { kind: 'loading' }
  | { kind: 'explain'; failed?: boolean }
  | { kind: 'paste' }
  | { kind: 'confirm' }
  | { kind: 'pushing'; sent: number; count: number }
  | { kind: 'done'; sent: number }
  | { kind: 'failed'; result: Exclude<AhPushResult, { kind: 'done' }> }

export function NaarAhSheet({
  items,
  onClose,
}: {
  /** The list's unchecked items, in its aisle order. */
  items: readonly AhListItem[]
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  const { userId } = useAuth()
  const [page, setPage] = useState<Page>({ kind: 'loading' })
  const [session, setSession] = useState<StoredAhSession | null>(null)
  const [logging, setLogging] = useState(false)
  const busy = useRef(false)
  const linking = useRef(false)
  const opening = useRef(false)
  // Moves on when the sheet closes, the account changes or Unlink is
  // confirmed: an answer that arrives after that writes nothing back and
  // sends nothing more, so it cannot restore a forgotten login.
  const epoch = useRef(0)
  // What a failed push left unsent: Retry and a new login send only these,
  // so the batches AH already took are not sent twice.
  const [rest, setRest] = useState<readonly AhListItem[] | null>(null)
  const toSend = rest ?? items

  useEffect(
    () => () => {
      epoch.current += 1
    },
    [],
  )

  useEffect(() => {
    epoch.current += 1
    if (!userId) return
    let live = true
    void loadAhSession(userId).then((stored) => {
      if (!live) return
      setSession(stored)
      setPage(stored ? { kind: 'confirm' } : { kind: 'explain' })
    })
    return () => {
      live = false
    }
  }, [userId])

  /** A login code becomes this account's session, then the confirm. */
  const link = async (
    code: string,
    at: number = epoch.current,
  ): Promise<boolean> => {
    if (!userId || linking.current || at !== epoch.current) return false
    linking.current = true
    try {
      const installationId = await ahInstallationId()
      const next = await exchangeAhCode(
        code,
        installationId,
        fetchAh,
        Date.now(),
        ahHosts(),
      )
      if (!next) return false
      if (at !== epoch.current) return true
      const stored = { ...next, userId, linkedAt: Date.now() }
      await saveAhSession(stored)
      setSession(stored)
      // A failed push's unsent rest stays: the new login sends only that.
      haptics.itemSaved()
      setPage({ kind: 'confirm' })
      return true
    } finally {
      linking.current = false
    }
  }

  const login = async () => {
    // A ref, not the state: two taps in one frame open one browser.
    if (opening.current || linking.current) return
    opening.current = true
    setLogging(true)
    // Taken before the browser opens: a sign-out or close while it is open
    // makes its answer stale.
    const at = epoch.current
    try {
      const result = await openAuthSessionAsync(
        ahAuthorizeUrl(ahHosts()),
        AH_REDIRECT_URI,
      )
      // Cancel: back to the explainer, nothing stored.
      if (result.type !== 'success') return
      const code = parseAhCallback(result.url)
      if (at !== epoch.current) return
      if (!code || !(await link(code, at))) {
        haptics.actionFailed()
        setPage({ kind: 'explain', failed: true })
      }
    } catch {
      haptics.actionFailed()
      setPage({ kind: 'explain', failed: true })
    } finally {
      opening.current = false
      setLogging(false)
    }
  }

  const push = async () => {
    if (!session || busy.current || toSend.length === 0) return
    busy.current = true
    const at = epoch.current
    const live = () => at === epoch.current
    const count = toSend.length
    setPage({ kind: 'pushing', sent: 0, count })
    try {
      const installationId = await ahInstallationId()
      const result = await pushToAh({
        items: toSend,
        session,
        installationId,
        // Nothing more goes to AH once the sheet is gone or unlinked.
        transport: (request) =>
          live() ? fetchAh(request) : Promise.resolve({ status: 'offline' as const }),
        now: Date.now,
        hosts: ahHosts(),
        onSession: async (next) => {
          if (!live()) return
          const stored = { ...session, ...next }
          setSession(stored)
          await saveAhSession(stored)
        },
        onProgress: (sent) => {
          if (live()) setPage({ kind: 'pushing', sent, count })
        },
      })
      if (!live()) return
      if (result.kind === 'done') {
        setRest(null)
        haptics.itemSaved()
        setPage({ kind: 'done', sent: result.sent })
      } else {
        setRest(result.rest)
        haptics.actionFailed()
        setPage({ kind: 'failed', result })
      }
    } catch {
      haptics.actionFailed()
      setPage({
        kind: 'failed',
        result: { kind: 'failed', sent: 0, rest: [...toSend] },
      })
    } finally {
      busy.current = false
    }
  }

  const unlink = () =>
    confirmDestructive({
      title: words.unlinkTitle,
      message: words.unlinkBody,
      confirm: words.unlink,
      cancel: t.common.actions.cancel,
      onConfirm: () => {
        epoch.current += 1
        void clearAhSession().then(() => {
          setSession(null)
          setPage({ kind: 'explain' })
        })
      },
    })

  const share = (rest: readonly AhListItem[]) => {
    Share.share({
      message: ahCopyText(rest, locale, t.tasks.grocery.units),
    }).catch(() => {})
  }

  const muted = { color: tokens.muted }
  const ink = { color: tokens.ink }
  const Warning = UI_ICONS.TriangleAlert

  const notAh = (
    <View style={styles.fact}>
      <Warning size={18} color={tokens.danger} strokeWidth={2} />
      <Text style={[TYPE.footnote, styles.factText, { color: tokens.danger }]}>
        {words.notAh}
      </Text>
    </View>
  )

  if (page.kind === 'loading') return null

  if (page.kind === 'explain')
    return (
      <NativeSheet title={words.explainTitle} onClose={onClose}>
        <View style={styles.body}>
          <Text style={[TYPE.body, ink]}>{words.explainBody}</Text>
          <Fact icon={UI_ICONS.KeyRound} text={words.factLogin} />
          <Fact icon={UI_ICONS.Smartphone} text={words.factPhone} />
          {notAh}
          {page.failed ? (
            <Text
              accessibilityRole="alert"
              style={[TYPE.footnote, { color: tokens.danger }]}
            >
              {words.loginFailed}
            </Text>
          ) : null}
          <Button
            testID="ah-login"
            label={words.login}
            group="kitchen"
            busy={logging}
            onPress={() => void login()}
          />
          <Button
            testID="ah-login-trouble"
            label={words.loginTrouble}
            variant="ghost"
            onPress={() => setPage({ kind: 'paste' })}
          />
        </View>
      </NativeSheet>
    )

  if (page.kind === 'paste')
    return (
      <NativeSheet title={words.pasteTitle} onClose={onClose}>
        <PastePage
          onOpen={() => void Linking.openURL(ahAuthorizeUrl(ahHosts()))}
          onLink={link}
          onBack={() => setPage({ kind: 'explain' })}
        />
      </NativeSheet>
    )

  if (page.kind === 'done')
    return (
      <NativeSheet title={t.tasks.grocery.ah.push} onClose={onClose}>
        <View style={styles.body}>
          <Text testID="ah-done" style={[TYPE.title3, ink]}>
            {plural(locale, page.sent, words.doneTitle)}
          </Text>
          <Text style={[TYPE.subhead, muted]}>{words.doneBody}</Text>
          <Button
            testID="ah-done-close"
            label={t.actions.done}
            group="kitchen"
            onPress={onClose}
          />
        </View>
      </NativeSheet>
    )

  if (page.kind === 'failed') {
    const { result } = page
    return (
      <NativeSheet title={t.tasks.grocery.ah.push} onClose={onClose}>
        <View style={styles.body}>
          <View style={styles.fact}>
            <Warning size={20} color={tokens.danger} strokeWidth={2} />
            <Text
              testID="ah-failed"
              accessibilityRole="alert"
              style={[TYPE.bodyStrong, styles.factText, { color: tokens.danger }]}
            >
              {words.failTitle}
            </Text>
          </View>
          <Text style={[TYPE.subhead, muted]}>{words.failBody}</Text>
          {result.sent > 0 ? (
            <Text testID="ah-partial" style={[TYPE.subhead, ink]}>
              {fmt(words.partial, {
                done: result.sent,
                count: result.sent + result.rest.length,
              })}
            </Text>
          ) : null}
          <Text style={[TYPE.footnoteStrong, muted]}>{words.fallbackTitle}</Text>
          <InsetList>
            <InsetRow
              testID="ah-copy"
              title={plural(locale, result.rest.length, words.copyText)}
              // A few names, so a long list cannot push the actions off the
              // sheet; the share holds every one.
              subtitle={
                result.rest
                  .slice(0, 6)
                  .map((item) => item.title)
                  .join(', ') + (result.rest.length > 6 ? ', …' : '')
              }
              chevron
              onPress={() => share(result.rest)}
            />
          </InsetList>
          <Text style={[TYPE.footnoteStrong, muted]}>{words.retryTitle}</Text>
          <InsetList>
            {result.kind === 'login' ? (
              <InsetRow
                testID="ah-relogin"
                title={words.relogin}
                subtitle={words.reloginSub}
                chevron
                onPress={() => setPage({ kind: 'explain' })}
              />
            ) : null}
            <InsetRow
              testID="ah-retry"
              title={t.common.actions.retry}
              chevron
              onPress={() => setPage({ kind: 'confirm' })}
            />
          </InsetList>
        </View>
      </NativeSheet>
    )
  }

  // Confirm, and pending.
  const pushing = page.kind === 'pushing'
  const empty = toSend.length === 0
  const since = session
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
        session.linkedAt,
      )
    : ''
  return (
    <NativeSheet title={words.push} onClose={onClose}>
      <View style={styles.body}>
        {empty ? (
          <View style={styles.gap}>
            <Text testID="ah-nothing" style={[TYPE.bodyStrong, ink]}>
              {words.nothing}
            </Text>
            <Text style={[TYPE.subhead, muted]}>{words.nothingSub}</Text>
          </View>
        ) : (
          <Text testID="ah-summary" style={[TYPE.subhead, ink]}>
            {plural(locale, toSend.length, words.pushSummary)}
          </Text>
        )}
        <InsetList>
          <InsetRow
            title={words.linked}
            subtitle={fmt(words.linkedSince, { date: since })}
            trailing={
              <Text
                testID="ah-unlink"
                accessibilityRole="button"
                onPress={pushing ? undefined : unlink}
                style={[TYPE.body, { color: tokens.danger }]}
                suppressHighlighting
              >
                {words.unlink}
              </Text>
            }
          />
        </InsetList>
        <Button
          testID="ah-push"
          label={
            pushing
              ? page.count > AH_BATCH_SIZE
                ? fmt(words.pushingPart, {
                    done: page.sent,
                    count: page.count,
                  })
                : words.pushing
              : plural(locale, toSend.length, words.pushSubmit)
          }
          group="kitchen"
          busy={pushing}
          disabled={empty}
          onPress={() => void push()}
        />
        <Text style={[TYPE.footnote, muted]}>{words.pushFoot}</Text>
      </View>
    </NativeSheet>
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

/** 4b: log in in Safari, then paste where it ended. */
function PastePage({
  onOpen,
  onLink,
  onBack,
}: {
  onOpen: () => void
  onLink: (code: string) => Promise<boolean>
  onBack: () => void
}) {
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [busy, setBusy] = useState(false)
  const code = parseAhCallback(value)

  const submit = async () => {
    if (!code || busy) return
    setBusy(true)
    const ok = await onLink(code)
    setBusy(false)
    if (!ok) {
      haptics.actionFailed()
      setInvalid(true)
    }
  }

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
        testID="ah-paste-open"
        label={words.pasteOpen}
        variant="secondary"
        onPress={onOpen}
      />
      <Field
        testID="ah-paste-field"
        label={words.pasteField}
        value={value}
        onChangeText={(text) => {
          setValue(text)
          setInvalid(false)
        }}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        invalid={invalid || (value.trim() !== '' && !code)}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />
      {invalid || (value.trim() !== '' && !code) ? (
        <Text
          accessibilityRole="alert"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {words.pasteInvalid}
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
  body: { paddingHorizontal: SPACE[4], gap: SPACE[3], paddingBottom: SPACE[4] },
  gap: { gap: SPACE[1] },
  fact: { flexDirection: 'row', gap: SPACE[3], alignItems: 'flex-start' },
  factText: { flex: 1 },
})
