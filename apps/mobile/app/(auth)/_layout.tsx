/**
 * The signed-out half of the app.
 *
 * The redirect out of here is the one that matters for the cold start: by the
 * time this layout renders, `RootNavigator` has already waited for Clerk, so
 * `isSignedIn` is a real answer rather than `undefined`. A person with a cached
 * session is sent to `/home` on the first render, and the welcome screen below
 * never mounts — which is why the splash is not hidden from the root but from
 * whichever screen actually arrives.
 *
 * The header is a bare back chevron: the heading lives in the body of each
 * screen (see `AuthScreen`), and a header title as well would be the same words
 * twice.
 */

import { useAuth } from '@clerk/expo'
import { type Href, Redirect, Stack } from 'expo-router'

import { pendingLink } from '../../src/lib/pending-link'
import { pendingGroupLink } from '../../src/shell/pendingGroupLink'
import { useTokens } from '../../src/theme/tokens'
import { stackBackButton } from '../../src/ui/stack-back-button'

export default function AuthLayout() {
  const { isSignedIn } = useAuth()
  const tokens = useTokens()

  if (isSignedIn) {
    return (
      <Redirect
        href={
          pendingGroupLink()
            ? '/open-notification'
            : ((pendingLink() ?? '/home') as Href)
        }
      />
    )
  }

  return (
    <Stack
      screenOptions={{
        headerTitle: '',
        headerBackTitle: '',
        ...stackBackButton,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: tokens.ground },
        headerTintColor: tokens.ink,
        contentStyle: { backgroundColor: tokens.ground },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  )
}
