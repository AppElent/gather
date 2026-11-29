import { Platform } from 'react-native'
import type { Messages } from '../../i18n'
import {
  showActionSheet,
  showAlert,
} from '../../observability/native-presentation'
import type { EventScope } from './calendarDraft'

const SCOPES: EventScope[] = ['this', 'following', 'series']

/**
 * Asks which occurrences of a repeating event a save or a delete is for
 * (APP-330): This event only, This and following, or the whole series.
 * Cancel, or a tap away, asks for nothing.
 */
export function askEventScope(
  kind: 'save' | 'delete',
  t: Messages,
  onScope: (scope: EventScope) => void,
) {
  const words = t.calendar.scope
  const options =
    kind === 'save'
      ? [words.this, words.following, words.series]
      : [words.deleteThis, words.deleteFollowing, words.deleteSeries]
  const title = kind === 'save' ? words.editTitle : words.deleteTitle
  const message = kind === 'save' ? words.editMessage : words.deleteMessage
  if (Platform.OS !== 'ios') {
    showAlert(title, message, [
      ...options.map((text, index) => ({
        text,
        style: kind === 'delete' ? ('destructive' as const) : undefined,
        onPress: () => onScope(SCOPES[index]),
      })),
      { text: words.cancel, style: 'cancel' as const },
    ])
    return
  }
  showActionSheet(
    {
      title,
      message,
      options: [...options, words.cancel],
      cancelButtonIndex: options.length,
      ...(kind === 'delete' ? { destructiveButtonIndex: [0, 1, 2] } : {}),
    },
    (index) => {
      const scope = SCOPES[index]
      if (scope) onScope(scope)
    },
  )
}
