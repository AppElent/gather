import qrcode from 'qrcode-generator'
import { View } from 'react-native'

export function Qr({ value, size = 360 }: { value: string; size?: number }) {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  const cell = Math.floor(size / (n + 2))
  return (
    <View style={{ backgroundColor: 'white', padding: cell, alignSelf: 'center' }}>
      {Array.from({ length: n }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {Array.from({ length: n }, (_, c) => (
            <View key={c} style={{ width: cell, height: cell, backgroundColor: qr.isDark(r, c) ? 'black' : 'white' }} />
          ))}
        </View>
      ))}
    </View>
  )
}
