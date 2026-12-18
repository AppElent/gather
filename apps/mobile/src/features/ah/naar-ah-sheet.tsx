/**
 * Naar AH (APP-1092, APP-1185; `designs/groceries/naar-ah_final.md`): every
 * unchecked item of a grocery list onto Mijn lijst in the AH app, with the AH
 * product the Group chose for it or as text.
 *
 * One sheet, in pages: the review (5) with the product picker (6) behind a
 * row; not linked on this phone (9) with the link explainer (3) and its
 * paste-the-link fallback (4b); then pending (7a), done (7b) or failed (8),
 * where AH's own link and a copy as text are the ways that need no push.
 *
 * What is already on Mijn lijst stays, unless the Member chose to empty it
 * first (APP-1190): then the sheet reads it, asks again with the count, and
 * sends only once AH has removed it.
 *
 * Gather's items do not change. The AH login stays on this phone
 * (`ah-session-store.ts`), and a refusal never deletes it.
 */
import { useAuth } from '@clerk/expo'
import type { GroceryAisle } from '@gather/core/groceries'
import {
  AH_LIST_URL,
  type AhCallOptions,
  type AhListEntry,
  type AhListItem,
  clearAhList,
  loadAhList,
  pushToAh,
} from '@gather/core/grocery-ah'
import { useConvexConnectionState } from 'convex/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { ModuleTile } from '../../ui/module-tile'
import { SectionLabel } from '../../ui/section-label'
import { isAccessibilityTextSize } from '../../ui/text-scale'
import { useUndoToast } from '../../ui/undo-toast'
import { AhFallback } from './ah-fallback'
import { type AhLastPush, writeAhLastPush } from './ah-last-push'
import { AhExplain, AhPaste, NotAnAhFeature, useAhLogin } from './ah-login'
import { AhProductPicker, SheetBack } from './ah-product-picker'
import { useAhProducts } from './ah-products'
import {
  type AhExisting,
  type AhPushing,
  AhReview,
  type AhReviewItem,
} from './ah-review'
import {
  ahInstallationId,
  loadAhSession,
  type StoredAhSession,
  saveAhSession,
} from './ah-session-store'
import { ahHosts, fetchAh } from './ah-transport'

/** An unchecked item of the list, as the list gives it. */
export interface NaarAhItem extends Omit<AhListItem, 'productId'> {
  id: string
  aisle: GroceryAisle
}

type Page =
  | { kind: 'loading' }
  | { kind: 'unlinked' }
  /** `from` is where Back goes: not linked, or a push that asked for it. */
  | { kind: 'explain'; from: Page }
  | { kind: 'paste'; from: Page }
  | { kind: 'review' }
  | { kind: 'pick'; item: NaarAhItem }
  | ({ kind: 'pushing' } & AhPushing)
  | { kind: 'done'; count: number }
  /** `login`: AH wants a new login. `emptying`: it stopped before the push. */
  | { kind: 'failed'; login: boolean; emptying: boolean }

/** The tall sheet, as a share of the screen. */
const LARGE = 0.92
/** What the two short pages need, in points: a small phone gives them more of itself. */
const DONE_HEIGHT = 490
const UNLINKED_HEIGHT = 595

export function NaarAhSheet({
  listId,
  items,
  onPushed,
  onClose,
}: {
  listId: string
  /** The list's unchecked items, in its aisle order. */
  items: readonly NaarAhItem[]
  /** The whole list is on Mijn lijst; already kept on this phone. */
  onPushed: (push: AhLastPush) => void
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.ah
  const tokens = useTokens('kitchen')
  const { fontScale, height } = useWindowDimensions()
  const large = isAccessibilityTextSize(fontScale)
  const short = (points: number) =>
    large ? LARGE : Math.min(LARGE, points / height)
  const { userId } = useAuth()
  const online = useConvexConnectionState().isWebSocketConnected
  const [page, setPage] = useState<Page>({ kind: 'loading' })
  const [session, setSession] = useState<StoredAhSession | null>(null)
  const busy = useRef(false)
  const scrolled = useRef(0)
  const toast = useUndoToast()
  // Moves on when the sheet closes or the account changes: an answer that
  // arrives after that writes nothing back and sends nothing more, so it
  // cannot restore a forgotten login.
  const epoch = useRef(0)
  // What a failed push left unsent: Retry, a new login and the fallbacks take
  // only these, so the batches AH already took are not sent twice.
  const [rest, setRest] = useState<ReadonlySet<string> | null>(null)
  const taken = useRef(0)
  const [existing, setExisting] = useState<AhExisting>('keep')
  // How many lines this sheet took off Mijn lijst. Once it did, or once part
  // of the list went, it never empties again: that would remove what it sent.
  const [emptied, setEmptied] = useState<number | null>(null)
  const canEmpty = emptied === null && taken.current === 0

  const { loaded, productOf } = useAhProducts(items.map((item) => item.title))
  const toSend: AhReviewItem[] = items
    .filter((item) => rest === null || rest.has(item.id))
    .map((item) => {
      const product = productOf(item.title)
      return { ...item, product, productId: product?.productId }
    })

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
      setPage({ kind: stored ? 'review' : 'unlinked' })
    })
    return () => {
      live = false
    }
  }, [userId])

  const login = useAhLogin({
    userId,
    epoch,
    onLinked: (stored) => {
      setSession(stored)
      // A failed push's unsent rest stays: the new login sends only that.
      setPage({ kind: 'review' })
    },
  })

  /**
   * One run against AH: one at a time, and nothing more goes to AH or to the
   * Keychain once the sheet is gone or the account changed. `work` may return
   * what comes next, which starts once this run is over.
   */
  const run = async (
    from: StoredAhSession,
    start: AhPushing,
    work: (
      ah: AhCallOptions,
      live: () => boolean,
      latest: () => StoredAhSession,
    ) => Promise<(() => void) | undefined>,
    onThrow: () => void,
  ) => {
    if (busy.current) return
    busy.current = true
    const at = epoch.current
    const live = () => at === epoch.current
    let latest = from
    let next: (() => void) | undefined
    setPage({ kind: 'pushing', ...start })
    try {
      const installationId = await ahInstallationId()
      next = await work(
        {
          session: from,
          installationId,
          transport: (request) =>
            live()
              ? fetchAh(request)
              : Promise.resolve({ status: 'offline' as const }),
          now: Date.now,
          hosts: ahHosts(),
          onSession: async (session) => {
            if (!live()) return
            latest = { ...latest, ...session }
            setSession(latest)
            await saveAhSession(latest)
          },
        },
        live,
        () => latest,
      )
    } catch {
      if (live()) onThrow()
    } finally {
      busy.current = false
    }
    next?.()
  }

  const failed = (login: boolean, emptying: boolean) => {
    haptics.actionFailed()
    setPage({ kind: 'failed', login, emptying })
  }

  /** Sends the items, after taking `entries` off Mijn lijst. */
  const send = (
    from: StoredAhSession,
    sending: readonly AhReviewItem[],
    entries: readonly AhListEntry[] | null,
  ) => {
    const count = sending.length
    let emptying = entries !== null && entries.length > 0
    const pushFailed = (login: boolean, sent: number) => {
      taken.current += sent
      setRest(new Set(sending.slice(sent).map((item) => item.id)))
      failed(login, false)
    }
    return run(
      from,
      { step: emptying ? 'emptying' : 'sending', sent: 0, count },
      async (ah, live, latest) => {
        if (entries && emptying) {
          const cleared = await clearAhList({ ...ah, entries })
          if (!live()) return
          if (cleared.kind !== 'done') {
            failed(cleared.kind === 'login', true)
            return
          }
          emptying = false
          setEmptied(entries.length)
          setPage({ kind: 'pushing', step: 'sending', sent: 0, count })
        }
        const result = await pushToAh({
          ...ah,
          // Emptying may have rotated the token.
          session: latest(),
          items: sending,
          onProgress: (sent) => {
            if (live()) setPage({ kind: 'pushing', step: 'sending', sent, count })
          },
        })
        if (!live()) return
        if (result.kind !== 'done') {
          pushFailed(result.kind === 'login', result.sent)
          return
        }
        const pushed = { at: Date.now(), count: taken.current + result.sent }
        taken.current = 0
        setRest(null)
        writeAhLastPush(listId, pushed)
        onPushed(pushed)
        haptics.itemSaved()
        setPage({ kind: 'done', count: pushed.count })
      },
      () => (emptying ? failed(false, true) : pushFailed(false, 0)),
    )
  }

  const push = () => {
    if (!session || toSend.length === 0) return
    const sending = toSend
    if (existing === 'keep' || !canEmpty) {
      void send(session, sending, null)
      return
    }
    void run(
      session,
      { step: 'reading', sent: 0, count: sending.length },
      async (ah, live, latest) => {
        const list = await loadAhList(ah)
        if (!live()) return
        if (list.kind !== 'ok') {
          failed(list.kind === 'login', true)
          return
        }
        const { entries } = list
        const proceed = () => {
          if (live()) void send(latest(), sending, entries)
        }
        if (entries.length === 0) {
          // Nothing to lose, so nothing to ask.
          return proceed
        }
        setPage({ kind: 'review' })
        return () =>
          confirmDestructive({
            title: words.emptyTitle,
            message: plural(locale, entries.length, words.emptyBody),
            confirm: words.emptyConfirm,
            cancel: t.common.actions.cancel,
            onConfirm: proceed,
          })
      },
      () => failed(false, true),
    )
  }

  const onCopied = (message: string) => toast.show({ message })

  if (page.kind === 'loading') return null

  if (page.kind === 'explain' || page.kind === 'paste') {
    const { from } = page
    const paste = page.kind === 'paste'
    return (
      <NativeSheet
        title={paste ? words.pasteTitle : words.explainTitle}
        onClose={onClose}
        maxHeight={LARGE}
        fill
        background="ground"
        leading={paste ? undefined : <SheetBack onPress={() => setPage(from)} />}
      >
        {/* Keyed, so the paste page opens at its top (`AhLinkSheet`). */}
        <SheetScroll key={page.kind}>
          {paste ? (
            <AhPaste
              onLink={login.link}
              onBack={() => setPage({ kind: 'explain', from })}
            />
          ) : (
            <AhExplain
              login={login}
              onTrouble={() => setPage({ kind: 'paste', from })}
            />
          )}
        </SheetScroll>
      </NativeSheet>
    )
  }

  if (page.kind === 'unlinked')
    return (
      <NativeSheet
        title={words.push}
        onClose={onClose}
        maxHeight={short(UNLINKED_HEIGHT)}
        fill
        background="ground"
        cancelBar
      >
        <SheetScroll>
          <View style={styles.lines}>
            <Text
              testID="ah-unlinked"
              accessibilityRole="header"
              style={[TYPE.title3, { color: tokens.ink }]}
            >
              {words.unlinkedTitle}
            </Text>
            <Text style={[TYPE.subhead, { color: tokens.muted }]}>
              {toSend.length === 0
                ? words.nothingSub
                : plural(locale, toSend.length, words.unlinkedBody)}
            </Text>
          </View>
          <Button
            testID="ah-link"
            label={words.link}
            group="kitchen"
            onPress={() => setPage({ kind: 'explain', from: page })}
          />
          {toSend.length > 0 ? (
            <View style={styles.group}>
              <SectionLabel>{words.withoutLink}</SectionLabel>
              <AhFallback items={toSend} onCopied={onCopied} />
            </View>
          ) : null}
          <NotAnAhFeature />
        </SheetScroll>
        {toast.toast}
      </NativeSheet>
    )

  if (page.kind === 'pick') {
    const { item } = page
    return (
      <NativeSheet
        title={item.title}
        onClose={onClose}
        maxHeight={LARGE}
        fill
        background="ground"
        leading={<SheetBack onPress={() => setPage({ kind: 'review' })} />}
      >
        <AhProductPicker
          item={item}
          current={loaded ? productOf(item.title) : undefined}
          onDone={() => setPage({ kind: 'review' })}
        />
      </NativeSheet>
    )
  }

  if (page.kind === 'done') {
    // At the accessibility sizes the buttons end the page, as in the review.
    const actions = (
      <View style={styles.bottom}>
        <Button
          testID="ah-open-app"
          label={words.openApp}
          variant="secondary"
          onPress={() =>
            void Linking.openURL(AH_LIST_URL).catch(() =>
              haptics.actionFailed(),
            )
          }
        />
        <Button
          testID="ah-done-close"
          label={t.actions.done}
          group="kitchen"
          onPress={onClose}
        />
      </View>
    )
    return (
      <NativeSheet
        title={words.push}
        onClose={onClose}
        maxHeight={short(DONE_HEIGHT)}
        fill
        background="ground"
      >
        <SheetScroll>
          <View style={styles.done}>
            <ModuleTile group="kitchen" glyph={UI_ICONS.Check} size="l" />
            <Text
              testID="ah-done"
              accessibilityRole="header"
              style={[TYPE.title2, styles.center, { color: tokens.ink }]}
            >
              {plural(locale, page.count, words.doneTitle)}
            </Text>
            <Text style={[TYPE.subhead, styles.center, { color: tokens.muted }]}>
              {words.doneBody}{' '}
              {existing === 'keep'
                ? words.doneKept
                : emptied
                  ? plural(locale, emptied, words.doneEmptied)
                  : null}
            </Text>
          </View>
          {large ? actions : null}
        </SheetScroll>
        {large ? null : actions}
      </NativeSheet>
    )
  }

  if (page.kind === 'failed') {
    const { login: relogin, emptying } = page
    return (
      <NativeSheet
        title={words.push}
        onClose={onClose}
        maxHeight={LARGE}
        fill
        background="ground"
      >
        <SheetScroll>
          <View style={[styles.note, { backgroundColor: tokens.surface }]}>
            <UI_ICONS.TriangleAlert
              size={20}
              color={tokens.danger}
              strokeWidth={2}
            />
            <View style={styles.noteText}>
              <Text
                testID="ah-failed"
                accessibilityRole="alert"
                style={[TYPE.bodyStrong, { color: tokens.ink }]}
              >
                {emptying ? words.emptyFailTitle : words.failTitle}
              </Text>
              {taken.current > 0 ? (
                <Text
                  testID="ah-partial"
                  style={[TYPE.subhead, { color: tokens.ink }]}
                >
                  {fmt(words.partial, {
                    done: taken.current,
                    count: taken.current + toSend.length,
                  })}
                </Text>
              ) : null}
              <Text style={[TYPE.subhead, { color: tokens.muted }]}>
                {emptying ? words.emptyFailBody : words.failBody}
              </Text>
              {emptied ? (
                <Text
                  testID="ah-emptied"
                  style={[TYPE.subhead, { color: tokens.muted }]}
                >
                  {plural(locale, emptied, words.doneEmptied)}
                </Text>
              ) : null}
            </View>
          </View>
          {toSend.length > 0 ? (
            <View style={styles.group}>
              <SectionLabel>{words.fallbackTitle}</SectionLabel>
              <AhFallback items={toSend} onCopied={onCopied} />
            </View>
          ) : null}
          <View style={styles.group}>
            <SectionLabel>{words.retryTitle}</SectionLabel>
            <InsetList>
              <InsetRow
                testID="ah-retry"
                title={t.common.actions.retry}
                chevron
                onPress={() => setPage({ kind: 'review' })}
              />
              {relogin ? (
                <InsetRow
                  testID="ah-relogin"
                  title={words.relogin}
                  subtitle={words.reloginSub}
                  chevron
                  onPress={() => setPage({ kind: 'explain', from: page })}
                />
              ) : null}
            </InsetList>
          </View>
        </SheetScroll>
        {toast.toast}
      </NativeSheet>
    )
  }

  const pushing = page.kind === 'pushing' ? page : null
  return (
    <NativeSheet
      title={words.push}
      onClose={onClose}
      maxHeight={LARGE}
      fill
      background="ground"
      cancelBar
      locked={pushing !== null}
    >
      <AhReview
        items={toSend}
        loaded={loaded}
        online={online}
        // Still there while the run that empties goes on.
        existing={canEmpty || rest === null ? existing : null}
        onExisting={(next) => {
          // VoiceOver still reaches the choice under `pointerEvents: none`.
          if (pushing) return
          if (next !== existing) haptics.selectionChanged()
          setExisting(next)
        }}
        pushing={pushing}
        scrolled={scrolled}
        onPick={(item) => setPage({ kind: 'pick', item })}
        onPush={push}
        onCopied={onCopied}
      />
      {toast.toast}
    </NativeSheet>
  )
}

/** A page that scrolls when the text is large or the phone is small. */
function SheetScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={styles.body}
    >
      {children}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  body: { gap: SPACE[4], paddingBottom: SPACE[4] },
  lines: { gap: SPACE[1], paddingHorizontal: SPACE[1] },
  group: { gap: SPACE[2] },
  note: {
    flexDirection: 'row',
    gap: SPACE[3],
    padding: SPACE[4],
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  noteText: { flex: 1, gap: SPACE[1] },
  done: { alignItems: 'center', gap: SPACE[3], paddingTop: SPACE[3] },
  center: { textAlign: 'center' },
  bottom: { gap: SPACE[2], paddingBottom: SPACE[4] },
})
