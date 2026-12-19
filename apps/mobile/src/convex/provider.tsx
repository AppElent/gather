/**
 * The phone as a second client of the same Gather service.
 *
 * There is no mobile backend and no mobile schema: this is the deployment the
 * web app talks to, reached with the same Clerk identity through the same JWT
 * template (`applicationID: 'convex'` in `convex/auth.config.ts`). Everything
 * the phone reads therefore arrives through the queries the web already proves,
 * and every access rule is enforced where it always was.
 *
 * **Static dot access on `process.env` is load-bearing** for the same reason it
 * is in `auth/config.ts`: Metro substitutes `EXPO_PUBLIC_*` textually at build
 * time, so a computed read yields `undefined` in a release build while appearing
 * to work in dev.
 *
 * The URL is required rather than optional. A missing one is a misconfigured
 * checkout, and failing at import is louder — and far easier to act on — than a
 * websocket that quietly never connects.
 */
import { reportConvexCallFailures } from '@gather/core/convex-failures'
import { ConvexReactClient } from 'convex/react'
import { getFunctionName } from 'convex/server'
import type { ReactNode } from 'react'

import { reportConvexCallFailure } from '../observability/report'

import { ClerkConvexAuth } from './ClerkConvexAuth'
import { debugWebSocketConstructor } from './debugQueries'

const CONVEX_URL_SET = process.env.EXPO_PUBLIC_CONVEX_URL

if (!CONVEX_URL_SET) {
  throw new Error(
    'EXPO_PUBLIC_CONVEX_URL is not set. Add it to apps/mobile/.env.local (see .env.example).',
  )
}

/** The deployment, also for one-off calls outside React (APP-1839). */
export const CONVEX_URL: string = CONVEX_URL_SET

// `unsavedChangesWarning` is a `beforeunload` handler, and it is opt-*out*: left
// unset, the client reaches for `window.addEventListener` on a runtime that may
// not have one. There is no page to leave on a phone, so it is switched off
// explicitly rather than left to the environment sniff.
const convex = new ConvexReactClient(CONVEX_URL, {
  unsavedChangesWarning: false,
  // `[convex-query] +/- name` per subscription; see `debugQueries.ts`.
  webSocketConstructor: debugWebSocketConstructor(
    __DEV__ && process.env.EXPO_PUBLIC_DEBUG_QUERIES === '1',
  ),
})
// A failed call the UI catches and only shows still reaches Sentry (APP-1044).
reportConvexCallFailures(convex, {
  functionName: getFunctionName,
  report: reportConvexCallFailure,
})

export function AppConvexProvider({ children }: { children: ReactNode }) {
  // `useAuth` comes from `@clerk/expo`, the web's from `@clerk/react`; both are
  // Clerk Core 3 (ADR-0038), and Convex only calls the hook for a token. The
  // adapter is ours rather than `ConvexProviderWithClerk` so a failed token
  // refresh can be retried (`ClerkConvexAuth.tsx`).
  return <ClerkConvexAuth client={convex}>{children}</ClerkConvexAuth>
}
