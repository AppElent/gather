/**
 * Turns (APP-1089): which Members take turns at a repeating chore.
 *
 * The sheet lists the Group's Members with a check each; the turn order is
 * the order they are ticked in, shown as a number beside each one, so the
 * person ticked first takes the next turn when nobody has it yet. Changes
 * are written as they are made, like the Labels sheet, because a set is
 * built in several taps. Only current Members are shown and sent: one who
 * left drops out of the order with the next change.
 */
import { ROTATION_LIMIT } from '@gather/core/chores'
import { readTaskRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { UI_ICONS } from '../../theme/icons'
import { SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { AssigneeCoin, useTaskPeople } from '../tasks/assignee'
import type { Task } from '../tasks/types'
import { useWriteFailed } from '../tasks/writeFailed'
import { editableRotation } from './turns'

export function TurnsSheet({
  task,
  onClose,
}: {
  task: Task
  onClose: () => void
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const words = t.chores.turns
  const { group } = useGroup()
  const { people } = useTaskPeople()
  const setRotation = useMutation(api.tasks.setRotation)
  const writeFailed = useWriteFailed()
  // The order being written, so a quick second tap builds on the first
  // before the server answers. Without one, the chore's own saved order.
  const [pending, setPending] = useState<readonly string[] | null>(null)
  const rotation = editableRotation(pending ?? task.rotation ?? [], people)
  const full = rotation.length >= ROTATION_LIMIT

  const write = (next: readonly string[]) => {
    setPending(next)
    haptics.selectionChanged()
    const settle = () =>
      setPending((current) => (current === next ? null : current))
    setRotation({
      taskId: task.id as Id<'tasks'>,
      groupSlug: group.slug,
      rotation: next.length ? (next as Id<'users'>[]) : null,
    }).then(settle, (error: unknown) => {
      // Back to what the server holds, not to an order it never took.
      settle()
      const refused = readTaskRefusal(error)
      if (refused === 'assignee-not-member')
        showAlert(t.tasks.assignee.refusals[refused])
      else if (refused === 'not-chores-list' || refused === 'turns-need-repeat')
        showAlert(t.chores.refusals[refused])
      else writeFailed(error)
    })
  }

  const toggle = (id: string) =>
    write(
      rotation.includes(id)
        ? rotation.filter((other) => other !== id)
        : [...rotation, id],
    )

  return (
    <NativeSheet
      title={words.sheetTitle}
      onClose={onClose}
      maxHeight={0.9}
      fill={people.length > SCROLL_FROM}
    >
      <ScrollView style={styles.scroll}>
      <Text style={[styles.explain, { color: tokens.muted }]}>
        {full ? fmt(words.full, { count: String(ROTATION_LIMIT) }) : words.explain}
      </Text>
      {people.map((person, index) => {
        const position = rotation.indexOf(person.id)
        const on = position >= 0
        const blocked = !on && full
        return (
          <Pressable
            key={person.id}
            testID={`turns-${person.id}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: blocked }}
            disabled={blocked}
            accessibilityLabel={
              on
                ? `${person.name}, ${fmt(words.position, {
                    position: String(position + 1),
                    count: String(rotation.length),
                  })}`
                : person.name
            }
            onPress={() => toggle(person.id)}
            style={({ pressed }) => [
              styles.row,
              index < people.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: tokens.hair,
              },
              blocked && styles.blocked,
              pressed && { backgroundColor: tokens.surface2 },
            ]}
          >
            <AssigneeCoin initial={person.initial} />
            <Text style={[styles.name, { color: tokens.ink }]}>
              {person.name}
            </Text>
            {on ? (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={[styles.badge, { backgroundColor: tokens.ink }]}
              >
                <Text style={[styles.badgeText, { color: tokens.onInk }]}>
                  {position + 1}
                </Text>
              </View>
            ) : (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={[styles.ring, { borderColor: tokens.hairStrong }]}
              />
            )}
          </Pressable>
        )
      })}
      {rotation.length > 0 ? (
        <Pressable
          testID="turns-stop"
          accessibilityRole="button"
          onPress={() => {
            write([])
            onClose()
          }}
          style={({ pressed }) => [
            styles.row,
            styles.stop,
            pressed && { backgroundColor: tokens.surface2 },
          ]}
        >
          <UI_ICONS.X
            size={18}
            color={tokens.danger}
            strokeWidth={2.2}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[styles.name, { color: tokens.danger }]}>
            {words.stop}
          </Text>
        </Pressable>
      ) : null}
      </ScrollView>
    </NativeSheet>
  )
}

const BADGE = 24
/** More Members than fit the sheet's first height: the list scrolls. */
const SCROLL_FROM = 7

const styles = StyleSheet.create({
  explain: {
    ...TYPE.footnote,
    paddingHorizontal: SPACE[4],
    paddingBottom: SPACE[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: SIZE.rowMin,
    paddingHorizontal: SPACE[4],
  },
  scroll: { flexGrow: 0 },
  stop: { marginTop: SPACE[3] },
  blocked: { opacity: 0.4 },
  name: { ...TYPE.body, flex: 1 },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { ...TYPE.footnoteStrong },
  ring: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    borderWidth: 2,
  },
})
