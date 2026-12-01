/**
 * A grocery item's meta line when it was added from Maybe needed (APP-569;
 * `designs/groceries/suggestions-568_final.md`, artboard G569-Meta): "From
 * Maybe needed", with the adder's name when another Member added it. It stays
 * through edits, since it says where the item came from. The list's row draws
 * the line and says the same words to VoiceOver.
 */
import { StyleSheet, Text, View } from 'react-native'

import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { TYPE, useTokens } from '../../theme/tokens'
import { useTaskPeople } from './assignee'
import type { Task } from './types'

/**
 * A list's words for where each item came from: null for an item that did not
 * come from Maybe needed. Called once per list, not per row.
 */
export function useSuggestionOrigin(): (task: Task) => string | null {
  const { t } = useI18n()
  const s = t.tasks.grocery.suggestions
  const me = useQuery(api.users.me, {})
  const { byId } = useTaskPeople()
  return (task) => {
    if (task.addedVia !== 'suggestion') return null
    // Somebody no longer in the Group, or not known yet, goes unnamed.
    const adder =
      task.createdBy && me && task.createdBy !== me._id
        ? byId.get(task.createdBy)
        : undefined
    return adder ? fmt(s.originBy, { name: adder.name }) : s.origin
  }
}

/** The line itself, with its spark: `text` from `useSuggestionOrigin`. */
export function SuggestionOrigin({
  taskId,
  text,
}: {
  taskId: string
  text: string
}) {
  const tokens = useTokens('kitchen')
  return (
    <View testID={`origin-${taskId}`} style={styles.origin}>
      <UI_ICONS.Spark
        size={12}
        color={tokens.accentText}
        strokeWidth={2.2}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text style={[styles.text, { color: tokens.accentText }]}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  origin: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { ...TYPE.footnoteStrong },
})
