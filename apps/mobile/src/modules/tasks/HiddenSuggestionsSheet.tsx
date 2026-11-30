/**
 * The names hidden from one grocery list's "Maybe needed" strip (APP-568;
 * `designs/groceries/suggestions-568_final.md`, artboard `G568-Hidden`),
 * from the row in the list's ⋯ menu. One row per name with "Show again", and
 * "Show all again" under them. A name is hidden by pressing and holding it on
 * the strip; it belongs to this list only (`taskLists.hiddenSuggestions`).
 * Only the name is stored, so a row shows only the name.
 */
import { capitalise } from '@gather/core/groceries'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { haptics } from '../../feedback/haptics'
import { fmt, useI18n } from '../../i18n'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, useInsetSeparator } from '../../ui/inset-list'
import { useGroceryHabits, useTaskActions } from './store'
import type { TaskList } from './types'

export function HiddenSuggestionsSheet({
  list,
  onClose,
  onAllShown,
}: {
  list: TaskList
  onClose: () => void
  /** After "Show all again": the sheet closes and the screen says so. */
  onAllShown: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.tasks.grocery.suggestions.hiddenList
  const actions = useTaskActions()
  const habits = useGroceryHabits(list.id)
  // Names shown again leave the sheet at once; the server's answer then
  // leaves them out for good.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const stored = habits?.hidden
  const hidden = (stored ?? []).filter((name) => !gone.has(name.key))
  // Once the server no longer has a name, it leaves the gone set, so a name
  // another member hides again shows here at once.
  useEffect(() => {
    if (!stored) return
    setGone((keys) => {
      const still = [...keys].filter((key) =>
        stored.some((name) => name.key === key),
      )
      return still.length === keys.size ? keys : new Set(still)
    })
  }, [stored])

  const leave = (key: string, leaving: boolean) =>
    setGone((keys) => {
      const next = new Set(keys)
      if (leaving) next.add(key)
      else next.delete(key)
      return next
    })

  const showAgain = (name: { key: string; title: string }) => {
    leave(name.key, true)
    // By its stored key: a key is not always its own key again (APP-568).
    actions.unhideSuggestionKey(list.id, name.key).then(
      () => {
        haptics.selectionChanged()
        if (hidden.length === 1) onClose()
      },
      () => {
        leave(name.key, false)
        haptics.actionFailed()
      },
    )
  }

  const showAll = () => {
    actions.unhideAllSuggestions(list.id).then(
      () => {
        haptics.itemSaved()
        onAllShown()
      },
      () => haptics.actionFailed(),
    )
  }

  return (
    <NativeSheet
      title={words.title}
      onClose={onClose}
      background="ground"
      maxHeight={0.94}
      fill
      doneBar
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        testID="hidden-suggestions"
      >
        <Text style={[styles.intro, { color: tokens.muted }]}>
          {fmt(words.intro, { list: list.name })}
        </Text>
        {hidden.length > 0 ? (
          <>
            <InsetList>
              {hidden.map((name) => (
                <HiddenRow
                  key={name.key}
                  title={capitalise(name.title)}
                  onShowAgain={() => showAgain(name)}
                />
              ))}
            </InsetList>
            <Pressable
              testID="hidden-suggestions-show-all"
              accessibilityRole="button"
              onPress={showAll}
              style={({ pressed }) => [
                styles.showAll,
                {
                  backgroundColor: pressed ? tokens.surface2 : tokens.surface,
                },
              ]}
            >
              <Text style={[styles.showAllLabel, { color: tokens.accentText }]}>
                {words.showAll}
              </Text>
            </Pressable>
          </>
        ) : null}
        <Text style={[styles.footer, { color: tokens.muted }]}>
          {words.footer}
        </Text>
      </ScrollView>
    </NativeSheet>
  )
}

function HiddenRow({
  title,
  onShowAgain,
}: {
  title: string
  onShowAgain: () => void
}) {
  const tokens = useTokens('kitchen')
  const tint = tokens.tintOf('kitchen')
  const { t } = useI18n()
  const words = t.tasks.grocery.suggestions.hiddenList
  const separator = useInsetSeparator()
  return (
    <View style={[styles.row, separator]}>
      <Text style={[styles.name, { color: tokens.ink }]}>{title}</Text>
      <Pressable
        testID={`hidden-suggestion-${title}`}
        accessibilityRole="button"
        accessibilityLabel={fmt(words.showAgainName, { name: title })}
        onPress={onShowAgain}
        hitSlop={4}
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: tint.wash, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Text style={[styles.pillLabel, { color: tint.text }]}>
          {words.showAgain}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  body: { gap: SPACE[4] },
  intro: { ...TYPE.subhead, paddingHorizontal: SPACE[1] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 56,
    paddingVertical: SPACE[2],
    paddingLeft: 14,
    paddingRight: 14,
  },
  name: { ...TYPE.body, flex: 1 },
  pill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
    justifyContent: 'center',
  },
  pillLabel: { ...TYPE.subhead, fontWeight: '700' },
  showAll: {
    minHeight: SIZE.rowMin,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  showAllLabel: { ...TYPE.body },
  footer: { ...TYPE.footnote, paddingHorizontal: SPACE[1] },
})
