/**
 * The root of the app, and the answer to the cold-start question.
 *
 * ## Why the router is not mounted straight away
 *
 * On a cold start Clerk has to read the session token out of the keychain and
 * exchange it before it can say whether anyone is signed in. That takes a few
 * hundred milliseconds, and for the whole of it `useAuth().isSignedIn` is
 * `undefined`. Mount the router into that window and the first thing a person
 * with a perfectly good session sees is the welcome screen, which then vanishes
 * — the "flash" #147 asks us not to have.
 *
 * So the tree below renders **nothing** until Clerk has resolved, and the native
 * splash is held over the gap with `preventAutoHideAsync()`. The first screen
 * the router ever mounts is therefore the correct one, and it hides the splash
 * itself once it has laid out (`useHideSplash`) — hiding it from here would
 * uncover a frame of empty background while the redirect resolves.
 *
 * ## Why there is a timeout
 *
 * A held splash with no escape hatch is a hang. If Clerk cannot be reached —
 * aeroplane mode, a dead instance — `isLoaded` never flips and the app is a
 * static image forever. After `SPLASH_TIMEOUT_MS` we give up on the splash and
 * show `<AuthUnavailable>` instead, which says what is happening and gets
 * replaced automatically if Clerk turns up late.
 */

import { ClerkProvider, useAuth, useClerk } from '@clerk/expo'
import { resourceCache } from '@clerk/expo/resource-cache'
import { tokenCache } from '@clerk/expo/token-cache'
import { BottomSheetModalProvider } from '@expo/ui/community/bottom-sheet'
import * as Sentry from '@sentry/react-native'
import type { ErrorBoundaryProps } from 'expo-router'
import { ErrorBoundary as RouterErrorBoundary, Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useState } from 'react'
import { LogBox, StyleSheet, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { publishableKey } from '../src/auth/config'
import {
  AvailabilityProvider,
  useAvailability,
} from '../src/availability/AvailabilityProvider'
import { useLostFor } from '../src/availability/useLostFor'
import { AuthUnavailable } from '../src/components/AuthUnavailable'
import { ConnectionLostBanner } from '../src/components/ConnectionLostBanner'
import { clearLastKnown } from '../src/convex/lastKnown'
import { AppConvexProvider } from '../src/convex/provider'
import { DropProvider } from '../src/drop/DropProvider'
import { OfflineGroceries } from '../src/features/grocery-offline/fallback/offline-groceries'
import {
  OfflineSwitch,
  type OfflineView,
} from '../src/features/grocery-offline/fallback/offline-switch'
import { useOfflineGroceries } from '../src/features/grocery-offline/fallback/use-offline-groceries'
import { forgetHomeWidgets } from '../src/features/home-widgets/forget-home-widgets'
import { headlessClerk } from '../src/features/home-widgets/headless-clerk'
import {
  OfflineCopyBoundary,
  OfflineLoyaltyCards,
} from '../src/features/loyalty-cards/offline/offline-loyalty-cards'
import { useOfflineCards } from '../src/features/loyalty-cards/offline/use-offline-cards'
import { PushReleaseRetry } from '../src/features/notifications/push/push-release-retry'
import { PushTapLinks } from '../src/features/notifications/push/push-tap-links'
import { forgetInvite } from '../src/group/inviteLink'
import { LocaleProvider, useI18n } from '../src/i18n'
import { sentryEnabled, setFeedbackLocale } from '../src/observability/init'
import { useNavigationBreadcrumbs } from '../src/observability/navigation'
import { reportError } from '../src/observability/report'
import { releaseTouchHolds } from '../src/observability/shake-to-report'
import { HomeScreenActionLinks } from '../src/shell/HomeScreenActionLinks'
import { AppearanceProvider } from '../src/theme/appearance'
import { NativeChrome } from '../src/theme/NativeChrome'

// Clerk and Convex own the grace period together. Appearance and language stay
// outside both so the Unavailable gate remains locally usable.

// Clerk warns, on every reload, that the key is a development one. It is, on
// purpose, and the warning covers the whole screen in the dev client. Silenced
// by exact prefix so that any *other* Clerk warning still gets through.
LogBox.ignoreLogs(['Clerk: Clerk has been loaded with development keys'])

// A React root is starting: `ClerkProvider` loads Clerk from here on, also for
// the widgets' background refresh (APP-1902).
headlessClerk.markReactRootStarted()

SplashScreen.preventAutoHideAsync()
SplashScreen.setOptions({ duration: 220, fade: true })

/**
 * Expo Router's own error screen, kept as it is, plus a report. Its boundary
 * catches what would otherwise reach the global handler, so Sentry would never
 * see it. The Search tab has its own boundary and reports the same way.
 */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  const { error } = props
  useEffect(() => {
    reportError(error)
  }, [error])
  return <RouterErrorBoundary {...props} />
}

/**
 * `Sentry.wrap` mounts the report form's provider (APP-439), so it wraps only a
 * bundle that reports. Its touch breadcrumbs never leave the phone: the
 * scrubber drops every category but navigation and network.
 */
export default sentryEnabled ? Sentry.wrap(RootLayout) : RootLayout

function RootLayout() {
  return (
    // Both outside Clerk on purpose, and the nesting is the enforcement rather
    // than a comment about it: appearance and language are properties of this
    // phone, held locally, and have to keep working when the service does not —
    // including on the Unavailable gate below, which is drawn in the scheme and
    // the language its reader chose rather than the ones their device implies.
    // Neither provider reads a session or a query, so neither can be put back
    // inside one without something below it breaking first.
    <AppearanceProvider>
      <LocaleProvider>
        {/* Above Clerk and above the Group, because a share can arrive at an
            app that is signed out or still asking which Groups exist. Holding
            the payload one layer above both gates is what makes "share, sign
            in, and it is still there" fall out rather than be built
            (ADR-0028). */}
        <DropProvider>
          <ClerkProvider
            publishableKey={publishableKey}
            tokenCache={tokenCache}
            // Clerk restores the signed-in session from this phone when it
            // cannot reach its servers, so the offline fallback below knows
            // whose saved Loyalty cards it may show (APP-143). Clerk's own
            // offline support; Convex still checks every token it is given.
            __experimental_resourceCache={resourceCache}
          >
            {/* Above the router, like Clerk itself: the client holds one websocket
              and its authentication follows the session, so it must not be torn
              down and rebuilt as screens come and go. Signed-out screens simply
              never query. */}
            <AppConvexProvider>
              <AvailabilityProvider>
                <SafeAreaProvider>
                  <GestureHandlerRootView
                    style={styles.root}
                    // Any touch means an open native menu is gone (APP-456).
                    onTouchStartCapture={(event) =>
                      releaseTouchHolds(event.nativeEvent.timestamp)
                    }
                  >
                    <BottomSheetModalProvider>
                      <NativeChrome>
                        <RootNavigator />
                      </NativeChrome>
                    </BottomSheetModalProvider>
                  </GestureHandlerRootView>
                </SafeAreaProvider>
              </AvailabilityProvider>
            </AppConvexProvider>
          </ClerkProvider>
        </DropProvider>
      </LocaleProvider>
    </AppearanceProvider>
  )
}

function RootNavigator() {
  const { mode, retry, retrying } = useAvailability()
  const { userId } = useAuth()
  const { status } = useClerk()
  const { locale } = useI18n()
  useNavigationBreadcrumbs()

  // The report form speaks the language the app is showing.
  useEffect(() => {
    setFeedbackLocale(locale)
  }, [locale])

  // Confirmed sign-out, however it happened (here, another device, an expired
  // session): the saved copy, the confirmed-account marker, an unused invite
  // and the iPhone widgets' day (APP-1256) go with it.
  const signedOut = mode === 'signed-out' && status === 'ready'
  useEffect(() => {
    if (!signedOut) return
    clearLastKnown()
    forgetInvite()
    forgetHomeWidgets()
  }, [signedOut])

  // The offline fallback's cards, held through a Try again (APP-143).
  const offline = useOfflineCards(mode, userId)
  // And the grocery lists, with the outbox they write to (APP-1255).
  const groceries = useOfflineGroceries(mode, userId)
  const [offlineView, setOfflineView] = useState<OfflineView>('groceries')
  const holding = offline.retrying || groceries.retrying
  const connectionLost = useLostFor(mode !== 'connection-lost')

  // Still behind the splash. Rendering nothing is the point.
  if (mode === 'splash' && !holding) return null

  if (mode === 'unavailable' || holding) {
    const gate = <AuthUnavailable onRetry={retry} retrying={retrying} />
    // The gate's offline fallback (APP-143, APP-1255): the saved grocery
    // lists, whose changes wait in the outbox, and display-only views of the
    // saved Loyalty cards; neither makes a Convex call. Every protected
    // screen stays behind the gate; once Convex authenticates, `mode` leaves
    // `unavailable` and the router below replaces this.
    const cards = offline.cards.length > 0
    const lists = (groceries.copy?.lists.length ?? 0) > 0
    if (!cards && !lists) return gate
    const busy = retrying || holding
    const header =
      cards && lists ? (
        <OfflineSwitch view={offlineView} onChange={setOfflineView} />
      ) : undefined
    return (
      <OfflineCopyBoundary fallback={gate}>
        {lists && (offlineView === 'groceries' || !cards) ? (
          <OfflineGroceries
            offline={groceries}
            onRetry={retry}
            retrying={busy}
            header={header}
          />
        ) : (
          <OfflineLoyaltyCards
            cards={offline.cards}
            onRetry={retry}
            retrying={busy}
            header={header}
          />
        )}
      </OfflineCopyBoundary>
    )
  }

  return (
    <View style={styles.root}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
      </Stack>
      {/* The app icon's quick actions and the Control Center control (APP-207): after the router exists. */}
      <HomeScreenActionLinks />
      {/* A tapped notification opens its task or event (APP-298). */}
      <PushTapLinks />
      {/* A sign-out's push release that has not landed yet (APP-298). */}
      <PushReleaseRetry />
      {/* A blip of the socket shows nothing (APP-2128); writes route at once. */}
      {connectionLost ? <ConnectionLostBanner /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
})
