/**
 * A record's first letter where it has no photo (APP-1258): the group's
 * `text` on its `wash`, in the same box a photo would fill, so a list of
 * records without photos is still told apart at a glance. On a `wash` ground
 * the letter stands on `surface`, as group text never sits on its own wash
 * twice.
 *
 * The letter is decoration beside the record's name, so it is hidden from
 * assistive technology, and it does not grow with Dynamic Type: the name
 * beside it does. At 22 pt and up, bold, it is large text, which needs 3:1;
 * kitchen `text` on `wash` gives 4.2:1 light and 8.0:1 dark.
 */
import { StyleSheet, Text, View } from 'react-native'

import { type ModuleGroup, RADIUS, SIZE, TYPE, useTokens } from '../theme/tokens'

export function InitialTile({
  initial,
  group,
  size = 'thumb',
  onWash = false,
}: {
  initial: string
  group: ModuleGroup
  /** `thumb` beside a row (46 pt), `l` under a large title (56 pt). */
  size?: 'thumb' | 'l'
  /** True where the tile stands on the group's wash. */
  onWash?: boolean
}) {
  const tokens = useTokens()
  const tint = tokens.tintOf(group)
  return (
    <View
      testID="initial-tile"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        size === 'l' ? styles.large : styles.thumb,
        { backgroundColor: onWash ? tokens.surface : tint.wash },
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[
          size === 'l' ? styles.largeLetter : styles.letter,
          { color: tint.text },
        ]}
      >
        {initial}
      </Text>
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
  large: {
    width: SIZE.tileL,
    height: SIZE.tileL,
    borderRadius: RADIUS.tileL,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { ...TYPE.title2 },
  largeLetter: { ...TYPE.numeralL },
})
