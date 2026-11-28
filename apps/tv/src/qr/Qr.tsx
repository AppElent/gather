import { useMemo } from 'react'
import { View } from 'react-native'
import { qrMatrix } from './qrMatrix'

/** The four-module quiet zone QR readers need. */
const QUIET = 4

/**
 * A QR code drawn with Views, one per dark run. Always dark on white, in both
 * appearances: phone cameras read that best.
 */
export function Qr({
  value,
  size,
  label,
}: {
  value: string
  size: number
  label: string
}) {
  const matrix = useMemo(() => qrMatrix(value), [value])
  if (!matrix) return null
  const module = Math.max(1, Math.floor(size / (matrix.size + QUIET * 2)))
  const side = module * matrix.size
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityRole="image"
      style={{ backgroundColor: '#FFFFFF', padding: module * QUIET }}
    >
      <View style={{ width: side, height: side }}>
        {matrix.rows.map((runs, y) =>
          runs.map(([x, length]) => (
            <View
              key={`${y}:${x}`}
              style={{
                position: 'absolute',
                top: y * module,
                left: x * module,
                width: length * module,
                height: module,
                backgroundColor: '#000000',
              }}
            />
          )),
        )}
      </View>
    </View>
  )
}
