/**
 * The iPhone widgets' background refresh (APP-1839). With Gather closed, the
 * snapshot otherwise ages until somebody opens the app: after 6 hours the
 * widgets call it stale, and another Member's write never reaches them.
 *
 * iOS decides when, and whether, the task runs (`expo-background-task`, a
 * `BGProcessingTask`), so this makes the widgets fresher only some of the time.
 * One run is `refreshHomeWidgets`; this module gives it the real Clerk token,
 * the Convex HTTP client and the App Group.
 *
 * The task is defined when the bundle loads (`index.ts` imports this module
 * before the router) and scheduled only where widgets exist: iOS with the
 * local module (`homeWidgetsSupported`).
 *
 * **It runs after iOS killed the app too (APP-1902).** iOS then connects no
 * scene, so `plugins/headless-react-native/` starts React Native without one
 * in release builds. No route renders and no `ClerkProvider` mounts, so a run
 * loads Clerk itself (`headless-clerk.ts`). Debug builds start JavaScript only
 * with a scene. Simulators run no background tasks at all
 * (`supportsBackgroundTasks`); check it on a phone.
 */
import { getClerkInstance } from '@clerk/expo'
import { resourceCache } from '@clerk/expo/resource-cache'
import { tokenCache } from '@clerk/expo/token-cache'
import { ConvexHttpClient } from 'convex/browser'
import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'

import {
  homeWidgetsSupported,
  writeWidgetSnapshot,
} from '../../../modules/home-widgets'
import { publishableKey } from '../../auth/config'
import { api } from '../../convex/api'
import { CONVEX_URL } from '../../convex/url'
import { initialLocale } from '../../i18n'
import {
  lastGroceryListKey,
  PREFERENCE_KEYS,
  readPreference,
} from '../../prefs/localPreference'
import { appScheme } from './app-scheme'
import { convexTokenFrom, loadThenWait } from './clerk-convex-token'
import { forgetHomeWidgets } from './forget-home-widgets'
import { headlessClerk } from './headless-clerk'
import { refreshHomeWidgets } from './refresh-home-widgets'

export const HOME_WIDGETS_TASK = 'gather-home-widgets-refresh'

/** iOS treats it as a floor and usually waits longer. */
const MINIMUM_INTERVAL_MINUTES = 60

/**
 * The app's providers load Clerk, or `headlessClerk` does when no React root
 * started. A run waits for it, well inside iOS's time for a run.
 */
const CLERK_WAIT_MS = 15_000

/**
 * What `ClerkProvider` passes to `load` on a phone, for a load without it.
 * `sdkMetadata` is left to clerk-js: it only labels the requests.
 */
const HEADLESS_LOAD_OPTIONS = {
  publishableKey,
  standardBrowser: false,
  experimental: {
    rethrowOfflineNetworkErrors: true,
    runtimeEnvironment: 'headless',
  },
}

/** The provider's instance; created with its options when the run is first. */
function clerkInstance() {
  try {
    // Without options, so the provider's token cache stays in place.
    return getClerkInstance()
  } catch {
    return getClerkInstance({
      publishableKey,
      tokenCache,
      __experimental_resourceCache: resourceCache,
    })
  }
}

async function convexToken(): Promise<string | null> {
  const clerk = clerkInstance()
  return convexTokenFrom(
    await loadThenWait(
      clerk,
      () => headlessClerk.load(clerk, HEADLESS_LOAD_OPTIONS),
      { timeoutMs: CLERK_WAIT_MS },
    ),
  )
}

function client(token: string) {
  const convex = new ConvexHttpClient(CONVEX_URL)
  convex.setAuth(token)
  return convex
}

async function runRefresh() {
  const outcome = await refreshHomeWidgets({
    widgetsGroup: () => readPreference(PREFERENCE_KEYS.widgetsGroup),
    token: convexToken,
    myGroups: (token) => client(token).query(api.groups.myGroups, {}),
    snapshot: (token, args) => client(token).query(api.widgets.snapshot, args),
    groceryListId: (slug) =>
      readPreference(lastGroceryListKey(slug)) ?? undefined,
    locale: initialLocale,
    scheme: appScheme(),
    now: Date.now,
    write: writeWidgetSnapshot,
    forget: forgetHomeWidgets,
  })
  return outcome === 'failed'
    ? BackgroundTask.BackgroundTaskResult.Failed
    : BackgroundTask.BackgroundTaskResult.Success
}

if (homeWidgetsSupported) TaskManager.defineTask(HOME_WIDGETS_TASK, runRefresh)

/** Asks iOS to run the refresh from time to time. Registering again is a no-op. */
export async function scheduleHomeWidgetsRefresh(): Promise<void> {
  if (!homeWidgetsSupported) return
  try {
    await BackgroundTask.registerTaskAsync(HOME_WIDGETS_TASK, {
      minimumInterval: MINIMUM_INTERVAL_MINUTES,
    })
  } catch {
    // Background App Refresh off, or a build without the capability: the
    // widgets keep their foreground refresh.
  }
}
