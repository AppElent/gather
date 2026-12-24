/**
 * A grocery list's body (APP-310; `designs/groceries/README.md`, "1. List"):
 * the action row, the open items in aisle sections in the list's own aisle
 * order (APP-313), and the Checked row with Put back.
 *
 * A checked item stays where it is for a moment, so a mistaken tap can be
 * tapped back, and then leaves its aisle for Checked. Checked holds what was
 * checked since the last "Clear checked"; everything checked stays in Recent.
 *
 * The action row starts shopping mode (APP-315), and opens In stock
 * (APP-314) and Recent; Shop and Recent only on a list Gather can write to.
 * A list for Albert Heijn has Naar AH there instead of Recent, which is then
 * in the ⋯ menu, and under the row when this phone last sent it (APP-1185).
 * Under it, the "Maybe needed" strip (APP-311). Under Checked, the repeating
 * items that wait for their next date: Coming back later (APP-987).
 */
import { useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'

import { type AhLastPush, ahPushWhen } from '../../features/ah/ah-last-push'
import { GroceryOfflineNotice } from '../../features/grocery-offline/sync/grocery-offline-notice'
import { haptics } from '../../feedback/haptics'
import { fmt, plural, useI18n } from '../../i18n'
import type { Glyph } from '../../theme/glyph'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SIZE, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { CompletedSection } from '../../ui/completed-section'
import { InsetList } from '../../ui/inset-list'
import { moduleHref } from '../moduleDestination'
import { SuggestionStrip } from './GrocerySuggestions'
import {
  GroceryWaitingSection,
  type WaitingRowAction,
} from './GroceryWaitingSection'
import {
  aisleSections,
  checkedOncePerName,
  inCheckedSection,
  onShoppingList,
  waitingItems,
} from './groceryList'
import { useTaskActions } from './store'
import type { Task, TaskList } from './types'

/** The narrowest phone whose action row fits Shop's icon beside Naar AH. */
const THREE_PILLS_WIDTH = 390

export function GroceryListBody({
  list,
  tasks,
  today,
  row,
  empty,
  lingering,
  onUndoable,
  onOpen,
  onItemAction,
  onNaarAh,
  lastPush = null,
}: {
  list: TaskList
  tasks: readonly Task[]
  /**
   * The Group's day: a repeating item checked off waits off the list until
   * its next due date (APP-520).
   */
  today: string
  /**
   * Items just checked that still stand in their aisle (`useLingering`); the
   * screen owns them, so its summary and Clear checked count agree.
   */
  lingering: ReadonlySet<string>
  /** One item as a row, the same row every list draws. */
  row: (task: Task) => ReactNode
  /** What the list says with nothing on it. */
  empty: ReactNode
  /** Shows a message with Undo, outside the scroll view. */
  onUndoable: (message: string, undo: () => void) => void
  /** Opens an item's own screen: a waiting item's row (APP-987). */
  onOpen: (task: Task) => void
  /** A waiting item's Move to list and Delete, as the list's sheets do them. */
  onItemAction: (task: Task, action: WaitingRowAction) => void
  /** Opens Naar AH, on a list for Albert Heijn only. */
  onNaarAh?: () => void
  /** When this phone last put the list on Mijn lijst. */
  lastPush?: AhLastPush | null
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const router = useRouter()
  const actions = useTaskActions()
  const [busy, setBusy] = useState(false)
  const g = t.tasks.grocery

  const open = tasks.filter(
    (task) => onShoppingList(task, today) || lingering.has(task.id),
  )
  const checked = checkedOncePerName(
    tasks,
    tasks.filter(
      (task) =>
        !lingering.has(task.id) &&
        inCheckedSection(task, list.checkedClearedAt),
    ),
  )
  const sections = aisleSections(open, list.aisleOrder)
  // Three pills on one row: on a small phone Shop is down to its word.
  const { width } = useWindowDimensions()
  const slim = onNaarAh !== undefined && width < THREE_PILLS_WIDTH
  const waiting = waitingItems(tasks, today)

  const when = lastPush
    ? ahPushWhen(lastPush.at, Date.now(), locale, g.suggestions.ago)
    : ''
  const lastPushLine = plural(locale, lastPush?.count ?? 0, {
    one: fmt(g.ah.lastPush.one, { when }),
    other: fmt(g.ah.lastPush.other, { when }),
  })

  // Each checked item comes back as an open copy, so what was bought stays
  // in the history the suggestions learn from (APP-427); its checked row
  // then leaves Checked, which shows no name that is open.
  const putBackAll = () => {
    const ids = checked.map((task) => task.id)
    setBusy(true)
    actions
      .putBackChecked(list.id, ids)
      .then((added) => {
        haptics.itemSaved()
        onUndoable(plural(locale, added.length, g.putBackDone), () => {
          void actions
            .removePutBack(list.id, added)
            .catch(() => haptics.actionFailed())
        })
      })
      .catch(() => haptics.actionFailed())
      .finally(() => setBusy(false))
  }

  return (
    <>
      <GroceryOfflineNotice />
      <View style={styles.actions}>
        {/* Shopping checks items off, and Recent puts them back onto this
            list, so a list Gather cannot write to (a linked one) has
            neither, as it has no composer bar. */}
        {list.writable ? (
          <Pressable
            testID="grocery-shop"
            accessibilityRole="button"
            accessibilityLabel={g.shopping.start}
            onPress={() =>
              router.push(
                moduleHref('/all/groceries/shop', { listId: list.id }),
              )
            }
            style={({ pressed }) => [
              styles.pill,
              styles.shop,
              onNaarAh ? styles.narrow : null,
              { backgroundColor: tokens.accent, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            {slim ? null : (
              <UI_ICONS.Cart
                size={18}
                color={tokens.onAccent}
                strokeWidth={2.2}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            )}
            <Text style={[styles.shopLabel, { color: tokens.onAccent }]}>
              {g.shopping.start}
            </Text>
          </Pressable>
        ) : null}
        {onNaarAh ? (
          <ActionPill
            testID="grocery-naar-ah"
            glyph={UI_ICONS.ArrowUpRight}
            label={g.ah.push}
            accessibilityLabel={g.ah.pushLabel}
            narrow
            onPress={onNaarAh}
          />
        ) : null}
        <ActionPill
          testID="grocery-in-stock"
          narrow={onNaarAh !== undefined}
          glyph={UI_ICONS.House}
          label={t.kitchen.inStock.title}
          onPress={() => router.push(moduleHref('/all/groceries/in-stock'))}
        />
        {list.writable && !onNaarAh ? (
          <ActionPill
            testID="grocery-recent"
            glyph={UI_ICONS.Clock}
            label={g.recent.title}
            onPress={() =>
              router.push(
                moduleHref('/all/groceries/recent', { listId: list.id }),
              )
            }
          />
        ) : null}
      </View>

      {onNaarAh && lastPush ? (
        <View testID="grocery-last-push" style={styles.lastPush}>
          <UI_ICONS.Check
            size={14}
            color={tokens.muted}
            strokeWidth={2.4}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[styles.lastPushText, { color: tokens.muted }]}>
            {lastPushLine}
          </Text>
        </View>
      ) : null}

      <SuggestionStrip list={list} onUndoable={onUndoable} />

      {sections.map(({ aisle, tasks: rows }) => (
        <View key={aisle} style={styles.section} testID={`aisle-${aisle}`}>
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={plural(locale, rows.length, {
              one: fmt(g.aisleSection.one, { aisle: g.aisles[aisle] }),
              other: fmt(g.aisleSection.other, { aisle: g.aisles[aisle] }),
            })}
            style={styles.sectionHead}
          >
            <Text style={[styles.sectionLabel, { color: tokens.muted }]}>
              {g.aisles[aisle]}
            </Text>
            <Text style={[styles.sectionAside, { color: tokens.muted }]}>
              {rows.length}
            </Text>
          </View>
          <InsetList>{rows.map(row)}</InsetList>
        </View>
      ))}

      {open.length === 0 && checked.length === 0 ? (
        <InsetList>{empty}</InsetList>
      ) : null}

      <CompletedSection
        count={checked.length}
        group="kitchen"
        label={g.checked}
        testID="grocery-checked"
        action={
          list.writable
            ? {
                label: g.putBackAll,
                accessibilityLabel: plural(
                  locale,
                  checked.length,
                  g.putBackAllLabel,
                ),
                onPress: putBackAll,
                disabled: busy,
                testID: 'grocery-put-back-all',
              }
            : undefined
        }
      >
        <InsetList>{checked.map(row)}</InsetList>
      </CompletedSection>

      <GroceryWaitingSection
        tasks={waiting}
        today={today}
        writable={list.writable}
        onOpen={onOpen}
        onAction={onItemAction}
        onUndoable={onUndoable}
      />
    </>
  )
}

/** A pill in the action row: a glyph and a word, on the surface. */
function ActionPill({
  testID,
  glyph: Icon,
  label,
  accessibilityLabel = label,
  narrow = false,
  onPress,
}: {
  testID: string
  glyph: Glyph
  label: string
  accessibilityLabel?: string
  /** Less air beside the word, where the row has a third pill to fit. */
  narrow?: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        narrow ? styles.narrow : null,
        {
          backgroundColor: pressed ? tokens.surface2 : tokens.surface,
          borderColor: tokens.hair,
        },
      ]}
    >
      <Icon
        size={18}
        color={tokens.ink}
        strokeWidth={2.2}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text style={[styles.pillLabel, { color: tokens.ink }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE[2] },
  pill: {
    minHeight: SIZE.hitMin,
    paddingHorizontal: SPACE[4],
    borderRadius: RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  narrow: { paddingHorizontal: SPACE[3] },
  pillLabel: { ...TYPE.body },
  lastPush: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE[1],
  },
  lastPushText: { ...TYPE.footnote, flexShrink: 1 },
  /** Shopping mode's pill: the Kitchen primary, filling the row's rest. */
  shop: { flexGrow: 1, justifyContent: 'center', borderWidth: 0, gap: SPACE[2] },
  shopLabel: { ...TYPE.bodyStrong },
  section: { gap: SPACE[2] },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACE[2],
    paddingHorizontal: SPACE[1],
  },
  sectionLabel: { ...TYPE.footnoteStrong, flexShrink: 1 },
  sectionAside: { ...TYPE.footnote, ...TABULAR },
})
