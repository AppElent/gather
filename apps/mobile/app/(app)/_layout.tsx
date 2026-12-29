/**
 * The signed-in root stack.
 *
 * The tab bar stays fixed across Groups (ADR-0015). Profile owns Settings,
 * Account and Groups inside its tab stack (ADR-0018), so a permanent destination
 * keeps the bar available.
 *
 * Three gates, outermost first: Clerk decides whether you are here at all,
 * Convex decides whether anything may query (`ConvexSessionGate`), and the
 * Group decides what everything is scoped to. Account deletion sits above the
 * last two, because its first step takes both away while its second is still
 * running (`AccountDeleteProvider`).
 */
import { useAuth } from '@clerk/expo'
import {
  Redirect,
  Stack,
  useGlobalSearchParams,
  useNavigationContainerRef,
  usePathname,
} from 'expo-router'
import { type ReactNode, useCallback, useState } from 'react'

import { ConvexSessionGate } from '../../src/auth/ConvexSessionGate'
import { useSignOut } from '../../src/auth/useSignOut'
import { GroupPending } from '../../src/components/GroupPending'
import { NoGroup } from '../../src/components/NoGroup'
import { DropGate } from '../../src/drop/DropGate'
import { AccountDeleteProvider } from '../../src/features/account/delete/account-delete-provider'
import { AccountDeleteUnderwayScreen } from '../../src/features/account/delete/account-delete-underway-screen'
import { NamePromptSheet } from '../../src/features/account/name-prompt/name-prompt-sheet'
import { HomeWizardReader } from '../../src/features/energy/homewizard/homewizard-reader'
import { useSessionLostGroceries } from '../../src/features/grocery-offline/fallback/use-session-lost-groceries'
import { GroceryDroppedNotice } from '../../src/features/grocery-offline/sync/grocery-dropped-notice'
import {
  GroceryOfflineProvider,
  GroceryOutboxProvider,
} from '../../src/features/grocery-offline/sync/grocery-offline-provider'
import {
  HomeWidgetsNeutral,
  HomeWidgetsSync,
} from '../../src/features/home-widgets/home-widgets-sync'
import { PushPermissionProvider } from '../../src/features/notifications/push/push-permission-provider'
import { PushTaskDone } from '../../src/features/notifications/push/push-task-done'
import { WatchPairingProvider } from '../../src/features/watch/pairing/watch-pairing-provider'
import { GroupProvider } from '../../src/group/GroupProvider'
import { groupUnwindActions, type NavState } from '../../src/group/groupUnwind'
import { InviteLinkCapture } from '../../src/group/InviteLinkCapture'
import { useI18n } from '../../src/i18n'
import { appLinks } from '../../src/lib/app-links'
import { rememberPendingLink } from '../../src/lib/pending-link'
import { showAlert } from '../../src/observability/native-presentation'
import {
  hasPresentedRoute,
  useShakeToReportBlocker,
} from '../../src/observability/shake-to-report'
import { useTokens } from '../../src/theme/tokens'
import { stackBackButton } from '../../src/ui/stack-back-button'

export const unstable_settings = { anchor: '(tabs)' }

// A shake must not open the report form under a presented route (APP-439).
function ShakeToReportGate({
  blocked,
  children,
}: {
  blocked: boolean
  children: ReactNode
}) {
  useShakeToReportBlocker(blocked)
  return children
}

/**
 * Out to the welcome screen, remembering a claimed link so `(auth)` can come
 * back to it. Its own component, so only it follows the address. After a
 * sign-out the address is the last account's, so nothing is remembered.
 */
function SignedOutRedirect({ afterSignOut }: { afterSignOut: boolean }) {
  const route = appLinks.routeFromPathname(
    usePathname(),
    useGlobalSearchParams(),
  )
  rememberPendingLink(afterSignOut ? null : route)
  return <Redirect href="/" />
}

export default function AppLayout() {
  const { isSignedIn } = useAuth()
  // Groceries stand in for the session gate's wait when the connection took
  // the session with it mid-trip (APP-1255).
  const offlineGroceries = useSessionLostGroceries()
  const [wasSignedIn, setWasSignedIn] = useState(false)
  if (isSignedIn && !wasSignedIn) setWasSignedIn(true)
  const tokens = useTokens()
  const signOut = useSignOut()
  const { t } = useI18n()
  const navigation = useNavigationContainerRef()
  // ADR-0015: a switch unwinds every Group-scoped tab stack. By resetting
  // their state, not by re-keying them — that crashes Android (#235).
  const unwindTabStacks = useCallback(() => {
    const state = navigation.getRootState() as NavState | undefined
    for (const action of groupUnwindActions(state)) navigation.dispatch(action)
  }, [navigation])

  // Signing out unmounts all of this, so the confirmation is an alert, which
  // outlives it and lands on the welcome screen (APP-397).
  const sayGatherDataDeleted = useCallback(() => {
    const words = t.account.deleteAccount.dataOnly
    showAlert(words.doneTitle, words.doneBody)
  }, [t])

  // The sign-in is too old to delete with (APP-1034). Android can dismiss an
  // alert without a button; that is Cancel too.
  const askToSignInAgain = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        const words = t.account.deleteAccount.signInAgain
        showAlert(
          words.title,
          words.body,
          [
            {
              text: t.common.actions.cancel,
              style: 'cancel',
              onPress: () => resolve(false),
            },
            { text: words.confirm, onPress: () => resolve(true) },
          ],
          { onDismiss: () => resolve(false) },
        )
      }),
    [t],
  )

  if (!isSignedIn) return <SignedOutRedirect afterSignOut={wasSignedIn} />

  return (
    <AccountDeleteProvider
      onGatherDataDeleted={sayGatherDataDeleted}
      askToSignInAgain={askToSignInAgain}
      underway={({ state, retryLogin }) => (
        <AccountDeleteUnderwayScreen
          state={state}
          retryLogin={retryLogin}
          onSignOut={signOut}
        />
      )}
    >
      <ConvexSessionGate
        pending={<GroupPending />}
        offline={offlineGroceries}
        onSignOut={signOut}
      >
        {/* Asks nothing at launch; registers this phone's token when allowed. */}
        <PushPermissionProvider>
        {/* A task reminder's Done button (APP-305). */}
        <PushTaskDone />
        {/* Once per account with no name (APP-665); outside the Group gate,
            so a new account with no Group yet is asked too. */}
        <NamePromptSheet />
        {/* Outside the Group gate too: an invite is for somebody with no Group. */}
        <InviteLinkCapture />
        {/* Groceries' outbox (APP-1255) goes out above the Group gate, so a
            Member removed from their last Group still has it answered. */}
        <GroceryOutboxProvider>
        <GroupProvider
          pending={<GroupPending />}
          none={
            <>
              {/* The widgets show nobody's day (APP-1256). */}
              <HomeWidgetsNeutral />
              <NoGroup onSignOut={signOut} />
            </>
          }
          onSwitch={unwindTabStacks}
        >
          {/* Inside both gates, because the chooser needs the Group and needs this
              stack to be pushed onto. The Drop itself was captured further up. */}
          <DropGate />
          {/* Reads a paired HomeWizard while the app is open at home (APP-498). */}
          <HomeWizardReader />
          {/* The iPhone widgets' snapshot of this Group (APP-1256). */}
          <HomeWidgetsSync />
          {/* Pairs this phone's Apple Watch by itself (APP-658); needs the
              Current Group, and Settings › Apple Watch reads it. */}
          <WatchPairingProvider>
          {/* Groceries keep working without signal (APP-1255): the copy of
              the Current Group's grocery lists, and the outbox. */}
          <GroceryOfflineProvider>
          <Stack
            layout={({ state, descriptors, children }) => (
              <ShakeToReportGate
                blocked={hasPresentedRoute(state, descriptors)}
              >
                {children}
              </ShakeToReportGate>
            )}
            screenOptions={{
              headerShown: false,
              ...stackBackButton,
              contentStyle: { backgroundColor: tokens.ground },
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="open-notification" />
            <Stack.Screen name="join" />
            <Stack.Screen name="drop" />
          </Stack>
          </GroceryOfflineProvider>
          </WatchPairingProvider>
        </GroupProvider>
        {/* What the outbox could not apply, over any screen (APP-2128). */}
        <GroceryDroppedNotice />
        </GroceryOutboxProvider>
        </PushPermissionProvider>
      </ConvexSessionGate>
    </AccountDeleteProvider>
  )
}
