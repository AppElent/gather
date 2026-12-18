/**
 * Time (APP-1259): the minute a dated task is due, on the Group's clock.
 *
 * The time wheel, written on Save, as the Reminder sheet's own wheel is; "No
 * time" makes the task all-day again. A time alone sets no reminder: that is
 * the Reminder sheet's "At due time". Offered only once the task has a due
 * date, and never on a grocery list or a list Gather cannot write to.
 */
import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { NativeSheet } from '../../components/NativeSheet'
import { haptics } from '../../feedback/haptics'
import { useI18n } from '../../i18n'
import { TYPE, useTokens } from '../../theme/tokens'
import { useSheetDraft } from '../../ui/sheet-drafts'
import { useTaskActions } from './store'
import { dateOfDueTime, dueTimeOfDate } from './taskDates'
import type { Task } from './types'
import { useWriteFailed } from './writeFailed'

/** The iOS picker takes an underscore identifier; the app's locale is a language. */
const PICKER_LOCALE = { en: 'en_GB', nl: 'nl_NL' } as const

/** Where the wheel starts without a time: the morning, as a reminder does. */
const FIRST_TIME = '09:00'

export function DueTimeSheet({
  task,
  onClose,
}: {
  task: Task
  onClose: () => void
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const words = t.tasks.task.dueTime
  const actions = useTaskActions()
  const writeFailed = useWriteFailed()
  // A share keeps the picked time (APP-622).
  const draft = useSheetDraft<{ picked: string }>(`tasks:due-time:${task.id}`)
  const [picked, setPicked] = useState(
    () => draft.kept?.picked ?? task.dueTime ?? FIRST_TIME,
  )
  draft.track({ picked })

  const save = (time: string | null) => {
    haptics.selectionChanged()
    onClose()
    actions.setDueTime(task, time).catch(writeFailed)
  }

  return (
    <NativeSheet
      title={words.label}
      onClose={onClose}
      confirm={{
        label: t.common.actions.save,
        onPress: () => save(picked),
        group: 'home',
        testID: 'due-time-save',
      }}
    >
      <View style={styles.picker}>
        <DateTimePicker
          testID="due-time-picker"
          value={dateOfDueTime(picked)}
          mode="time"
          display="spinner"
          locale={PICKER_LOCALE[locale]}
          accentColor={tokens.ink}
          onValueChange={(_, next) => setPicked(dueTimeOfDate(next))}
        />
      </View>

      {task.dueTime ? (
        <Pressable
          testID="due-time-clear"
          accessibilityRole="button"
          accessibilityLabel={words.clear}
          onPress={() => save(null)}
          hitSlop={8}
          style={({ pressed }) => [styles.clear, pressed && styles.pressed]}
        >
          <Text style={[styles.clearText, { color: tokens.ink }]}>
            {words.clear}
          </Text>
        </Pressable>
      ) : null}
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  // Stretched, not centred: the wheel's Host takes its width from here and
  // collapses to nothing under `alignItems: 'center'` (expo/expo#46904).
  picker: { alignSelf: 'stretch' },
  clear: { alignSelf: 'flex-start', paddingVertical: 12 },
  clearText: { ...TYPE.bodyStrong },
  pressed: { opacity: 0.6 },
})
