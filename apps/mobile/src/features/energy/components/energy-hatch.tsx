/**
 * Verbruik's hatch for "teruggeleverd" (APP-1313, `designs/energy/usage_final.md`):
 * the Home group's `text` (light) or `fill` (dark) in diagonal lines on its
 * wash, so export reads apart from solar's solid fill.
 *
 * One path of lines and not an SVG `Pattern`: iOS draws a rotated 4 pt
 * pattern as rows of dots.
 */
import { StyleSheet, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'

import { useTokens } from '../../../theme/tokens'

/** The tallest and widest bar the lines fill; the Svg clips what is over. */
const HEIGHT = 64
const WIDTH = 160
/** 4 pt between the lines, measured across them. */
const STEP = 4 * Math.SQRT2

const LINES = Array.from(
  { length: Math.ceil((WIDTH + HEIGHT) / STEP) },
  (_, index) => `M${(index * STEP).toFixed(2)} 0l${-HEIGHT} ${HEIGHT}`,
).join('')

export function EnergyHatch() {
  const tokens = useTokens()
  const home = tokens.tintOf('home')
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: home.wash }]}>
      <Svg width="100%" height="100%">
        <Path
          d={LINES}
          stroke={tokens.scheme === 'dark' ? home.fill : home.text}
          strokeWidth={1.5}
        />
      </Svg>
    </View>
  )
}
