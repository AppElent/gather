/**
 * A waiting grocery item's card on its own screen (APP-987;
 * `designs/groceries/waiting-repeats_final.md`, state 6): when it comes back,
 * how it repeats and who checked it last, and the two actions. Either one
 * leaves the screen; the list under it shows the undo bar.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { repeatInSentence, waitingWhen } from './groceryList'
import { TASK_ICONS } from './icons'
import { announceMove } from './store'
import type { Task } from './types'
import { useWaitingActions, type WaitingNews } from './waiting'

export function GroceryWaitingCard({
  task,
  today,
  writable,
}: {
  task: Task
  today: string
  /** A list Gather may not write to shows the card without its buttons. */
  writable: boolean
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const w = t.tasks.grocery.waiting
  const actions = useWaitingActions()
  // The same subscription as the screen's history below.
  const completions = useQuery(api.tasks.completions, {
    taskId: task.id as Id<'tasks'>,
    groupSlug: group.slug,
  })
  if (!task.dueDate) return null

  const title = waitingWhen(task.dueDate, today, locale, w, true)
  const repeat = task.repeat
    ? fmt(w.repeats, {
        repeat: repeatInSentence(task.repeat, t.tasks.repeat.summary, locale),
      })
    : ''
  // Left out when nobody is known: a Member who left reads as null.
  const last = completions?.[0]
  const checked = last?.byName
    ? fmt(w.checkedBy, {
        name: last.byName,
        date: new Date(last.completedAt).toLocaleDateString(locale, {
          weekday: 'short',
          day: 'numeric',
          month: 'long',
          timeZone: group.timeZone,
        }),
      })
    : ''

  // The screen leaves as for a move, and the list under it says so.
  const leave = (news: WaitingNews | null) => {
    if (!news) return
    announceMove({
      taskId: task.id,
      message: news.message,
      undo: async () => news.undo(),
    })
  }

  return (
    <View
      testID="detail-waiting"
      style={[styles.card, { backgroundColor: tokens.tintOf('kitchen').wash }]}
    >
      <View style={styles.head}>
        <TASK_ICONS.Repeat
          size={18}
          color={tokens.tintOf('kitchen').text}
          strokeWidth={2.2}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <Text accessibilityRole="header" style={[styles.title, { color: tokens.ink }]}>
          {title}
        </Text>
      </View>
      {repeat || checked ? (
        <Text style={[styles.sub, { color: tokens.muted }]}>
          {[repeat, checked].filter(Boolean).join(' ')}
        </Text>
      ) : null}
      {writable ? (
        <View style={styles.pills}>
          <Pill
            testID="detail-waiting-bring-back"
            label={w.bringBack}
            onPress={() => void actions.bringBack(task).then(leave)}
          />
          <Pill
            testID="detail-waiting-stop"
            label={w.stop}
            onPress={() => void actions.stop(task).then(leave)}
          />
        </View>
      ) : null}
    </View>
  )
}

function Pill({
  testID,
  label,
  onPress,
}: {
  testID: string
  label: string
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: pressed ? tokens.surface2 : tokens.surface },
      ]}
    >
      <Text style={[styles.pillLabel, { color: tokens.ink }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.card,
    padding: SPACE[4],
    gap: SPACE[2],
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE[2] },
  title: { ...TYPE.bodyStrong, flex: 1 },
  sub: { ...TYPE.footnote },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE[2],
    paddingTop: SPACE[1],
  },
  pill: {
    minHeight: SIZE.hitMin,
    paddingHorizontal: SPACE[4],
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: { ...TYPE.subhead, fontWeight: '600' },
})
