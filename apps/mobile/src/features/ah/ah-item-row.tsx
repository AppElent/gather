/**
 * The AH product of one grocery item, as a row of the item screen's property
 * card (screen 10 of `designs/groceries/naar-ah_final.md`): which product, and
 * who chose it for the Group.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { ahProductLine, type ChosenAhProduct } from './ah-products'
import { AhThumb } from './ah-thumb'

export function AhItemRow({
  product,
  loaded,
  onPress,
}: {
  product: ChosenAhProduct | null
  /** Whether Convex said which product, or that there is none. */
  loaded: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const line = product ? ahProductLine(product) : null
  const meta = !loaded
    ? ' '
    : product && line
      ? product.chosenBy
        ? fmt(words.itemProductBy, { product: line, name: product.chosenBy })
        : line
      : words.itemProductNone
  return (
    <Pressable
      testID="detail-ah-product"
      accessibilityRole="button"
      accessibilityLabel={[words.itemProduct, meta.trim()]
        .filter(Boolean)
        .join(', ')}
      accessibilityState={{ disabled: !loaded }}
      disabled={!loaded}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      <AhThumb kind="product" />
      <View style={styles.text}>
        <Text style={[TYPE.body, { color: tokens.ink }]}>
          {words.itemProduct}
        </Text>
        <Text style={[TYPE.footnote, { color: tokens.muted }]}>{meta}</Text>
      </View>
      <UI_ICONS.ChevronRight
        size={18}
        color={tokens.muted}
        strokeWidth={1.8}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 62,
    // The property card's own inset, filled edge to edge while pressed.
    marginHorizontal: -14,
    paddingHorizontal: 14,
    paddingVertical: SPACE[2],
  },
  text: { flex: 1, gap: 2 },
})
