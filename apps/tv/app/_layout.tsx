import '../src/sentry' // Initialize before loading the screen modules.
import type { ErrorBoundaryProps } from 'expo-router'
import { ErrorBoundary as RouterErrorBoundary, Slot, Stack, useSegments } from 'expo-router'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { TvAuthProvider, useTvConfig } from '../src/auth/TvAuthProvider'
import { CurrentGroupProvider } from '../src/group/CurrentGroup'
import { useMessages } from '../src/i18n'
import { SamplePreview } from '../src/preview/SamplePreview'
import { reportRenderError } from '../src/sentry'
import { useColors } from '../src/theme'

// Router handles render failures before the global handler sees them.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  const { error } = props
  useEffect(() => {
    reportRenderError(error)
  }, [error])
  return <RouterErrorBoundary {...props} />
}

export default function RootLayout() {
  const config = useTvConfig()
  // Development only: the sample screens need no sign-in (app/preview.tsx).
  const segments = useSegments()
  if (__DEV__ && segments[0] === 'preview') return <Slot />
  if (__DEV__ && process.env.EXPO_PUBLIC_TV_PREVIEW) {
    const [screen, lang, theme] = process.env.EXPO_PUBLIC_TV_PREVIEW.split(':')
    return <SamplePreview screen={screen} lang={lang} theme={theme} />
  }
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
