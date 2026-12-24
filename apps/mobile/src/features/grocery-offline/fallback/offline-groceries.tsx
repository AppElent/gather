/**
 * The auth gate's offline groceries (APP-1255, ADR-0057): the grocery lists
 * saved on this phone, for the shop, when Gather opened without signal.
 *
 * It reads the saved copy and writes the outbox, and nothing else: no Convex
 * call, no router, no Group. Check, uncheck, put back from Recent and a free
 * text add, the only changes Groceries takes offline. When Convex
 * authenticates, the gate replaces it with the normal screens, and the app
 * sends what waits.
 */
import { todayIn } from '@gather/core/civil-date'
import { formatGroceryAmount, type GroceryUnit } from '@gather/core/groceries'
import { asksAboutSubtasks } from '@gather/core/subtasks'
import { type ReactNode, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptics } from '../../../feedback/haptics'
import { fmt, useI18n } from '../../../i18n'
import { askCompleteSubtasks } from '../../../modules/tasks/completeTask'
import { UI_ICONS } from '../../../theme/icons'
import { RADIUS, SIZE, SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import { Button } from '../../../ui/button'
import { useHideSplash } from '../../../useHideSplash'
import { offlineBanner } from '../sync/grocery-offline-notice'
import { changesOf, isOfflineId, MAX_ADD_LENGTH } from '../sync/grocery-outbox'
import { offlineLists, offlineListView } from './offline-groceries-view'
import type { OfflineGroceries as Offline } from './use-offline-groceries'

type Row = {
  _id: string
  title: string
  done: boolean
  quantity?: number
  unit?: string
  category?: string
  repeat?: unknown
  dueDate?: string
}

export function OfflineGroceries({
  offline,
  onRetry,
  retrying,
  header,
}: {
  offline: Offline
  onRetry: () => void
  retrying: boolean
  /** Above the title: the switch to the Loyalty cards, when there are some. */
  header?: ReactNode
}) {
  const tokens = useTokens('kitchen')
  const insets = useSafeAreaInsets()
  const onLayout = useHideSplash()
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.offline
  const copy = offline.copy
  const lists = copy ? offlineLists(copy) : []
  const [chosen, setChosen] = useState<string | null>(null)
  const listId = lists.find((list) => list._id === chosen)?._id ?? lists[0]?._id
  const view = copy && listId ? offlineListView(copy, listId, offline.changes, todayIn(copy.timeZone))
      : undefined
  const [draft, setDraft] = useState('')
  const waiting = copy ? changesOf(offline.changes, copy.groupId).length : 0
  const amount = (row: Row) =>
    formatGroceryAmount(
      row.quantity,
      row.unit as GroceryUnit | undefined,
      locale,
      t.tasks.grocery.units,
    )

  const toggle = (row: Row) => {
    if (!listId || isOfflineId(row._id)) return
    const send = (withSubtasks: boolean) => {
      const kept = offline.enqueue({
        listId,
        title: row.title,
        change: row.done
          ? { kind: 'uncheck', taskId: row._id }
          : {
              kind: 'check',
              taskId: row._id,
              ...(withSubtasks ? { withSubtasks: true as const } : {}),
              ...(row.repeat ? { occurrence: row.dueDate ?? null } : {}),
            },
        ...(!row.done && row.repeat ? { repeats: true as const } : {}),
      })
      if (kept) haptics.selectionChanged()
      else haptics.actionFailed()
    }
    // Open subtasks ask first, as on the list itself (`docs/contracts/tasks.md`).
    const progress = view?.subtasks[row._id]
    if (asksAboutSubtasks({ done: row.done, repeat: row.repeat ?? undefined }, progress))
      askCompleteSubtasks({ title: row.title, subtasks: progress }, t, send)
    else send(false)
  }
  const putBack = (row: Row) => {
    if (!listId) return
    const kept = offline.enqueue({
      listId,
      title: row.title,
      ...(row.quantity !== undefined ? { quantity: row.quantity } : {}),
      ...(row.unit ? { unit: row.unit } : {}),
      ...(row.category ? { category: row.category } : {}),
      change: { kind: 'putBack', taskId: row._id, listId },
    })
    if (kept) haptics.selectionChanged()
    else haptics.actionFailed()
  }
  const add = () => {
    const text = draft.trim().slice(0, MAX_ADD_LENGTH)
    if (!listId || !text) return
    // Not kept on the phone: the line stays in the field.
    if (!offline.enqueue({ listId, title: text, change: { kind: 'add', listId, text } })) {
      haptics.actionFailed()
      return
    }
    haptics.itemSaved()
    setDraft('')
  }

  return (
    <View
      testID="grocery-offline-fallback"
      onLayout={onLayout}
      style={[styles.fill, { backgroundColor: tokens.ground }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 },
        ]}
      >
        {header}
        <Text accessibilityRole="header" style={[TYPE.title2, { color: tokens.ink }]}>
          {view?.list.name ?? t.modules.byId.groceries.label}
        </Text>

        <View
          testID="grocery-offline-banner"
          accessibilityLiveRegion="polite"
          style={[styles.notice, { backgroundColor: tokens.surface2 }]}
        >
          <View style={styles.noticeLine}>
            <UI_ICONS.CloudOff
              size={16}
              color={tokens.muted}
              strokeWidth={2}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[TYPE.footnote, { color: tokens.ink }]}>
              {offlineBanner(t, locale, waiting)}
            </Text>
          </View>
          <Button
            label={t.gate.retry}
            variant="secondary"
            busy={retrying}
            disabled={retrying}
            onPress={onRetry}
            testID="grocery-offline-retry"
          />
        </View>

        {lists.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chips}>
              {lists.map((list) => {
                const selected = list._id === listId
                return (
                  <Pressable
                    key={list._id}
                    testID={`grocery-offline-list-${list._id}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => setChosen(list._id)}
                    style={[
                      styles.chip,
                      { backgroundColor: selected ? tokens.accent : tokens.surface },
                    ]}
                  >
                    <Text
                      style={[
                        TYPE.subhead,
                        { color: selected ? tokens.onAccent : tokens.ink },
                      ]}
                    >
                      {list.name}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </ScrollView>
        ) : null}

        <View style={[styles.addRow, { backgroundColor: tokens.surface }]}>
          <TextInput
            testID="grocery-offline-add"
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            placeholder={words.addPlaceholder}
            placeholderTextColor={tokens.muted}
            returnKeyType="done"
            submitBehavior="submit"
            maxLength={MAX_ADD_LENGTH}
            accessibilityLabel={words.addPlaceholder}
            style={[TYPE.body, styles.addInput, { color: tokens.ink }]}
          />
          <Pressable
            testID="grocery-offline-add-button"
            accessibilityRole="button"
            accessibilityLabel={words.add}
            accessibilityState={{ disabled: !draft.trim() }}
            disabled={!draft.trim()}
            onPress={add}
            hitSlop={8}
            style={styles.addButton}
          >
            <Text
              style={[
                TYPE.bodyStrong,
                { color: draft.trim() ? tokens.accentText : tokens.muted },
              ]}
            >
              {words.add}
            </Text>
          </Pressable>
        </View>

        {view && view.open === 0 ? (
          <Text style={[TYPE.subhead, styles.empty, { color: tokens.muted }]}>
            {words.emptyList}
          </Text>
        ) : null}

        {view?.sections.map(({ aisle, rows }) => (
          <View key={aisle} style={styles.section}>
            <Text
              accessibilityRole="header"
              style={[TYPE.footnote, styles.heading, { color: tokens.muted }]}
            >
              {t.tasks.grocery.aisles[aisle as keyof typeof t.tasks.grocery.aisles]}
            </Text>
            <View style={[styles.group, { backgroundColor: tokens.surface }]}>
              {rows.map((row, index) => (
                <OfflineRow
                  key={row._id}
                  row={row}
                  amount={amount(row)}
                  last={index === rows.length - 1}
                  onPress={() => toggle(row)}
                />
              ))}
            </View>
          </View>
        ))}

        {view && view.checked.length > 0 ? (
          <View style={styles.section}>
            <Text
              accessibilityRole="header"
              style={[TYPE.footnote, styles.heading, { color: tokens.muted }]}
            >
              {words.checkedSection}
            </Text>
            <View style={[styles.group, { backgroundColor: tokens.surface }]}>
              {view.checked.map((row, index) => (
                <OfflineRow
                  key={row._id}
                  row={row}
                  amount={amount(row)}
                  last={index === view.checked.length - 1}
                  onPress={() => toggle(row)}
                />
              ))}
            </View>
          </View>
        ) : null}

        {view && view.recent.length > 0 ? (
          <View style={styles.section}>
            <Text
              accessibilityRole="header"
              style={[TYPE.footnote, styles.heading, { color: tokens.muted }]}
            >
              {words.recentSection}
            </Text>
            <View style={[styles.group, { backgroundColor: tokens.surface }]}>
              {view.recent.map((row, index) => (
                <Pressable
                  key={row._id}
                  testID={`grocery-offline-recent-${row._id}`}
                  accessibilityRole="button"
                  accessibilityLabel={fmt(words.putBack, { name: row.title })}
                  onPress={() => putBack({ ...row, done: true })}
                  style={({ pressed }) => [
                    styles.row,
                    rowEdge(index === view.recent.length - 1, tokens.hair),
                    pressed && { backgroundColor: tokens.surface2 },
                  ]}
                >
                  <UI_ICONS.Plus
                    size={20}
                    color={tokens.accentText}
                    strokeWidth={2.2}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={[TYPE.body, styles.title, { color: tokens.ink }]}>
                    {row.title}
                  </Text>
                  <Text style={[TYPE.body, TABULAR, { color: tokens.muted }]}>
                    {amount({ ...row, done: true }) ?? ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  )
}

function OfflineRow({
  row,
  amount,
  last,
  onPress,
}: {
  row: Row
  amount: string | null | undefined
  last: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const waiting = isOfflineId(row._id)
  return (
    <Pressable
      testID={`grocery-offline-row-${row._id}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: row.done, disabled: waiting }}
      accessibilityLabel={[row.title, amount].filter(Boolean).join(', ')}
      disabled={waiting}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        rowEdge(last, tokens.hair),
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      <View
        style={[
          styles.box,
          row.done
            ? { backgroundColor: tokens.accent, borderColor: tokens.accent }
            : { borderColor: tokens.muted },
        ]}
      >
        {row.done ? (
          <UI_ICONS.Check size={14} color={tokens.onAccent} strokeWidth={3} />
        ) : null}
      </View>
      <View style={styles.title}>
        <Text
          style={[
            TYPE.body,
            {
              color: row.done ? tokens.muted : tokens.ink,
              textDecorationLine: row.done ? 'line-through' : 'none',
            },
          ]}
        >
          {row.title}
        </Text>
        {waiting ? (
          <Text style={[TYPE.footnote, { color: tokens.muted }]}>
            {t.tasks.grocery.offline.waiting}
          </Text>
        ) : null}
      </View>
      {amount ? (
        <Text style={[TYPE.body, TABULAR, { color: tokens.muted }]}>{amount}</Text>
      ) : null}
    </Pressable>
  )
}

const rowEdge = (last: boolean, hair: string) => ({
  borderBottomColor: hair,
  borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
})

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: SPACE[4], gap: SPACE[4] },
  notice: { borderRadius: RADIUS.card, padding: 14, gap: 12 },
  noticeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[2],
  },
  chips: { flexDirection: 'row', gap: SPACE[2] },
  chip: {
    minHeight: SIZE.hitMin,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    paddingLeft: 14,
    paddingRight: SPACE[2],
    minHeight: 48,
  },
  addInput: { flex: 1, paddingVertical: 12 },
  addButton: {
    minHeight: SIZE.hitMin,
    justifyContent: 'center',
    paddingHorizontal: SPACE[2],
  },
  empty: { textAlign: 'center' },
  section: { gap: 6 },
  heading: { textTransform: 'uppercase', paddingHorizontal: SPACE[1] },
  group: { borderRadius: RADIUS.card, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, gap: 2 },
})
