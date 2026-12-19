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
 * The task is defined when the bundle loads (`app/_layout.tsx` imports this
 * module), because iOS can start the app just to run it. It is scheduled only
 * where widgets exist: iOS with the local module (`homeWidgetsSupported`).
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
import { CONVEX_URL } from '../../convex/provider'
import { initialLocale } from '../../i18n'
import {
  lastGroceryListKey,
  PREFERENCE_KEYS,
  readPreference,
} from '../../prefs/localPreference'
import { appScheme } from './app-scheme'
import { forgetHomeWidgets } from './forget-home-widgets'
import { refreshHomeWidgets } from './refresh-home-widgets'

export const HOME_WIDGETS_TASK = 'gather-home-widgets-refresh'

/** iOS treats it as a floor and usually waits longer. */
const MINIMUM_INTERVAL_MINUTES = 60

/**
 * The app's providers load Clerk, also when iOS starts the app for this task.
 * A run that starts first waits for them, well inside iOS's time for a run.
 */
const CLERK_WAIT_MS = 15_000

async function loadedClerk() {
  // The provider's options, so the instance is the same whoever asks first.
  const clerk = getClerkInstance({
    publishableKey,
    tokenCache,
    __experimental_resourceCache: resourceCache,
  })
  const deadline = Date.now() + CLERK_WAIT_MS
  while (clerk.status === 'loading') {
    if (Date.now() > deadline) throw new Error('Clerk did not load')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return clerk
}

/** As `ClerkConvexAuth` asks for it; null only when Clerk knows nobody is in. */
async function convexToken(): Promise<string | null> {
  const clerk = await loadedClerk()
  const session = clerk.session
  if (!session) {
    // Offline, Clerk can be up without knowing the session: not a sign-out.
    if (clerk.status !== 'ready') throw new Error(`Clerk is ${clerk.status}`)
    return null
  }
  const aud = session.lastActiveToken?.jwt?.claims?.aud
  const token =
    aud === 'convex'
      ? await session.getToken()
      : await session.getToken({ template: 'convex' })
  if (!token) throw new Error('No Convex token')
  return token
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
