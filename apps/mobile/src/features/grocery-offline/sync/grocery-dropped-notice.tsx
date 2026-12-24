/**
 * "Groceries: 1 change not applied: melk was removed" over whatever phone
 * screen is open when the outbox drains (APP-2128), not only on a grocery
 * list. It stays until dismissed here or seen on a grocery list, which shows
 * the same refusals itself (`GroceryOfflineNotice`). Above the Group gate, as
 * the outbox is, so a Member removed from their last Group still hears it.
 * At most three lines, the dismiss beside the first: many refusals or large
 * text never push it off screen; the grocery list shows them in full.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { fmt, useI18n } from '../../../i18n'
import { UI_ICONS } from '../../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { notAppliedText } from './grocery-offline-notice'
import { useDroppedElsewhere } from './grocery-offline-provider'

const MAX_LINES = 3

export function GroceryDroppedNotice() {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const insets = useSafeAreaInsets()
  const { unseen, dismiss } = useDroppedElsewhere()
  if (unseen.length === 0) return null
  const words = t.tasks.grocery.offline
  return (
    <View
      testID="grocery-dropped-elsewhere"
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: tokens.surface,
          borderBottomColor: tokens.hair,
          paddingTop: insets.top + SPACE[2],
        },
      ]}
    >
      <Text
        numberOfLines={MAX_LINES}
        style={[TYPE.footnote, styles.text, { color: tokens.ink }]}
      >
        {fmt(words.elsewhere, { text: notAppliedText(t, locale, unseen) })}
      </Text>
      <Pressable
        testID="grocery-dropped-elsewhere-dismiss"
        accessibilityRole="button"
        accessibilityLabel={words.dismiss}
        hitSlop={12}
        onPress={dismiss}
      >
        <UI_ICONS.X size={16} color={tokens.muted} strokeWidth={2.2} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE[3],
    paddingHorizontal: SPACE[4],
    paddingBottom: SPACE[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
})
