/**
 * Tasks, level two: one list, whole.
 *
 * Three decisions are load-bearing:
 *
 * - **Rich rows, with a switch.** A row can carry a priority bar, a due date
 *   and its labels. Which of those it draws is a per-list setting in the list's
 *   own ⋯ menu, and with all three off the row collapses to the plain checklist
 *   line. That is what makes "rich vs plain" a setting instead of an argument.
 * - **Reorder is a mode**, reachable from both the row's hold menu and the
 *   list's ⋯ — see `ReorderMode.tsx`.
 * - **A linked list has pull-to-refresh and a sync notice**, because it is
 *   the only kind Convex is not keeping live (ADR-0021). One Gather cannot
 *   write to also says so and hides its composer.
 */

import { type MenuAction, MenuView } from '@expo/ui/community/menu'
import { aisleOrder, isGroceryAisle } from '@gather/core/groceries'
import { readTaskRefusal } from '@gather/core/refusals'
import { reorderWithSubtasks, topLevelTasks } from '@gather/core/subtasks'
import {
  groupBySection,
  hasLinkAndPrice,
  keepsCheckedInPlace,
  taskUrlHost,
} from '@gather/core/task-lists'
import { describeRepeat } from '@gather/core/task-repeat'
import { Stack, useRouter } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { type ReactNode, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'
// Gesture Handler's own ScrollView, not React Native's: reorder's drag names
// this view in `blocksExternalGesture`, and only a scroll view the library
// knows about can be told to stand down for one touch. Gesture Handler 3's
// `ScrollView` does not put a handler tag on its ref, so this is the legacy one
// until reorder moves to the v3 gesture hooks.
import { LegacyScrollView as ScrollView } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useEdgeScroll } from '../../arrange/edgeScroll'
import { readAhLastPush } from '../../features/ah/ah-last-push'
import { isAhList, NAAR_AH_OFFERED } from '../../features/ah/ah-list'
import { NaarAhSheet } from '../../features/ah/naar-ah-sheet'
import { useGroceryOffline } from '../../features/grocery-offline/sync/grocery-offline-context'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, type Messages, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { CompletedSection } from '../../ui/completed-section'
import { InsetList } from '../../ui/inset-list'
import { ADD_BUTTON_CLEARANCE } from '../../ui/keyboard-composer'
import { moduleTile } from '../../ui/module-tile'
import { washScreenOptions } from '../../ui/screen-header'
import { useUndoToast } from '../../ui/undo-toast'
import { WashHeader } from '../../ui/wash-header'
import { moduleHref } from '../moduleDestination'
import { AddTask } from './AddTaskComposer'
import { Chip, priorityColor } from './components'
import { AddGrocery, GROCERY_BAR_HEIGHT } from './GroceryComposer'
import { GroceryAmount, useGroceryAmountText } from './GroceryFields'
import { GroceryListBody } from './GroceryListBody'
import {
  aisleArrangement,
  aisleSections,
  checkedOncePerName,
  inCheckedSection,
  onShoppingList,
} from './groceryList'
import { HiddenSuggestionsSheet } from './HiddenSuggestionsSheet'
import { TASK_ICONS, TASK_LIST_GLYPHS } from './icons'
import { AppearanceSheet } from './listFace'
import { PackingProgress, UncheckAll } from './packing'
import { providerName } from './providerName'
import { ReorderMode } from './ReorderMode'
import { SuggestionOrigin, useSuggestionOrigin } from './SuggestionOrigin'
import { SectionHeading, SectionsSheet } from './sections'
import { RenameSheet } from './sheets'
import {
  taskSections,
  useTaskActions,
  useTaskList,
  useTaskOverdue,
} from './store'
import { TaskRow } from './TaskRow'
import { dueLabelWithTime } from './taskDates'
import { useTaskSheets } from './taskMenu'
import type { ListDisplay, Task, TaskList as TaskListModel } from './types'
import { useLingering } from './useLingering'
import { formatPrice } from './wishlist'

/** A menu entry an owning module adds to the list's ⋯ menu. */
export interface ListMenuExtra {
  id: string
  title: string
  image: MenuAction['image']
  onPress: () => void
}

export function TaskList({
  listId,
  moduleId = 'tasks',
  menuExtras = [],
  washAccessory,
  headerAfter,
}: {
  listId: string
  /** The Module whose tile heads the list: Tasks, or the one that owns it. */
  moduleId?: string
  /**
   * What an owning module adds to the list's own menu. Never the back button:
   * the system Back is the one way out of a pushed screen.
   */
  menuExtras?: readonly ListMenuExtra[]
  /** Under the wash's summary: the grocery list's store pill (APP-313). */
  washAccessory?: ReactNode
  /**
   * After the list's ⋯ in the bar, when the list is a Module's root: that
   * Module's search and settings gear (`ModuleHeaderButtons`, APP-611).
   */
  headerAfter?: ReactNode
}) {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const router = useRouter()
  const { list, tasks, today, refresh } = useTaskList(listId)
  const actions = useTaskActions()
  const amountText = useGroceryAmountText()
  // Where an item came from (APP-569): drawn under it and said with it.
  const originOf = useSuggestionOrigin()
  const undoToast = useUndoToast(
    list?.grocery && list.writable ? GROCERY_BAR_HEIGHT : 0,
  )

  const [renamingList, setRenamingList] = useState(false)
  const [restyling, setRestyling] = useState(false)
  const [editingSections, setEditingSections] = useState(false)
  const [showingHidden, setShowingHidden] = useState(false)
  const [naarAh, setNaarAh] = useState(false)
  const [lastPush, setLastPush] = useState(() => readAhLastPush(listId))
  const [reordering, setReordering] = useState(false)
  // A drop the server refused puts Reorder mode back to the list's saved
  // order, which a remount reads, and says so (APP-534). Without it the mode
  // keeps the order it opened with, so after another Member adds an item
  // every later drop is refused too. The loyalty cards' reorder does the same
  // (APP-440).
  const [reorderKey, setReorderKey] = useState(0)
  const [reorderProblem, setReorderProblem] = useState<string | null>(null)
  const startReorder = () => {
    setReorderProblem(null)
    setReordering(true)
  }
  const taskSheets = useTaskSheets({ tasks, onReorder: startReorder })
  const scrollRef = useRef<ScrollView>(null)
  // The header is see-through and iOS insets the list under it, so the
  // edge that scrolls the list sits under the header, as does its top.
  // Android does not inset it.
  const headerHeight = useHeaderHeight()
  const { edgeScroll, scrollProps, probeRef } = useEdgeScroll(scrollRef, {
    top: Platform.OS === 'ios' ? headerHeight : 0,
    bottom: insets.bottom,
  })
  const [dragging, setDragging] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshed, setRefreshed] = useState(false)

  // A subtask is drawn under its parent on the detail screen, not as a row
  // here; the parent's row says how far along they are (APP-304).
  const rows = topLevelTasks(tasks)
  const { active, completed } = taskSections(rows)
  // A grocery item just checked stays in its aisle for a moment (APP-310);
  // until it moves it is still open, in the summary and for Clear checked.
  const lingering = useLingering(
    tasks,
    list?.grocery === true && (list.sync === 'live' || list.sync === 'synced'),
  )
  // Checks made without signal still on their way: Clear checked waits for
  // them (APP-1255), as Done shopping does.
  const offline = useGroceryOffline()
  const syncing = offline.changes.some((each) => each.listId === list?.id)

  if (!list) {
    // The only way here is deleting the list from its own screen, which pops.
    return <View style={{ flex: 1, backgroundColor: tokens.ground }} />
  }

  // A packing list keeps its checked items where they are: it is reset for
  // the next trip rather than worked through (APP-306).
  const inPlace = keepsCheckedInPlace(list.kind)
  // A list of tasks adds from the add button, a grocery list from the bar
  // pinned under it (APP-664); both open the keyboard composer.
  const addsWithButton = list.writable && !list.grocery
  const listed = inPlace ? rows : active
  const finished = inPlace ? [] : completed
  const doneCount = rows.filter((task) => task.done).length
  const wishlist = hasLinkAndPrice(list.kind)
  // A grocery row carries its amount at the end (APP-309), and the list is in
  // aisle sections with Checked and Recent (APP-310).
  const grocery = list.grocery
  const forAh = isAhList(list)
  // As the Checked section counts them: one row per name (APP-311).
  const clearable = grocery
    ? checkedOncePerName(
        tasks,
        tasks.filter(
          (task) =>
            !lingering.has(task.id) &&
            inCheckedSection(task, list.checkedClearedAt),
        ),
      ).length
    : 0
  const openCount = grocery
    ? tasks.filter(
        (task) => onShoppingList(task, today) || lingering.has(task.id),
      ).length
    : active.length
  // Each section is its own labelled inset list (APP-357), "No section"
  // first; a list without sections is one unlabelled list, as before. A
  // grocery list is in aisle sections instead (APP-310), so it has none.
  const sectioned = !grocery && list.sections.length > 0
  const groups = groupBySection(list.sections, listed)

  // Whether a provider rather than Convex holds the rows. Not `!writable`:
  // being linked and being read-only are separate facts that only coincide
  // while every provider is read-only.
  const linked = list.provider !== 'local'
  // An item added without signal has no server row to order by yet
  // (APP-1255): the list cannot be reordered until it syncs.
  const waiting = tasks.some((task) => task.waitingToSync)
  const notice = linked ? syncNotice(list, refreshed, t) : null

  const confirmDeleteList = () => {
    confirmDestructive({
      title: fmt(t.tasks.list.deleteTitle, { title: list.name }),
      message: t.tasks.list.deleteBody,
      confirm: t.common.actions.delete,
      cancel: t.common.actions.cancel,
      onConfirm: () => {
        actions.deleteList(list.id)
        router.back()
      },
    })
  }

  const onListMenu = (action: string) => {
    if (action === 'due' || action === 'priority' || action === 'labels') {
      actions.setListDisplay(list, { [action]: !list.display[action] })
      haptics.selectionChanged()
      return
    }
    if (action === 'reorder') startReorder()
    if (action === 'rename') setRenamingList(true)
    if (action === 'appearance') setRestyling(true)
    if (action === 'sections') setEditingSections(true)
    if (action === 'delete') confirmDeleteList()
    if (action === 'clear-checked') clearChecked()
    if (action === 'suggestions') toggleSuggestions()
    if (action === 'hidden-suggestions') setShowingHidden(true)
    if (action === 'naar-ah') setNaarAh(true)
    if (action === 'recent')
      router.push(moduleHref('/all/groceries/recent', { listId: list.id }))
    menuExtras.find((extra) => extra.id === action)?.onPress()
  }

  /** The "Maybe needed" strip on or off for every Member (APP-311). */
  const toggleSuggestions = () => {
    const on = list.suggestionsOff
    actions
      .setSuggestions(list.id, on)
      .then(() => {
        haptics.selectionChanged()
        const s = t.tasks.grocery.suggestions
        undoToast.show({
          message: on ? s.on : s.off,
          undo: {
            label: t.tasks.grocery.undo,
            onPress: () => {
              void actions
                .setSuggestions(list.id, !on)
                .catch(() => haptics.actionFailed())
            },
          },
        })
      })
      .catch(() => haptics.actionFailed())
  }

  /** Checked items leave the Checked row, stay in Recent, and can come back. */
  const clearChecked = () => {
    const count = clearable
    actions
      .clearChecked(list.id)
      .then((cleared) => {
        haptics.itemSaved()
        undoToast.show({
          message: plural(locale, count, t.tasks.grocery.cleared),
          undo: {
            label: t.tasks.grocery.undo,
            onPress: () => {
              void actions
                .restoreCheckedCleared(list.id, cleared)
                .catch((error: unknown) => {
                  haptics.actionFailed()
                  // Another clear came after this one (APP-403): say why
                  // the Checked row did not come back.
                  if (readTaskRefusal(error) === 'clear-superseded')
                    undoToast.show({ message: t.tasks.grocery.undoSuperseded })
                })
            },
          },
        })
      })
      .catch(() => haptics.actionFailed())
  }

  const onRefresh = async () => {
    setRefreshing(true)
    haptics.refreshStarted()
    const sync = await refresh()
    setRefreshing(false)
    setRefreshed(sync === 'synced')
    if (sync !== 'synced') haptics.actionFailed()
  }

  const openTask = (task: Task) =>
    router.push({
      pathname: '/all/tasks/task/[taskId]',
      params: { taskId: task.id, listId: task.listId },
    })

  // A local list under Tasks wears its own tile; a list another Module owns
  // (Groceries) wears that Module's, and a linked list the Tasks tile.
  const tile =
    moduleId === 'tasks' && !linked
      ? { group: list.color, glyph: TASK_LIST_GLYPHS[list.icon] }
      : moduleTile(moduleId)

  const row = (task: Task) => {
    const origin = grocery ? originOf(task) : null
    return (
      <TaskRow
        key={task.id}
        task={task}
        writable={list.writable}
        bar={
          (list.display.priority && priorityColor(task.priority, tokens)) ||
          'transparent'
        }
        meta={
          <TaskMeta
            task={task}
            display={list.display}
            today={today}
            wishlist={wishlist}
            grocery={grocery}
            origin={origin}
          />
        }
        trailing={grocery ? <GroceryAmount task={task} /> : undefined}
        label={
          grocery
            ? [task.title, amountText(task.quantity, task.unit), origin]
                .filter(Boolean)
                .join(', ')
            : undefined
        }
        // An item added without signal has no server row yet (APP-1255):
        // nothing to open, move or delete until it syncs.
        onOpen={task.waitingToSync ? undefined : () => openTask(task)}
        menu={
          task.waitingToSync
            ? undefined
            : {
                reorder: !linked && !waiting,
                sections: sectioned,
                onAction: (action) => taskSheets.onAction(task, action),
              }
        }
      />
    )
  }

  return (
    <>
      <Stack.Screen
        options={{
          ...washScreenOptions(list.name),
          headerRight: () =>
            reordering ? (
              <Pressable
                testID="reorder-done"
                accessibilityRole="button"
                accessibilityLabel={t.actions.done}
                hitSlop={12}
                onPress={() => setReordering(false)}
              >
                <Text style={[styles.headerDone, { color: tokens.accentText }]}>
                  {t.actions.done}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.headerRow}>
              <MenuView
                testID="list-menu"
                actions={[
                  // Naar AH (APP-1092): every grocery list, first. iOS only:
                  // Android hands appie:// to the AH app, so the login never
                  // comes back to Gather there.
                  ...(grocery && NAAR_AH_OFFERED
                    ? [
                        {
                          id: 'naar-ah',
                          title: t.tasks.grocery.ah.push,
                          image: 'arrow.up.right' as const,
                        },
                      ]
                    : []),
                  // Recent gives its place in the action row to Naar AH.
                  ...(forAh && list.writable
                    ? [
                        {
                          id: 'recent',
                          title: t.tasks.grocery.recent.title,
                          image: 'clock' as const,
                        },
                      ]
                    : []),
                  {
                    id: 'display',
                    title: t.tasks.list.display,
                    displayInline: true,
                    subactions: [
                      {
                        id: 'due',
                        title: t.tasks.list.dueDates,
                        state: list.display.due ? 'on' : 'off',
                      },
                      {
                        id: 'priority',
                        title: t.tasks.list.priority,
                        state: list.display.priority ? 'on' : 'off',
                      },
                      {
                        id: 'labels',
                        title: t.tasks.list.labels,
                        state: list.display.labels ? 'on' : 'off',
                      },
                    ],
                  },
                  {
                    id: 'reorder',
                    title: t.actions.reorder,
                    image: 'arrow.up.arrow.down',
                    attributes: { disabled: !list.writable || linked || waiting },
                  },
                  {
                    id: 'rename',
                    title: t.tasks.list.rename,
                    image: 'pencil',
                    attributes: { disabled: linked },
                  },
                  ...(linked
                    ? []
                    : [
                        {
                          id: 'appearance',
                          title: t.tasks.appearance.title,
                          image: 'paintpalette' as const,
                        },
                        // A grocery list's sections are its aisles.
                        ...(grocery
                          ? []
                          : [
                              {
                                id: 'sections',
                                title: t.tasks.sections.title,
                                image: 'rectangle.split.1x2' as const,
                                attributes: { disabled: !list.writable },
                              },
                            ]),
                      ]),
                  ...(grocery && list.writable
                    ? [
                        {
                          id: 'clear-checked',
                          title: t.tasks.grocery.clearChecked,
                          image: 'checkmark.circle.badge.xmark' as const,
                          attributes: { disabled: clearable === 0 || syncing },
                        },
                        {
                          id: 'suggestions',
                          title: list.suggestionsOff
                            ? t.tasks.grocery.suggestions.turnOn
                            : t.tasks.grocery.suggestions.turnOff,
                          image: list.suggestionsOff
                            ? ('lightbulb' as const)
                            : ('lightbulb.slash' as const),
                        },
                        // The names hidden from the strip, to show again
                        // (APP-568); only while there are any.
                        ...(list.hiddenSuggestionCount > 0
                          ? [
                              {
                                id: 'hidden-suggestions',
                                title: `${t.tasks.grocery.suggestions.hiddenList.menu} · ${plural(
                                  locale,
                                  list.hiddenSuggestionCount,
                                  t.tasks.grocery.suggestions.hiddenList.count,
                                )}`,
                                image: 'eye.slash' as const,
                              },
                            ]
                          : []),
                      ]
                    : []),
                  ...menuExtras.map(({ id, title, image }) => ({
                    id,
                    title,
                    image,
                  })),
                  {
                    id: 'delete',
                    title: t.tasks.list.deleteList,
                    image: 'trash',
                    attributes: { destructive: true },
                  },
                ]}
                onPressAction={(event) => onListMenu(event.nativeEvent.event)}
              >
                <View style={styles.headerButton}>
                  <UI_ICONS.Ellipsis
                    size={22}
                    color={tokens.ink}
                    strokeWidth={2.2}
                  />
                </View>
              </MenuView>
              {headerAfter}
              </View>
            ),
        }}
      />

      <ScrollView
        ref={scrollRef}
        {...scrollProps}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        keyboardShouldPersistTaps="handled"
        // No keyboard inset: the composer floats over the list, and an inset
        // would scroll it under the header every time the keyboard rose
        // (APP-661, APP-664).
        scrollEnabled={!dragging}
        contentContainerStyle={{
          paddingBottom:
            insets.bottom +
            24 +
            (addsWithButton ? ADD_BUTTON_CLEARANCE : 0) +
            (grocery && list.writable ? GROCERY_BAR_HEIGHT : 0),
        }}
        refreshControl={
          // Only a provider-backed list has anything to fetch. Convex keeps
          // the rest live, and a spinner over live data is theatre.
          linked ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={tokens.muted}
            />
          ) : undefined
        }
      >
        <View ref={probeRef} collapsable={false} />
        {tile ? (
          <WashHeader
            group={tile.group}
            glyph={tile.glyph}
            summary={{
              count: plural(locale, openCount, t.tasks.count.open),
              scope: group.name,
            }}
            accessory={washAccessory}
          />
        ) : null}
        <View style={styles.content}>
          {reordering ? (
            <ReorderMode
              key={reorderKey}
              tasks={listed}
              // A grocery list is arranged in its aisles (APP-522): an item
              // dragged under another aisle's heading moves to that aisle.
              sections={
                grocery
                  ? aisleOrder(list.aisleOrder).map((aisle) => ({
                      id: aisle,
                      name: t.tasks.grocery.aisles[aisle],
                    }))
                  : list.sections
              }
              arrangement={
                grocery ? aisleArrangement(listed, list.aisleOrder) : undefined
              }
              hint={grocery ? t.tasks.list.reorderAislesHint : undefined}
              note={grocery ? t.tasks.list.reorderChecked : undefined}
              problem={reorderProblem}
              display={list.display}
              today={today}
              scrollRef={scrollRef}
              edgeScroll={edgeScroll}
              onDragging={setDragging}
              onCommit={(ids, sectionIds, moved) => {
                setReorderProblem(null)
                // Once per drop, though its order and its aisle may both fail.
                let reset = false
                const failed = () => {
                  if (reset) return
                  reset = true
                  haptics.actionFailed()
                  setReorderKey((key) => key + 1)
                  setReorderProblem(t.tasks.list.reorderReset)
                }
                if (grocery) {
                  // The order within each aisle, then the dragged item's new
                  // aisle, saved as a Member's own choice: the Group keeps it
                  // for the item's name, as a choice in the item sheet
                  // (APP-353). Only the drop's own item, so an aisle another
                  // phone or the AI changed meanwhile is not written back.
                  actions
                    .reorderTasks(
                      list.id,
                      reorderWithSubtasks(ids, undefined, tasks, inPlace).ids,
                    )
                    .catch(failed)
                  if (moved && isGroceryAisle(moved.sectionId)) {
                    actions.setAisle(moved.id, moved.sectionId).catch(failed)
                  }
                  return
                }
                // The server wants every task once, subtasks included: each
                // parent's go right behind it (APP-304).
                const all = reorderWithSubtasks(ids, sectionIds, tasks, inPlace)
                actions
                  .reorderTasks(list.id, all.ids, all.sectionIds)
                  .catch(failed)
              }}
            />
          ) : (
            <>
              {notice === null ? null : (
                <View
                  style={[
                    styles.readOnly,
                    {
                      backgroundColor: tokens.surface2,
                      borderColor: tokens.hair,
                    },
                  ]}
                >
                  <TASK_ICONS.Link
                    size={16}
                    color={tokens.muted}
                    strokeWidth={2.2}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text
                    style={[
                      styles.readOnlyText,
                      {
                        color:
                          list.sync === 'reconnect' || list.sync === 'failed'
                            ? tokens.danger
                            : tokens.muted,
                      },
                    ]}
                  >
                    {notice}
                  </Text>
                </View>
              )}

              {inPlace && rows.length > 0 ? (
                <PackingProgress done={doneCount} total={rows.length} />
              ) : null}

              {grocery && !inPlace ? (
                <GroceryListBody
                  list={list}
                  tasks={tasks}
                  today={today}
                  row={row}
                  lingering={lingering}
                  empty={
                    <View style={styles.emptyRow}>
                      <Text style={[styles.empty, { color: tokens.muted }]}>
                        {t.tasks.list.empty}
                      </Text>
                    </View>
                  }
                  onUndoable={(message, undo) =>
                    undoToast.show({
                      message,
                      undo: { label: t.tasks.grocery.undo, onPress: undo },
                    })
                  }
                  onOpen={openTask}
                  onItemAction={(task, action) =>
                    taskSheets.onAction(task, action)
                  }
                  onNaarAh={forAh ? () => setNaarAh(true) : undefined}
                  lastPush={lastPush}
                />
              ) : (
                <>
              {groups.map((section) => {
                return (
                  <View key={section.id ?? 'none'} style={styles.section}>
                    {sectioned ? (
                      <SectionHeading
                        name={section.name ?? t.tasks.sections.none}
                      />
                    ) : null}
                    <InsetList>
                      {!sectioned && tasks.length === 0 ? (
                        <View style={styles.emptyRow}>
                          <Text style={[styles.empty, { color: tokens.muted }]}>
                            {linked && list.sync === 'loading'
                              ? fmt(t.tasks.list.loading, {
                                  provider: providerName(list.provider),
                                })
                              : t.tasks.list.empty}
                          </Text>
                        </View>
                      ) : null}
                      {sectioned && section.tasks.length === 0 ? (
                        <View style={styles.emptyRow}>
                          <Text style={[styles.empty, { color: tokens.muted }]}>
                            {t.tasks.sections.empty}
                          </Text>
                        </View>
                      ) : null}
                      {section.tasks.map(row)}
                    </InsetList>
                  </View>
                )
              })}

              <CompletedSection
                count={finished.length}
                group="home"
                label={t.common.completed}
              >
                <InsetList>{finished.map(row)}</InsetList>
              </CompletedSection>

                </>
              )}

              {inPlace && list.writable && !linked && tasks.length > 0 ? (
                <UncheckAll listId={list.id} doneCount={doneCount} />
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {addsWithButton && !reordering ? (
        <AddTask
          place={`list:${list.id}`}
          preset={{ listId: list.id }}
          sectionId={groups[groups.length - 1]?.id ?? undefined}
        />
      ) : null}
      {grocery && list.writable && !reordering ? (
        <AddGrocery listId={list.id} />
      ) : null}
      {undoToast.toast}
      {taskSheets.sheets}
      {renamingList ? (
        <RenameSheet
          title={t.tasks.list.rename}
          value={list.name}
          place={`tasks:rename-list:${list.id}`}
          onSave={(next) => actions.renameList(list.id, next)}
          onClose={() => setRenamingList(false)}
        />
      ) : null}
      {restyling ? (
        <AppearanceSheet list={list} onClose={() => setRestyling(false)} />
      ) : null}
      {editingSections ? (
        <SectionsSheet list={list} onClose={() => setEditingSections(false)} />
      ) : null}
      {naarAh && grocery ? (
        <NaarAhSheet
          listId={list.id}
          // What is on the shopping list now, in the list's aisle order.
          items={aisleSections(
            rows.filter((task) => onShoppingList(task, today)),
            list.aisleOrder,
          ).flatMap((section) =>
            section.tasks.map((task) => ({
              id: task.id,
              aisle: section.aisle,
              title: task.title,
              quantity: task.quantity,
              unit: task.unit,
            })),
          )}
          onPushed={setLastPush}
          onClose={() => setNaarAh(false)}
        />
      ) : null}
      {showingHidden ? (
        <HiddenSuggestionsSheet
          list={list}
          onClose={() => setShowingHidden(false)}
          onAllShown={() => {
            setShowingHidden(false)
            undoToast.show({
              message: t.tasks.grocery.suggestions.hiddenList.allShown,
            })
          }}
        />
      ) : null}
    </>
  )
}

/**
 * What the banner over a linked list says about where its rows came from, or
 * `null` when there is nothing to say.
 */
function syncNotice(
  list: TaskListModel,
  refreshed: boolean,
  t: Messages,
): string | null {
  const provider = { provider: providerName(list.provider) }
  if (list.sync === 'reconnect') return fmt(t.tasks.list.reconnect, provider)
  if (list.sync === 'failed') return fmt(t.tasks.list.failed, provider)
  const synced = refreshed && list.sync === 'synced'
  if (list.writable) return synced ? `${t.tasks.list.refreshed}.` : null
  const readOnly = fmt(t.tasks.list.readOnly, provider)
  return synced ? `${readOnly} ${t.tasks.list.refreshed}.` : readOnly
}

/**
 * The due date, priority and labels a list's display settings ask for, and
 * what a row always says: its repeat, subtasks, and a grocery item's origin.
 */
function TaskMeta({
  task,
  display,
  today,
  wishlist,
  grocery,
  origin,
}: {
  task: Task
  display: ListDisplay
  today: string
  /** A wishlist row leads with where to buy it and what it costs. */
  wishlist: boolean
  /**
   * A grocery row shows the recipe it is for (APP-312) and whether it came
   * from Maybe needed (APP-569). Its aisle is the heading it sits under
   * (APP-310).
   */
  grocery: boolean
  /** Where a grocery item came from, from `useSuggestionOrigin` (APP-569). */
  origin: string | null
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const overdue = useTaskOverdue(task, today)
  const buy = wishlist
    ? [
        task.url ? taskUrlHost(task.url) : null,
        task.priceCents === undefined
          ? null
          : formatPrice(task.priceCents, locale),
      ].filter(Boolean)
    : grocery
      ? // The recipe it is for (APP-312), or the first line of a note.
        [task.notes?.trim().split('\n')[0] || null].filter(Boolean)
      : []
  // A repeat is shown whatever the list's settings: it changes what ticking
  // the row does, so it is not an optional detail (APP-303).
  const repeat = task.repeat
    ? describeRepeat(task.repeat, t.tasks.repeat.summary, locale)
    : task.repeatText
  // Added without signal: amount and aisle come when it syncs (APP-1255).
  const waiting = grocery && task.waitingToSync
  const shown =
    waiting ||
    buy.length > 0 ||
    origin ||
    (display.due && task.dueDate) ||
    (display.priority && task.priority) ||
    (display.labels && task.labels.length > 0) ||
    repeat ||
    task.subtasks
  if (!shown) return null

  const flag = priorityColor(task.priority, tokens) ?? tokens.muted

  return (
    <View style={styles.metaRow}>
      {waiting ? (
        <Text style={[styles.meta, { color: tokens.muted }]}>
          {t.tasks.grocery.offline.waiting}
        </Text>
      ) : null}
      {buy.length > 0 ? (
        <Text style={[styles.meta, { color: tokens.muted }]}>
          {buy.join(' \u00b7 ')}
        </Text>
      ) : null}
      {origin ? <SuggestionOrigin taskId={task.id} text={origin} /> : null}
      {display.due && task.dueDate ? (
        <View style={styles.metaItem}>
          <TASK_ICONS.Calendar
            size={12}
            color={overdue ? tokens.danger : tokens.muted}
            strokeWidth={2.2}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text
            style={[
              styles.meta,
              { color: overdue ? tokens.danger : tokens.muted },
            ]}
          >
            {dueLabelWithTime(task.dueDate, task.dueTime, today, locale, {
              today: t.tasks.task.today,
              tomorrow: t.tasks.task.tomorrow,
            })}
          </Text>
        </View>
      ) : null}
      {repeat ? (
        <View testID={`repeat-${task.id}`} style={styles.metaItem}>
          <TASK_ICONS.Repeat
            size={12}
            color={tokens.muted}
            strokeWidth={2.2}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[styles.meta, { color: tokens.muted }]}>{repeat}</Text>
        </View>
      ) : null}
      {task.subtasks ? (
        <View testID={`subtasks-${task.id}`} style={styles.metaItem}>
          <TASK_ICONS.CircleCheck
            size={12}
            color={tokens.muted}
            strokeWidth={2.2}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[styles.meta, { color: tokens.muted }]}>
            {fmt(t.tasks.subtasks.progress, { ...task.subtasks })}
          </Text>
        </View>
      ) : null}
      {display.priority && task.priority ? (
        <View style={styles.metaItem}>
          <TASK_ICONS.Flag
            size={12}
            color={flag}
            strokeWidth={2.4}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[styles.meta, { color: flag }]}>
            {t.tasks.task.priorities[task.priority]}
          </Text>
        </View>
      ) : null}
      {display.labels
        ? task.labels.map((label) => <Chip key={label} label={label} />)
        : null}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], gap: SPACE[4] },
  /** A section's heading sits 8 pt above its inset list (the Tasks study). */
  section: { gap: SPACE[2] },
  headerButton: { paddingHorizontal: 6, paddingVertical: 6 },
  /**
   * A navigation-bar action, dressed the way the platform dresses one: 17pt
   * in the tint colour, semibold because this is the confirming action of a
   * mode. Not `ink` — a bar button that is the same colour as the title does
   * not read as something you can press.
   *
   * iOS 26 draws its own glass capsule around any *custom* header view, which
   * is why this looks like a button rather than bare text; the system reserves
   * plain text for real `UIBarButtonItem`s, and React Navigation's
   * `headerRight` is always a custom view. That is the OS's styling of a
   * native item, not ours to undo.
   */
  headerDone: { ...TYPE.bodyStrong },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  readOnly: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    padding: 11,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
  },
  readOnlyText: { ...TYPE.footnote, flex: 1 },
  emptyRow: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: SPACE[4],
  },
  empty: { ...TYPE.subhead },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { ...TYPE.footnoteStrong },
})
