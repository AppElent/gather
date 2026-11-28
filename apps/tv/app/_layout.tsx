import { Stack } from 'expo-router'
import { Text, View } from 'react-native'
import { TvAuthProvider, useTvConfig } from '../src/auth/TvAuthProvider'
import { CurrentGroupProvider } from '../src/group/CurrentGroup'
import { useMessages } from '../src/i18n'
import { useColors } from '../src/theme'

export default function RootLayout() {
  const config = useTvConfig()
  if (!config) return <Unconfigured />
  return (
    <TvAuthProvider config={config}>
      <CurrentGroupProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </CurrentGroupProvider>
    </TvAuthProvider>
  )
}

/** A build without a Convex URL, Clerk key or TV client cannot sign in. */
function Unconfigured() {
  const colors = useColors()
  const { publicFrame } = useMessages().shell
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.ground,
      }}
    >
      <Text style={{ fontSize: 96, fontWeight: '700', color: colors.ink }}>
        {publicFrame.brand}
      </Text>
      {__DEV__ ? (
        <Text style={{ fontSize: 28, color: colors.muted }}>
          EXPO_PUBLIC_CONVEX_URL, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY or
          EXPO_PUBLIC_TV_CLERK_CLIENT_ID is missing
        </Text>
      ) : null}
    </View>
  )
}
