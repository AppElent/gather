/**
 * Which store a grocery list is for (APP-1185): `Albert Heijn` or `Geen`, from
 * a native menu on the row. In the list's settings and in New list.
 */
import { MenuView } from '@expo/ui/community/menu'
import {
  type GroceryRetailer,
  isGroceryRetailer,
} from '@gather/core/groceries'
import { StyleSheet, Text } from 'react-native'

import { useI18n } from '../../i18n'
import { TYPE, useTokens } from '../../theme/tokens'
import { InsetRow } from '../../ui/inset-list'

const NONE = 'none'
/** A name, so the same in every language. */
const AH_NAME = 'Albert Heijn'

export function StoreMenuRow({
  testID,
  value,
  onChange,
}: {
  testID: string
  value: GroceryRetailer | null
  onChange: (next: GroceryRetailer | null) => void
}) {
  const { t } = useI18n()
  const tokens = useTokens()
  const words = t.tasks.grocery.ah
  const shown = value === 'albert-heijn' ? AH_NAME : words.storeNone
  return (
    <MenuView
      shouldOpenOnLongPress={false}
      actions={[
        {
          id: 'albert-heijn',
          title: AH_NAME,
          state: value === 'albert-heijn' ? 'on' : 'off',
        },
        {
          id: NONE,
          title: words.storeNone,
          state: value === null ? 'on' : 'off',
        },
      ]}
      onPressAction={({ nativeEvent }) => {
        const next = isGroceryRetailer(nativeEvent.event)
          ? nativeEvent.event
          : null
        if (next !== value) onChange(next)
      }}
    >
      <InsetRow
        testID={testID}
        title={words.store}
        accessibilityLabel={`${words.store}, ${shown}`}
        trailing={
          <Text style={[styles.value, { color: tokens.muted }]}>{shown}</Text>
        }
        chevron
      />
    </MenuView>
  )
}

const styles = StyleSheet.create({
  value: { ...TYPE.body, flexShrink: 1, textAlign: 'right' },
})
