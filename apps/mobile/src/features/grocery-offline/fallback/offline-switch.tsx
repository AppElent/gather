/**
 * The gate's offline fallback holds two things (APP-1255): the grocery lists
 * and the Loyalty cards. This switch, over either, moves between them.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useI18n } from '../../../i18n'
import { RADIUS, SIZE, TYPE, useTokens } from '../../../theme/tokens'

export type OfflineView = 'groceries' | 'cards'

export function OfflineSwitch({
  view,
  onChange,
}: {
  view: OfflineView
  onChange: (view: OfflineView) => void
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const options: { view: OfflineView; label: string }[] = [
    { view: 'groceries', label: t.modules.byId.groceries.label },
    { view: 'cards', label: t.modules.byId['loyalty-cards'].label },
  ]
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { backgroundColor: tokens.surface2 }]}
    >
      {options.map((option) => {
        const selected = option.view === view
        return (
          <Pressable
            key={option.view}
            testID={`offline-switch-${option.view}`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.view)}
            style={[styles.option, selected && { backgroundColor: tokens.surface }]}
          >
            <Text
              style={[
                TYPE.subhead,
                { color: selected ? tokens.ink : tokens.muted },
                selected && styles.selected,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: RADIUS.pill, padding: 3 },
  option: {
    flex: 1,
    minHeight: SIZE.hitMin - 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.pill,
  },
  selected: { fontWeight: '600' },
})
