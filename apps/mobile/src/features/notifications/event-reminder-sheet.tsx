/**
 * The Reminder sheet (APP-333, design H1): None, At time of event, 5, 15,
 * 30 minutes, 1 hour and 1 day before, with "Your default" under the one the
 * person's default is. A choice takes effect as it is made; Done closes.
 *
 * The same sheet sets the default itself in Settings → Notifications, where
 * there is no default to mark and None means no reminder for timed events.
 */
import {
  type EventReminderSetting,
  reminderChoiceLabel,
  reminderChoices,
} from '@gather/core/event-reminders'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, useInsetSeparator } from '../../ui/inset-list'
import { radioProps } from '../../ui/radio-props'

export function EventReminderSheet({
  allDay,
  selected,
  personDefault,
  footnote,
  onChoose,
  onClose,
}: {
  allDay: boolean
  /** The choice shown checked. */
  selected: EventReminderSetting
  /** The person's default, marked "Your default"; absent in Settings. */
  personDefault?: EventReminderSetting
  footnote?: string
  onChoose: (setting: EventReminderSetting) => void
  onClose: () => void
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  const words = t.notifications.eventReminders
  const choices = reminderChoices(allDay, selected)
  return (
    <NativeSheet title={words.reminder} onClose={onClose} doneBar>
      <InsetList>
        {choices.map((choice) => (
          <ChoiceRow
            key={String(choice)}
            label={reminderChoiceLabel(choice, allDay, words.choices)}
            note={
              personDefault !== undefined && choice === personDefault
                ? words.yourDefault
                : undefined
            }
            selected={choice === selected}
            onPress={() => onChoose(choice)}
            testID={`event-reminder-${choice}`}
          />
        ))}
      </InsetList>
      {footnote ? (
        <Text style={[styles.footnote, { color: tokens.muted }]}>
          {footnote}
        </Text>
      ) : null}
    </NativeSheet>
  )
}

function ChoiceRow({
  label,
  note,
  selected,
  onPress,
  testID,
}: {
  label: string
  note?: string
  selected: boolean
  onPress: () => void
  testID: string
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  const separator = useInsetSeparator()
  return (
    <Pressable
      testID={testID}
      {...radioProps(selected, t.a11y.radioButton)}
      accessibilityLabel={note ? `${label}, ${note}` : label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      <View style={[styles.rowContent, separator]}>
        <View style={styles.text}>
          <Text style={[styles.label, { color: tokens.ink }]}>{label}</Text>
          {note ? (
            <Text style={[styles.note, { color: tokens.muted }]}>{note}</Text>
          ) : null}
        </View>
        {selected ? <UI_ICONS.Check size={20} color={tokens.ink} /> : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { paddingLeft: SPACE[4] },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: SIZE.rowMin,
    paddingRight: SPACE[4],
  },
  text: { flex: 1, paddingVertical: SPACE[2] },
  label: { ...TYPE.body },
  note: { ...TYPE.footnote },
  footnote: { ...TYPE.footnote, paddingHorizontal: 4, marginTop: SPACE[2] },
})
