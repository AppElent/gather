/**
 * The leading column of an AH row: AH's picture of a product while the picker
 * has one, else a neutral tile with a package or, for an item that goes as
 * text, lines of text. Never AH's logo or colours.
 */
import { Image } from 'expo-image'
import { StyleSheet, View } from 'react-native'

import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SIZE, useTokens } from '../../theme/tokens'

export function AhThumb({
  kind,
  uri,
}: {
  kind: 'product' | 'text'
  uri?: string | null
}) {
  const tokens = useTokens()
  const box = [styles.thumb, { backgroundColor: tokens.surface2 }]
  if (uri)
    return (
      <Image
        source={{ uri }}
        style={box}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
    )
  const Glyph = kind === 'product' ? UI_ICONS.Package : UI_ICONS.TextLines
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={box}
    >
      <Glyph size={22} color={tokens.muted} strokeWidth={2} />
    </View>
  )
}

const styles = StyleSheet.create({
  thumb: {
    width: SIZE.thumb,
    height: SIZE.thumb,
    borderRadius: RADIUS.thumb,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
