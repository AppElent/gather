import { useAuth, useUser } from '@clerk/react'
import { clerkUserName } from '@gather/core/member-names'
import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router'
import { useConvexAuth, useMutation } from 'convex/react'
import { useEffect } from 'react'
import { api } from '../../convex/_generated/api'
import { AccountDeleteProvider } from '../components/account/AccountDeleteProvider'
import { AccountDeleteUnderway } from '../components/account/AccountDeleteUnderway'
import { NamePrompt } from '../components/account/NamePrompt'
import { AppShell } from '../components/app/AppShell'
import { WhatsNewNotice } from '../components/whats-new/WhatsNewNotice'
import { useConvexAuthStalled } from '../integrations/convex/useConvexAuthStalled'
import { useMessages } from '../lib/i18n'

export const Route = createFileRoute('/_app')({
  component: AppLayout,
})

/**
 * Account deletion runs above the gate: once its purge has started, the gate
 * (and its `ensureUser`) is replaced by the deletion, so nothing re-provisions
 * the account mid-purge (`AccountDeleteProvider`).
 */
export function AppLayout() {
  return (
    <AccountDeleteProvider
      underway={({ state, retryLogin, signOut }) => (
        <AccountDeleteUnderway
          state={state}
          retryLogin={retryLogin}
          signOut={signOut}
        />
      )}
    >
      <SignedInGate />
    </AccountDeleteProvider>
  )
}

function SignedInGate() {
  // Clerk is the source of truth for "should we be on this route at all" -
  // sign-in.tsx navigates here on the same signal, so the two routes never
  // disagree. Convex's own isAuthenticated can lag behind (or, rarely, hang)
  // right after a fresh sign-in; treat that as still-loading rather than
  // bouncing back to /sign-in, which would loop between the two routes.
  const { isLoaded: isClerkLoaded, isSignedIn } = useAuth()
  const { isAuthenticated } = useConvexAuth()
  // ...but only up to a point: Convex never retries a handshake it has given up
  // on, so waiting on isAuthenticated alone would leave the whole app on
  // "Loading..." until the user reloaded by hand. Offer that reload instead.
  const authStalled = useConvexAuthStalled()
  const messages = useMessages()
  const { session } = messages.shell
  const ensureUser = useMutation(api.users.ensureUser)
  // The Convex token carries no name claims, so the name comes from Clerk
  // here (APP-676); without it every Member was saved as "Member".
  const { user } = useUser()
  const name = clerkUserName(user)
  const navigate = useNavigate()

  useEffect(() => {
    if (isClerkLoaded && !isSignedIn) {
      void navigate({ to: '/sign-in' })
    }
  }, [isClerkLoaded, isSignedIn, navigate])

  useEffect(() => {
    if (isAuthenticated) void ensureUser({ name })
  }, [isAuthenticated, ensureUser, name])

  if (isClerkLoaded && !isSignedIn) return null

  if (!isClerkLoaded || !isAuthenticated) {
    if (!authStalled) {
      return (
        <div className="app-shell grid min-h-svh place-items-center text-sm text-[var(--muted)]">
          {messages.common.errors.loading}
        </div>
      )
    }

    return (
      <div className="app-shell grid min-h-svh place-items-center px-6 text-sm text-[var(--muted)]">
        <div className="grid max-w-sm justify-items-center gap-3 text-center">
          <p className="m-0 text-base font-semibold text-[var(--ink)]">
            {session.stalledTitle}
          </p>
          <p className="m-0 leading-6">{session.stalledBody}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-10 items-center justify-center rounded-[var(--radius-control)] border border-[var(--accent)] bg-[var(--accent)] px-3 text-sm font-semibold text-[var(--on-accent)]"
          >
            {session.reload}
          </button>
        </div>
      </div>
    )
  }

  return (
    <AppShell>
      <Outlet />
      {/* Once per account with no name (APP-665). */}
      <NamePrompt />
      {/* Once per release the web runs (APP-1956). */}
      <WhatsNewNotice />
    </AppShell>
  )
}
