/**
 * Holds the signed-in tree until Convex has authenticated *this* Clerk session.
 *
 * `(app)/_layout` guards navigation on Clerk's `isSignedIn` — guarding the
 * redirect on Convex bounces forever between `(app)` and `(auth)` — and this
 * gate is the other half of that split: navigation follows Clerk, data follows
 * Convex. It sits below the redirect so the two never fight. What "Convex has
 * authenticated this session" means, and why the backend has to be asked, is
 * `sessionGate.ts`.
 *
 * It is also the prerequisite the Convex query caching standard sets before
 * any subscription retention may be added: a cache below this gate cannot show
 * one account's results to another.
 *
 * While closed it draws a bare surface, and only after `PENDING_REVEAL_MS` the
 * `pending` screen. On a cold start the handshake has usually finished behind
 * the held splash (which the bare surface does not hide), and straight after
 * signing in it takes a round trip; a loading screen that flashes for a frame
 * in either case reads as a glitch. The delay is the escape hatch for when it
 * does not: `pending` hides the splash and says something is happening.
 *
 * The children are keyed by the account, so nothing a previous account's
 * screens held in state can survive into the next one's — and they sit inside
 * the query module's `QueryCacheProvider`, keyed the same way, so neither can
 * a subscription it retained (`convex/QueryCacheProvider.tsx`).
 *
 * ## Losing Convex auth without changing account
 *
 * The gate also closes, and the tree unmounts, when Convex loses the session
 * of the account still signed in to Clerk — a token refresh that failed
 * offline. The caching standard would allow keeping that tree: its gate exists
 * so no account sees another's data or sees data before authenticating, and
 * neither is at stake here. The Convex client is what rules it out. Losing auth
 * sends `Authenticate` with no token, and the server then re-runs every mounted
 * subscription anonymously: some throw `Unauthenticated` out of render, others
 * answer as if for nobody (`groups.myGroups` is `[]`, so `GroupProvider` would
 * announce that the Member has no Group). Staying mounted would not keep what
 * was on screen; it would swap it for those answers. So the tree goes, and
 * `ConvexAuthRecovery` brings the session back without anybody tapping
 * anything once the connection returns. A plain socket disconnect is not this
 * case: it leaves `isAuthenticated` true, and the tree stays.
 *
 * The query module (`convex/queries.ts`) is the one place that could hold
 * same-account results through an auth loss, because it sits in front of every
 * subscription. It does not: its provider is mounted inside the open gate, so
 * it goes with the tree, and its last-known copy is read only while Convex is
 * authenticated and connected. The one thing drawn without Convex, the saved
 * Loyalty cards, is the root gate's offline fallback (`app/_layout.tsx`), not
 * anything below this gate.
 *
 * If `users.me` itself fails, `SessionIdentityBoundary` catches it and draws
 * `SessionError` — try again or sign out — rather than letting the throw reach
 * Expo Router's root error screen.
 *
 * And whatever keeps it closed — a token Convex rejects, provisioning that
 * never lands, anything else — it never holds anybody for longer than
 * `GATE_STUCK_MS`: after that the same `SessionError` offers Try again (ask
 * Convex to authenticate afresh and re-run `ensureUser`) or Sign out
 * (`closedGateView`). One cause it can name early: `ensureUser` refusing an
 * account that is being deleted (usually from another phone), which draws
 * `AccountBeingDeleted` with Sign out alone (APP-939). A phone that was
 * already open when the deletion started learns it the same way: when
 * `users.me` turns `null` for the account the gate had confirmed, the gate
 * re-runs `ensureUser` once rather than waiting out the clock (APP-949). The
 * gate owns provisioning for that reason: a signed-in account with no `users`
 * row is held here until it has one.
 */
import { useAuth } from '@clerk/expo'
import { useConvexAuth } from 'convex/react'
import { type ReactNode, useEffect, useState } from 'react'
import { View } from 'react-native'

import {
  AccountBeingDeleted,
  SessionError,
} from '../components/SessionError'
import { useReauthenticate } from '../convex/ClerkConvexAuth'
import { QueryCacheProvider } from '../convex/QueryCacheProvider'
import { type Provisioning, useEnsureUser } from '../convex/useEnsureUser'
import { useDeletionInProgress } from '../features/account/delete/account-delete-provider'
import { useTokens } from '../theme/tokens'
import { SessionIdentityBoundary } from './SessionIdentityBoundary'
import {
  closedGateView,
  confirmSession,
  isSessionOpen,
  UNCONFIRMED,
} from './sessionGate'
import { useViewer } from './useViewer'

/** How long the gate stays a bare surface before admitting it is waiting. */
export const PENDING_REVEAL_MS = 600

/** How long the gate may stay closed, for any reason, before it offers a way
 * out. A healthy cold start or sign-in opens it in well under a second. */
export const GATE_STUCK_MS = 10_000

export interface ConvexSessionGateProps {
  children: ReactNode
  /** Drawn once the wait has outlasted `PENDING_REVEAL_MS`. */
  pending: ReactNode
  /** The way out offered when the identity query fails. */
  onSignOut: () => void
  /**
   * Shown instead of the wait while the gate is closed, when given: the
   * grocery lists kept on the phone, once the connection took the session
   * with it mid-trip (APP-1255). Never in place of an account being deleted.
   */
  offline?: ReactNode
}

export function ConvexSessionGate({
  onSignOut,
  ...props
}: ConvexSessionGateProps) {
  const reauthenticate = useReauthenticate()
  // Outside the boundary, so a retry there does not restart provisioning.
  const provisioning = useEnsureUser()
  return (
    <SessionIdentityBoundary
      onRetry={reauthenticate}
      fallback={(retry) => (
        <SessionError onRetry={retry} onSignOut={onSignOut} />
      )}
    >
      <Gate
        {...props}
        provisioning={provisioning}
        reauthenticate={reauthenticate}
        onSignOut={onSignOut}
      />
    </SessionIdentityBoundary>
  )
}

function Gate({
  children,
  pending,
  offline,
  provisioning,
  reauthenticate,
  onSignOut,
}: ConvexSessionGateProps & {
  provisioning: Provisioning
  reauthenticate: () => void
}) {
  const { userId } = useAuth()
  const { isAuthenticated } = useConvexAuth()
  const tokens = useTokens()
  const viewer = useViewer(isAuthenticated)

  const input = { account: userId, isAuthenticated, viewer }
  const [confirmation, setConfirmation] = useState(UNCONFIRMED)
  // Adjusted during render, React's pattern for state derived from a changing
  // input; `confirmSession` returns the same object once it has converged.
  const next = confirmSession(confirmation, input)
  // A confirmed account whose `users` row stops answering — `users.me` turns
  // `null` while the gate is up — has most likely started being deleted from
  // another phone. Nothing else would re-run `ensureUser` here, so this phone
  // would wait out `GATE_STUCK_MS` before it could say so (APP-949). Asking
  // once lets the refusal name the cause straight away. Deleting Gather's data
  // only releases the login at once, so there the same call provisions a fresh
  // account, as it would on any sign-in. Detected against the confirmation
  // before this render folds the `null` in, because afterwards nothing says
  // the row was ever there. Not while this phone runs the deletion itself:
  // its provider is about to take the tree away (`AccountDeleteProvider`).
  const deleting = useDeletionInProgress()
  const [rowLost, setRowLost] = useState(false)
  const lostNow =
    !deleting &&
    typeof userId === 'string' &&
    isAuthenticated &&
    viewer === null &&
    confirmation.account === userId &&
    confirmation.confirmed === userId
  if (lostNow && !rowLost) setRowLost(true)
  if (viewer && rowLost) setRowLost(false)
  if (next !== confirmation) setConfirmation(next)
  const { retry: reprovision } = provisioning
  useEffect(() => {
    if (rowLost) reprovision()
  }, [rowLost, reprovision])

  const open = isSessionOpen(input, next)
  const quiet = <View style={{ flex: 1, backgroundColor: tokens.ground }} />

  // Re-armed every time the gate closes, so a later wait starts quiet again.
  const [revealed, setRevealed] = useState(false)
  if (open && revealed) setRevealed(false)
  useEffect(() => {
    if (open) return
    const timeout = setTimeout(() => setRevealed(true), PENDING_REVEAL_MS)
    return () => clearTimeout(timeout)
  }, [open])

  // The escape hatch's clock: restarted whenever the gate closes again and by
  // every Try again, cleared while open.
  const [retries, setRetries] = useState(0)
  const [stuckAt, setStuckAt] = useState<number | null>(null)
  if (open && stuckAt !== null) setStuckAt(null)
  useEffect(() => {
    if (open) return
    const timeout = setTimeout(() => setStuckAt(retries), GATE_STUCK_MS)
    return () => clearTimeout(timeout)
  }, [open, retries])

  if (!open) {
    const noRow = isAuthenticated && viewer === null
    const view = closedGateView({
      revealed,
      stuck: stuckAt === retries,
      provisioningRefused: noRow && provisioning.failed,
      accountDeleted: noRow && provisioning.deleted,
    })
    if (view === 'deleted') return <AccountBeingDeleted onSignOut={onSignOut} />
    if (offline) return offline
    if (view === 'recover') {
      const retry = () => {
        reauthenticate()
        provisioning.retry()
        setRetries((count) => count + 1)
      }
      return <SessionError onRetry={retry} onSignOut={onSignOut} />
    }
    return view === 'pending' ? pending : quiet
  }

  // `open` already means the backend vouched for `userId`; the provider checks
  // the same match again because it is the standard's guard, not the gate's.
  // `next.confirmed` rather than `viewer`: it is the backend's answer, held
  // across the moments `users.me` goes briefly `undefined` while a socket
  // recovers, which must not tear the tree down.
  return (
    <QueryCacheProvider
      key={userId}
      account={userId as string}
      confirmedAccount={next.confirmed}
      fallback={quiet}
    >
      {children}
    </QueryCacheProvider>
  )
}
