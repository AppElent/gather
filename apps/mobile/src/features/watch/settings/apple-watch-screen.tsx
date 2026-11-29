/**
 * Settings › Apple Watch (APP-658, `designs/watch/Phone.dc.html`): the paired
 * watch and when it was last seen, the Group and grocery list it shows, and
 * Ontkoppelen, which asks first.
 *
 * There is no Pair button while nothing was unpaired: the watch is paired by
 * itself once Gather is on it (`watch-pairing-provider.tsx`). After
 * Ontkoppelen the screen offers to pair again, because pairing by itself
 * would undo the choice.
 */
import Watch from 'lucide-react-native/icons/watch'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'

import { api, type Id } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { confirmDestructive } from '../../../feedback/confirmDestructive'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, useI18n } from '../../../i18n'
import { groceryListsOf } from '../../../modules/tasks/groceryList'
import { showActionSheet } from '../../../observability/native-presentation'
import { glyph } from '../../../theme/glyph'
import { SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { InsetList, InsetRow } from '../../../ui/inset-list'
import { SettingsGroup, SettingsPage } from '../../../ui/settings-page'
import { watchReady } from '../pairing/watch-pairing-plan'
import { useWatchPairing } from '../pairing/watch-pairing-provider'
import { seenLine } from './seen-line'

const WatchGlyph = glyph(Watch, 'applewatch')

export function AppleWatchScreen() {
  const { t, locale } = useI18n()
  const words = t.watch
  const tokens = useTokens()
  // The watch tile wears the teal of the design (`designs/watch/Phone.dc.html`).
  const tile = useTokens('kitchen')
  const { group, groups } = useGroup()
  const {
    watch,
    pairing,
    device,
    optedOut,
    busy,
    failed,
    failedAction,
    choose,
    unpair,
    retry,
  } =
    useWatchPairing()

  const watchGroup = groups.find((each) => each._id === pairing?.groupId)
  const lists = useQuery(api.taskLists.list, watchGroup ? { groupSlug: watchGroup.slug } : 'skip')
  // Only lists Gather keeps itself: the watch writes to them (`watch.pair`).
  const groceryLists = groceryListsOf(lists ?? []).filter((list) => list.provider === 'local')
  const listName =
    groceryLists.find((list) => list._id === pairing?.groceryListId)?.name ?? words.defaultList

  const failure = failed ? (
    <View style={styles.failure}>
      <Text style={[styles.failureText, { color: tokens.danger }]}>{words.failed}</Text>
      <InsetList>
        <InsetRow
          testID="watch-retry"
          title={words.retry}
          onPress={failedAction === 'unpair' ? () => void unpair() : retry}
        />
      </InsetList>
    </View>
  ) : null

  if (pairing === undefined)
    return (
      <SettingsPage title={words.title} testID="watch-settings">
        <ActivityIndicator accessibilityLabel={t.actions.loading} style={styles.loading} />
      </SettingsPage>
    )

  if (!pairing || !watchGroup) {
    const pairingNow = busy && watchReady(watch) && !optedOut
    return (
      <SettingsPage title={words.title} testID="watch-settings">
        <View style={styles.empty}>
          <WatchGlyph size={56} color={tokens.muted} />
          <Text style={[styles.emptyTitle, { color: tokens.ink }]}>
            {pairingNow
              ? fmt(words.pairing, { group: group.name })
              : optedOut
                ? words.unpaired.title
                : words.notPaired.title}
          </Text>
          {pairingNow ? (
            <ActivityIndicator accessibilityLabel={t.actions.loading} />
          ) : (
            <Text style={[styles.emptyBody, { color: tokens.muted }]}>
              {optedOut ? words.unpaired.body : fmt(words.notPaired.body, { group: group.name })}
            </Text>
          )}
        </View>
        {optedOut && !failed ? (
          <InsetList>
            <InsetRow testID="watch-pair-again" title={words.unpaired.action} onPress={retry} />
          </InsetList>
        ) : null}
        {failure}
      </SettingsPage>
    )
  }

  function pickGroup() {
    const options = groups.map((each) => each.name)
    showActionSheet(
      {
        title: words.chooseGroup,
        options: [...options, t.common.actions.cancel],
        cancelButtonIndex: options.length,
      },
      (index) => {
        const next = groups[index]
        if (next && next._id !== pairing?.groupId) void choose(next._id, null)
      },
    )
  }

  function pickList() {
    const options = [words.defaultList, ...groceryLists.map((list) => list.name)]
    showActionSheet(
      {
        title: words.chooseList,
        options: [...options, t.common.actions.cancel],
        cancelButtonIndex: options.length,
      },
      (index) => {
        if (!pairing || index >= options.length) return
        const next = index === 0 ? null : (groceryLists[index - 1]?._id as Id<'taskLists'>)
        if (next !== pairing.groceryListId)
          void choose(pairing.groupId as Id<'groups'>, next)
      },
    )
  }

  return (
    <SettingsPage title={words.title} testID="watch-settings">
      <InsetList>
        <InsetRow
          testID="watch-device"
          title={words.name}
          subtitle={seenLine(words, device, { now: Date.now(), locale })}
          leading={
            <View style={[styles.tile, { backgroundColor: tile.accent }]}>
              <WatchGlyph size={16} color={tile.onAccent} />
            </View>
          }
          trailing={busy ? <ActivityIndicator accessibilityLabel={t.actions.loading} /> : undefined}
        />
      </InsetList>

      <SettingsGroup title={words.onTheWatch} footer={words.footer}>
        <InsetRow
          testID="watch-group"
          title={words.group}
          trailing={<Value>{watchGroup.name}</Value>}
          chevron
          onPress={busy ? undefined : pickGroup}
        />
        <InsetRow
          testID="watch-list"
          title={words.groceryList}
          trailing={<Value>{listName}</Value>}
          chevron
          onPress={busy ? undefined : pickList}
        />
      </SettingsGroup>

      {failure}

      <SettingsGroup footer={words.unpairNote}>
        <InsetRow
          testID="watch-unpair"
          accessibilityLabel={words.unpair}
          onPress={
            busy
              ? undefined
              : () =>
                  confirmDestructive({
                    title: words.unpairTitle,
                    message: words.unpairBody,
                    confirm: words.unpair,
                    cancel: t.common.actions.cancel,
                    onConfirm: () => void unpair(),
                  })
          }
        >
          <Text style={[styles.unpair, { color: tokens.danger }]}>{words.unpair}</Text>
        </InsetRow>
      </SettingsGroup>
    </SettingsPage>
  )
}

function Value({ children }: { children: string }) {
  const tokens = useTokens()
  return (
    <Text numberOfLines={1} style={[styles.value, { color: tokens.muted }]}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  loading: { paddingVertical: SPACE[6] },
  empty: {
    alignItems: 'center',
    gap: SPACE[3],
    paddingHorizontal: SPACE[5],
    paddingTop: SPACE[6] * 2,
  },
  emptyTitle: { ...TYPE.bodyStrong, textAlign: 'center' },
  emptyBody: { ...TYPE.subhead, textAlign: 'center' },
  tile: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: { ...TYPE.body, maxWidth: 170 },
  unpair: { ...TYPE.body, textAlign: 'center' },
  failure: { gap: SPACE[2] },
  failureText: { ...TYPE.footnote, paddingHorizontal: 4 },
})
