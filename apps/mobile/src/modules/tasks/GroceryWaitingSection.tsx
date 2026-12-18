/**
 * "Coming back later" (APP-987; `designs/groceries/waiting-repeats_final.md`,
 * states 1 to 11): a grocery list's repeating items that wait off the list
 * for their next date, under Checked, collapsed on every open.
 *
 * A row is not checked here, so it has a repeat disc rather than a check
 * ring. Tap opens the item; the plus puts it on today's list; hold (and the
 * swipes, and VoiceOver's actions) offers the rest. A list Gather may not
 * write to keeps Open only.
 */
import type { MenuAction } from '@expo/ui/community/menu'
import { useRef } from 'react'
import {
  type AccessibilityActionEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import ReanimatedSwipeable, {
  type SwipeableMethods,
  SwipeDirection,
} from 'react-native-gesture-handler/ReanimatedSwipeable'

import { NativeContextMenu } from '../../components/NativeContextMenu'
import { useTrailingPanel } from '../../components/SwipeableRow'
import { haptics } from '../../feedback/haptics'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { SIZE, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { CompletedSection } from '../../ui/completed-section'
import { InsetList, useInsetSeparator } from '../../ui/inset-list'
import { useGroceryAmountText } from './GroceryFields'
import { repeatInSentence, waitingWhen } from './groceryList'
import { TASK_ICONS } from './icons'
import type { Task } from './types'
import { useWaitingActions, type WaitingNews } from './waiting'

/** The repeat disc, as Checked's check disc. */
const DISC = 24
/** The plus, and its size at the largest text sizes (state 9). */
const PLUS = 36
const PLUS_LARGE = 52
/** From here the amount moves under the meta (state 9). */
const LARGE_TEXT = 1.5

/** What a row's hold menu can ask the list for beyond its own actions. */
export type WaitingRowAction = 'move' | 'delete'

export function GroceryWaitingSection({
  tasks,
  today,
  writable,
  onOpen,
  onAction,
  onUndoable,
}: {
  /** The list's waiting items, soonest first (`waitingItems`). */
  tasks: readonly Task[]
  /** The Group's day. */
  today: string
  writable: boolean
  onOpen: (task: Task) => void
  /** Move to another list and Delete, which the list's own sheets do. */
  onAction: (task: Task, action: WaitingRowAction) => void
  onUndoable: (message: string, undo: () => void) => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const w = t.tasks.grocery.waiting
  const actions = useWaitingActions()

  const tell = (news: WaitingNews | null) => {
    if (news) onUndoable(news.message, news.undo)
  }

  return (
    <CompletedSection
      count={tasks.length}
      group="kitchen"
      label={w.title}
      glyph={TASK_ICONS.Repeat}
      testID="grocery-waiting"
    >
      <InsetList testID="grocery-waiting-list">
        {tasks.map((task) => (
          <WaitingRow
            key={task.id}
            task={task}
            today={today}
            writable={writable}
            onOpen={() => onOpen(task)}
            onBringBack={() => void actions.bringBack(task).then(tell)}
            onStop={() => void actions.stop(task).then(tell)}
            onAction={(action) => onAction(task, action)}
          />
        ))}
      </InsetList>
      <Text style={[styles.footnote, { color: tokens.muted }]}>
        {w.footnote}
      </Text>
    </CompletedSection>
  )
}

function WaitingRow({
  task,
  today,
  writable,
  onOpen,
  onBringBack,
  onStop,
  onAction,
}: {
  task: Task
  today: string
  writable: boolean
  onOpen: () => void
  onBringBack: () => void
  onStop: () => void
  onAction: (action: WaitingRowAction) => void
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const w = t.tasks.grocery.waiting
  const separator = useInsetSeparator()
  const amountText = useGroceryAmountText()
  const { fontScale } = useWindowDimensions()
  const swipe = useRef<SwipeableMethods | null>(null)
  const deletePanel = useTrailingPanel()
  const large = fontScale >= LARGE_TEXT
  const plusSize = large ? PLUS_LARGE : PLUS

  const when = task.dueDate ? waitingWhen(task.dueDate, today, locale, w) : ''
  const repeat = task.repeat
    ? repeatInSentence(task.repeat, t.tasks.repeat.summary, locale)
    : ''
  const meta = fmt(w.meta, { when, repeat })
  const amount = amountText(task.quantity, task.unit)
  const spoken = [fmt(w.row, { name: task.title, when, repeat }), amount]
    .filter(Boolean)
    .join(', ')

  // Open, and the two waiting actions, then the list's own; no check here,
  // since the item is not on the list to check (state 3).
  const waitingActions: MenuAction[] = [
    { id: 'open', title: w.open, image: 'arrow.up.right.square' },
  ]
  const listActions: MenuAction[] = []
  if (writable) {
    waitingActions.push(
      { id: 'bring-back', title: w.bringBack, image: 'plus.circle' },
      { id: 'stop', title: w.stop, image: 'repeat' },
    )
    listActions.push(
      { id: 'move', title: t.tasks.list.moveToList, image: 'tray' },
      {
        id: 'delete',
        title: t.common.actions.delete,
        image: 'trash',
        attributes: { destructive: true },
      },
    )
  }
  const menuActions: MenuAction[] = [
    {
      id: 'waiting',
      title: '',
      displayInline: true,
      subactions: waitingActions,
    },
    ...listActions,
  ]

  const run = (id: string) => {
    if (id === 'open') onOpen()
    if (id === 'bring-back') onBringBack()
    if (id === 'stop') onStop()
    if (id === 'move' || id === 'delete') onAction(id)
  }

  const amountLabel = amount ? (
    <Text style={[styles.amount, { color: tokens.muted }]}>{amount}</Text>
  ) : null

  const row = (
    <View
      testID={`waiting-${task.id}`}
      style={[styles.row, { backgroundColor: tokens.surface }]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.disc, { backgroundColor: tokens.surface2 }]}
      >
        <TASK_ICONS.Repeat size={13} color={tokens.muted} strokeWidth={2.4} />
      </View>
      <View style={[styles.rest, separator]}>
        <Pressable
          testID={`waiting-open-${task.id}`}
          accessibilityRole="button"
          accessibilityLabel={spoken}
          accessibilityActions={[
            ...(writable
              ? [
                  { name: 'bring-back', label: w.bringBack },
                  { name: 'stop', label: w.stop },
                  // The swiped-open Delete is hidden while closed (APP-1793).
                  { name: 'delete', label: t.common.actions.delete },
                ]
              : []),
            { name: 'open', label: w.open },
          ]}
          onAccessibilityAction={(event: AccessibilityActionEvent) =>
            run(event.nativeEvent.actionName)
          }
          android_ripple={{ color: tokens.surface2 }}
          onPress={onOpen}
          style={({ pressed }) => [
            styles.open,
            pressed &&
              Platform.OS !== 'android' && { backgroundColor: tokens.surface2 },
          ]}
        >
          <View style={styles.text}>
            <Text style={[styles.name, { color: tokens.ink }]}>
              {task.title}
            </Text>
            <Text style={[styles.meta, { color: tokens.muted }]}>{meta}</Text>
            {large ? amountLabel : null}
          </View>
          {large ? null : amountLabel}
        </Pressable>
        {writable ? (
          <Pressable
            testID={`waiting-bring-back-${task.id}`}
            accessibilityRole="button"
            accessibilityLabel={fmt(w.bringBackItem, { name: task.title })}
            hitSlop={Math.max(0, (SIZE.hitMin - plusSize) / 2)}
            onPress={onBringBack}
            style={({ pressed }) => [
              styles.plus,
              {
                width: plusSize,
                height: plusSize,
                borderRadius: plusSize / 2,
                backgroundColor: tokens.surface2,
              },
              pressed && styles.pressed,
            ]}
          >
            <UI_ICONS.Plus
              size={large ? 24 : 18}
              color={tokens.ink}
              strokeWidth={2.4}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  )

  // Leading puts it on the list, trailing deletes it, as in Tasks; a list
  // Gather may not write to has neither.
  const swipeable = writable ? (
    <ReanimatedSwipeable
      friction={1.6}
      leftThreshold={56}
      rightThreshold={72}
      overshootLeft={false}
      overshootRight={false}
      onSwipeableWillOpen={(direction) => {
        // The way the finger went: RIGHT opened the leading panel.
        if (direction === SwipeDirection.RIGHT) {
          onBringBack()
          swipe.current?.close()
        } else {
          haptics.swipeThresholdPassed()
          deletePanel.opened()
        }
      }}
      onSwipeableClose={deletePanel.closed}
      renderLeftActions={(_progress, _translation, methods) => {
        swipe.current = methods
        return (
          <View
            style={[styles.bringBackAction, { backgroundColor: tokens.accent }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <UI_ICONS.Plus size={20} color={tokens.onAccent} strokeWidth={2.2} />
            <Text style={[styles.swipeText, { color: tokens.onAccent }]}>
              {w.bringBack}
            </Text>
          </View>
        )
      }}
      renderRightActions={(_progress, _translation, methods) => (
        <View
          style={[styles.deleteAction, { backgroundColor: tokens.danger }]}
          {...deletePanel.hidden}
        >
          <Pressable
            testID={`waiting-delete-${task.id}`}
            accessibilityRole="button"
            accessibilityLabel={t.common.actions.delete}
            onPress={() => {
              methods.close()
              onAction('delete')
            }}
            style={styles.swipePress}
          >
            <TASK_ICONS.Trash2 size={19} color={tokens.onInk} strokeWidth={2} />
            <Text style={[styles.swipeText, { color: tokens.onInk }]}>
              {t.common.actions.delete}
            </Text>
          </Pressable>
        </View>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  ) : (
    row
  )

  return (
    <NativeContextMenu actions={menuActions} onAction={run}>
      {swipeable}
    </NativeContextMenu>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACE[4],
    gap: SPACE[3],
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rest: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    paddingRight: SPACE[3],
    minHeight: 56,
  },
  open: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    paddingVertical: SPACE[2],
    minHeight: SIZE.hitMin,
  },
  text: { flex: 1, minWidth: 0 },
  name: { ...TYPE.body },
  meta: { ...TYPE.footnote },
  amount: { ...TYPE.subhead, fontWeight: '600', ...TABULAR },
  plus: { alignItems: 'center', justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.94 }] },
  bringBackAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  deleteAction: { justifyContent: 'center' },
  swipePress: {
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 16,
    alignSelf: 'stretch',
  },
  swipeText: { ...TYPE.footnoteStrong },
  footnote: { ...TYPE.footnote, paddingHorizontal: SPACE[1] },
})
