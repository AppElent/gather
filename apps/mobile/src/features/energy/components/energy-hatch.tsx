/**
 * Verbruik's hatch for "teruggeleverd" (APP-1313, `designs/energy/usage_final.md`):
 * the Home group's `text` (light) or `fill` (dark) in diagonal lines on its
 * wash, so export reads apart from solar's solid fill.
 */
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg'

import { useTokens } from '../../../theme/tokens'

export function EnergyHatch({ id }: { id: string }) {
  const tokens = useTokens()
  const home = tokens.tintOf('home')
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: home.wash }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern
            id={id}
            width={4}
            height={4}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <Line
              x1={0}
              y1={0}
              x2={0}
              y2={4}
              stroke={tokens.scheme === 'dark' ? home.fill : home.text}
              strokeWidth={1.5}
            />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}

