import { View } from 'react-native'
import { useTvAuth } from '../src/auth/TvAuthProvider'
import { HomeScreen } from '../src/screens/HomeScreen'
import { SignInScreen } from '../src/screens/SignInScreen'
import { useColors } from '../src/theme'

export default function Index() {
  const { status } = useTvAuth()
  const colors = useColors()
  if (status === 'loading')
    return <View style={{ flex: 1, backgroundColor: colors.ground }} />
  return status === 'signed-in' ? <HomeScreen /> : <SignInScreen />
}
