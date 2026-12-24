/**
 * Turns (APP-1089): which Members take turns at a repeating chore.
 *
 * The sheet lists the Group's Members with a check each; the turn order is
 * the order they are ticked in, shown as a number beside each one, so the
 * person ticked first takes the next turn when nobody has it yet. Changes
 * are written as they are made, like the Labels sheet, because a set is
 * built in several taps.
 */
import { readTaskRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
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
  // Kept here so a quick second tap builds on the first before the server
  // answers; the server's answer is the same list.
  const [rotation, setLocal] = useState<readonly string[]>(task.rotation ?? [])

  const write = (next: readonly string[]) => {
    const before = rotation
    setLocal(next)
    haptics.selectionChanged()
    setRotation({
      taskId: task.id as Id<'tasks'>,
      groupSlug: group.slug,
      rotation: next.length ? (next as Id<'users'>[]) : null,
    }).catch((error: unknown) => {
      setLocal(before)
      const refused = readTaskRefusal(error)
      if (refused === 'assignee-not-member')
        showAlert(t.tasks.assignee.refusals[refused])
      else if (refused === 'not-chores-list')
        showAlert(t.chores.refusals[refused])
    })
  }

  const toggle = (id: string) =>
    write(
      rotation.includes(id)
        ? rotation.filter((other) => other !== id)
        : [...rotation, id],
    )

  return (
    <NativeSheet title={words.sheetTitle} onClose={onClose}>
      <Text style={[styles.explain, { color: tokens.muted }]}>
        {words.explain}
      </Text>
      {people.map((person, index) => {
        const position = rotation.indexOf(person.id)
        const on = position >= 0
        return (
          <Pressable
            key={person.id}
            testID={`turns-${person.id}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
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
    </NativeSheet>
  )
}

const BADGE = 24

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
  stop: { marginTop: SPACE[3] },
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
