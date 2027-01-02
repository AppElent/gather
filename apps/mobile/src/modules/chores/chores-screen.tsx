/**
 * The Chores Module (APP-1089): the Group's chores lists, the task lists of
 * kind `chores`, the way Groceries shows its grocery lists.
 *
 * It opens the chores list last used on this phone, room by room (its
 * sections), with the pill under the summary to switch to another or make a
 * new one. Whose turn a chore is, is its assignee's coin on the row; the
 * turns themselves are set on the chore's own screen. A Group with no chores
 * list is offered a new one, which starts with chores in three rooms.
 *
 * The lists stay in Tasks too: this is another door to the same lists, not a
 * copy of them.
 */
import { isChoresList } from '@gather/core/chores'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../i18n'
import {
  lastChoresListKey,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { MenuView } from '../../ui/menu'
import { moduleTile } from '../../ui/module-tile'
import { washScreenOptions } from '../../ui/screen-header'
import { WashHeader } from '../../ui/wash-header'
import { NewListSheet } from '../tasks/NewListSheet'
import { useTaskLists } from '../tasks/store'
import { TaskList } from '../tasks/TaskListScreen'
import { SharesSheet } from './shares-sheet'

const NEW_LIST = '__new__'

export function ChoresScreen() {
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const lists = useTaskLists()
  const words = t.chores
  const lastKey = lastChoresListKey(group.slug)
  const [remembered, setRemembered] = useState(() => readPreference(lastKey))
  const [newList, setNewList] = useState(false)
  const [sharesOpen, setSharesOpen] = useState(false)
  const router = useRouter()
  const choresLists = useMemo(
    () => (lists ?? []).filter((list) => isChoresList(list)),
    [lists],
  )

  const remember = (listId: string) => {
    writePreference(lastKey, listId)
    setRemembered(listId)
  }
  // A list named by the address opens, once it is among the chores lists:
  // a new list that just landed on it, as Groceries does (APP-1840).
  const { listId: named } = useLocalSearchParams<{ listId?: string }>()
  const [opened, setOpened] = useState<string | null>(null)
  const namedKey = `${lastKey}:${named}`
  const pending =
    named &&
    opened !== namedKey &&
    choresLists.some((list) => list._id === named)
      ? named
      : null
  useEffect(() => {
    if (!pending) return
    setOpened(namedKey)
    writePreference(lastKey, pending)
    setRemembered(pending)
  }, [pending, namedKey, lastKey])
  const selected =
    choresLists.find((list) => list._id === (pending ?? remembered)) ??
    choresLists[0]

  const newListSheet = newList ? (
    <NewListSheet
      initialKind="chores"
      onClose={() => setNewList(false)}
      onCreated={(list) =>
        // The sheet lets the kind change: a list of another kind opens where
        // that kind lives, not behind the chores lists.
        list.kind === 'chores'
          ? remember(list.id)
          : router.push({
              pathname: '/all/tasks/[listId]',
              params: { listId: list.id },
            })
      }
    />
  ) : null

  if (lists === undefined)
    return (
      <View style={[styles.content, { flex: 1, backgroundColor: tokens.ground }]}>
        <Stack.Screen
          options={washScreenOptions(t.modules.byId.chores.label)}
        />
        <LoadingSkeleton label={t.modules.byId.chores.label} />
      </View>
    )

  if (selected)
    return (
      <>
        <TaskList
          // Another list is another screen: its modes and sheets start over.
          key={selected._id}
          listId={selected._id}
          moduleId="chores"
          washAccessory={
            <View style={styles.pills}>
              <ListPill
                name={selected.name}
                lists={choresLists}
                selectedId={selected._id}
                onChoose={(id) => {
                  haptics.selectionChanged()
                  remember(id)
                }}
                onNewList={() => setNewList(true)}
              />
              <SharesPill onPress={() => setSharesOpen(true)} />
            </View>
          }
        />
        {newListSheet}
        {sharesOpen ? (
          <SharesSheet
            listId={selected._id}
            onClose={() => setSharesOpen(false)}
          />
        ) : null}
      </>
    )

  const tile = moduleTile('chores')
  return (
    <>
      <Stack.Screen
        options={washScreenOptions(t.modules.byId.chores.label)}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {tile ? (
          <WashHeader
            group={tile.group}
            glyph={tile.glyph}
            summary={{
              count: plural(locale, 0, t.tasks.count.lists),
              scope: group.name,
            }}
          />
        ) : null}
        <View style={styles.content}>
          <Text style={[TYPE.subhead, { color: tokens.muted }]}>
            {words.none}
          </Text>
          <InsetList>
            <InsetRow
              testID="chores-new-list"
              title={words.newList}
              onPress={() => setNewList(true)}
            />
          </InsetList>
        </View>
      </ScrollView>
      {newListSheet}
    </>
  )
}

/**
 * The chores list on screen, as a pill under the summary: a native menu of
 * the Group's chores lists and New chores list.
 */
function ListPill({
  name,
  lists,
  selectedId,
  onChoose,
  onNewList,
}: {
  name: string
  lists: readonly { _id: string; name: string }[]
  selectedId: string
  onChoose: (listId: string) => void
  onNewList: () => void
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  return (
    <MenuView
      actions={[
        ...lists.map((list) => ({
          id: list._id,
          title: list.name,
          state: list._id === selectedId ? ('on' as const) : ('off' as const),
        })),
        { id: NEW_LIST, title: t.chores.newList, image: 'plus' },
      ]}
      onPressAction={(event) => {
        const chosen = event.nativeEvent.event
        if (chosen === NEW_LIST) onNewList()
        else if (chosen !== selectedId) onChoose(chosen)
      }}
    >
      <Pressable
        testID="chores-list-pill"
        accessibilityRole="button"
        accessibilityLabel={fmt(t.chores.switchLabel, { list: name })}
        hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: pressed ? tokens.surface2 : tokens.surface },
        ]}
      >
        <Text
          numberOfLines={1}
          style={[styles.pillLabel, { color: tokens.ink }]}
        >
          {name}
        </Text>
        <UI_ICONS.ChevronDown
          size={14}
          color={tokens.muted}
          strokeWidth={2.4}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      </Pressable>
    </MenuView>
  )
}

/** Who did what on the list on screen (APP-2204), as a pill beside it. */
function SharesPill({ onPress }: { onPress: () => void }) {
  const tokens = useTokens()
  const { t } = useI18n()
  return (
    <Pressable
      testID="chores-shares-pill"
      accessibilityRole="button"
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: pressed ? tokens.surface2 : tokens.surface },
      ]}
    >
      <UI_ICONS.Users
        size={14}
        color={tokens.muted}
        strokeWidth={2.4}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text numberOfLines={1} style={[styles.pillLabel, { color: tokens.ink }]}>
        {t.chores.shares.open}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE[2],
    alignItems: 'center',
  },
  content: { paddingHorizontal: SPACE[4], gap: SPACE[3] },
  pill: {
    alignSelf: 'flex-start',
    minHeight: 32,
    maxWidth: '100%',
    paddingLeft: SPACE[3],
    paddingRight: 10,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillLabel: { ...TYPE.subhead, fontWeight: '600', flexShrink: 1 },
})
