/**
 * Deleting the account, run from above the signed-in tree.
 *
 * Deletion is Convex first, Clerk second (ADR-0032), and the first step is
 * the one that takes the screen away: `accounts.deleteAccount` schedules the
 * purge, the purge empties `groups.myGroups`, and `GroupProvider` replaces the
 * whole tree — the delete screen with it — with the no-Group screen. Clerk's
 * `user.delete()` is still in flight at that moment. A refusal that lands
 * after it would be set on a screen that no longer exists, while the
 * household is already gone (#233).
 *
 * So the run lives here, in `(app)/_layout`, above `ConvexSessionGate` and
 * `GroupProvider`, and the delete screen only starts it and reads it. Once
 * the purge has started this provider stops drawing the signed-in tree at all
 * and draws `underway` instead: nothing below it is true any more, and
 * keeping it mounted would let `ensureUser` provision a fresh account into
 * the gap the purge leaves (`users.deletedAt` goes with the `users` row). From
 * then on the only ways out are Clerk agreeing, which signs out, or the
 * person signing out themselves.
 *
 * **A recent sign-in comes first (APP-1034).** Clerk deletes a login only
 * within ten minutes of the strongest sign-in factor, and a phone stays signed
 * in for weeks. Finding that out after the purge would strand the login, so
 * before anything is deleted, for either choice, the session is reloaded and
 * asked for a sign-in within five minutes, as on the web and in Arcade Club
 * (`@gather/core/account-deletion`). Clerk's own verify dialog is web-only, so
 * an older sign-in asks instead (`askToSignInAgain`): signing in again ends
 * this session for a fresh sign-in, Cancel stops. Both delete nothing. A check
 * that cannot be made, or finds another account, is refused with nothing
 * deleted. The check runs once more after the Apple sheet, which can outlast
 * the window.
 *
 * Before the purge, an account linked to Sign in with Apple has its Apple
 * grant revoked (`apple-revocation.ts`, APP-213): Clerk does not do it, and
 * the purge would leave nobody authenticated to ask. Backing out of the Apple
 * sheet cancels the deletion with nothing deleted.
 *
 * Clerk's `user.delete()` deletes whoever is signed in when it is sent, so the
 * user and session that confirmed are remembered by `start` and checked just
 * before it (APP-396). A sign-in to another account meanwhile strands the
 * login instead; it is never what gets deleted. The check runs before the
 * purge too, so a session that changed under the Apple sheet deletes nothing,
 * and around the Apple sheet, so it revokes nothing either (APP-745). After
 * the purge, signing out and saying so are for that session only: a next
 * person is left signed in and untold (APP-746). With nobody signed in, what
 * this phone kept still goes (APP-771, APP-797), even when Clerk holds a
 * second session it has not activated (APP-873): only the phone is cleared
 * then, and no session is ended. For Gather's data only, the person is then
 * told their data is gone (APP-955): the confirmed session may still be in
 * the client and come back as a fresh, empty account.
 *
 * The stranded state is held in memory, so it lasts while the app is open and
 * signed in. Quitting the app, or Clerk ending the session, loses it.
 *
 * **Two choices (APP-397).** Gather shares its Clerk login with the other
 * AppElent apps, so `start` takes what to delete. `gatherData` runs the same
 * purge with `keepLogin` and nothing else: no Apple revocation and no
 * `user.delete()`, because the login (and its Apple grant) is the other apps'
 * too, and no `deleteSelfEnabled`, because nothing asks Clerk to delete
 * anything. It then signs out of this phone and says so
 * (`onGatherDataDeleted`). Signing in again starts a fresh, empty account.
 * `wholeAccount` is the run above.
 */
import { useClerk, useUser } from '@clerk/expo'
import {
  accountDeletion,
  RECENT_SIGN_IN,
} from '@gather/core/account-deletion'
import { useAction, useMutation } from 'convex/react'
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { useEndSession, useForgetAccount } from '../../../auth/useSignOut'
import { api } from '../../../convex/api'
import { revokeAppleSignIn } from './apple-revocation'

/** What the person chose to delete. */
export type DeleteChoice = 'gatherData' | 'wholeAccount'

/**
 * Where a deletion is.
 *
 * - **idle** — nothing has been asked for, the Apple sheet was dismissed, or
 *   the person was asked to sign in again.
 * - **confirmingSignIn** — checking for a recent sign-in;
 *   nothing is deleted yet.
 * - **revokingApple** — revoking the Sign in with Apple grant; nothing is
 *   deleted yet.
 * - **purging** — waiting for `accounts.deleteAccount`.
 * - **refused** — the sign-in check or the purge refused. Nothing has been deleted, and the delete
 *   screen is still there to say so.
 * - **deletingLogin** — the purge is scheduled; waiting for Clerk.
 * - **stranded** — Clerk refused after the purge, or the session changed: the
 *   data is going and the login is not.
 * - **signingOut** — Gather's data only: the purge is scheduled and the login
 *   stays; signing out of this phone.
 */
export type AccountDeleteState =
  | { step: 'idle' }
  | { step: 'confirmingSignIn'; choice: DeleteChoice }
  | { step: 'revokingApple' }
  | { step: 'purging'; choice: DeleteChoice }
  | { step: 'refused'; choice: DeleteChoice; cause: unknown }
  | { step: 'deletingLogin' }
  | { step: 'stranded' }
  | { step: 'signingOut' }

/** Whether the purge has started, after which the signed-in tree is gone. */
export function purgeStarted(state: AccountDeleteState): boolean {
  return (
    state.step === 'deletingLogin' ||
    state.step === 'stranded' ||
    state.step === 'signingOut'
  )
}

export interface AccountDeleteValue {
  state: AccountDeleteState
  /** Delete Gather's data, or the whole account. Does nothing while a
   * deletion is already running, or for the whole account unless Clerk
   * allows self-deletion. */
  start: (choice: DeleteChoice) => void
  /** Ask Clerk again after it refused. The purge is not repeated: it is
   * already running, and its `users` row may already be gone. */
  retryLogin: () => void
}

/** The sign-in check could not be made; nothing was deleted. */
export class SignInNotConfirmed extends Error {}
/** Another account or session is signed in than the one that confirmed. */
export class AccountChanged extends Error {}

/** The Clerk account and session the person confirmed the deletion in. */
type Confirmed = { userId: string; sessionId: string }

const AccountDeleteContext = createContext<AccountDeleteValue | null>(null)

export function useAccountDelete(): AccountDeleteValue {
  const value = use(AccountDeleteContext)
  if (!value) {
    throw new Error('useAccountDelete must be used within AccountDeleteProvider')
  }
  return value
}

/**
 * Whether this phone is waiting for `accounts.deleteAccount`. `false` outside
 * the provider. The session gate reads it so a `users.me` that turns `null`
 * under this phone's own deletion does not re-run `ensureUser` in the moment
 * before the provider draws `underway` (APP-949). Only `purging`: that is the
 * one step that can see it, and a refused deletion must not keep this phone
 * from noticing another phone's.
 */
export function useDeletionInProgress(): boolean {
  const value = use(AccountDeleteContext)
  return value?.state.step === 'purging'
}

export interface AccountDeleteProviderProps {
  children: ReactNode
  /** Drawn in place of `children` once the purge has started. */
  underway: (value: AccountDeleteValue) => ReactNode
  /** Says Gather's data is gone and the login still works elsewhere, once
   * this phone has signed out, or forgotten the account beside a session
   * Clerk has not activated (APP-955). Something that outlives this provider (an
   * alert), since signing out unmounts it. */
  onGatherDataDeleted: () => void
  /** The sign-in is too old to delete with: says so, and resolves `true` when
   * the person chose to sign in again, `false` for Cancel. */
  askToSignInAgain: () => Promise<boolean>
}

export function AccountDeleteProvider({
  children,
  underway,
  onGatherDataDeleted,
  askToSignInAgain,
}: AccountDeleteProviderProps) {
  const { user } = useUser()
  const clerk = useClerk()
  const deleteAccount = useMutation(api.accounts.deleteAccount)
  const revokeApple = useAction(api.accounts.revokeAppleSignIn)
  const endSession = useEndSession()
  const forgetAccount = useForgetAccount()
  const [state, setState] = useState<AccountDeleteState>({ step: 'idle' })
  // Refs as well as the state, so a second tap in the same frame cannot start
  // a second run, or a second Clerk call, before the first has rendered.
  const running = useRef(false)
  const askingClerk = useRef(false)
  const confirmed = useRef<Confirmed | null>(null)
  // The Apple sheet can stay up for as long as the person likes. If this
  // provider is gone by the time it closes (signed out, app torn down), the
  // person never saw the deletion through, so it does not go on to purge.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Reads Clerk live rather than from a render: the run outlives renders, and
  // even this provider, while the session can change under it.
  const sameAccount = useCallback(
    (account: Confirmed) =>
      clerk.user?.id === account.userId &&
      clerk.session?.id === account.sessionId,
    [clerk],
  )

  // No session is active. Only on Clerk's `null`: it is `undefined` while a
  // session is being switched to, which may already be writing what this
  // phone keeps. What the phone kept then is the confirmed account's, so it
  // goes, even with a second session in the client that Clerk has not
  // activated (APP-873).
  const nobodyActive = useCallback(() => clerk.session === null, [clerk])

  // Nobody is active and no other session is in the client, so the confirmed
  // one can be ended by its id: `signOut` ends the session left in the client
  // when the named one is gone. The confirmed one can still be listed there
  // after it has ended.
  const nobodySignedIn = useCallback(
    (account: Confirmed) =>
      nobodyActive() &&
      clerk.client.signedInSessions.every(
        (session) => session.id === account.sessionId,
      ),
    [clerk, nobodyActive],
  )

  // Whether the confirmed session signed in recently enough for Clerk to
  // delete its login. The sign-in age is only as fresh as the last reload, and
  // the account is checked around it: the session can change meanwhile.
  const hasRecentSignIn = useCallback(
    async (account: Confirmed) => {
      if (!sameAccount(account)) throw new AccountChanged()
      try {
        await clerk.session?.reload()
      } catch (cause) {
        throw new SignInNotConfirmed('The session could not be reloaded', {
          cause,
        })
      }
      if (!sameAccount(account)) throw new AccountChanged()
      return (
        clerk.session?.checkAuthorization({ reverification: RECENT_SIGN_IN }) ??
        false
      )
    },
    [clerk, sameAccount],
  )

  // Ends the run with no refusal to read: the person backed out, or someone
  // else is signed in by now and gets the app back.
  const standDown = useCallback(() => {
    running.current = false
    setState({ step: 'idle' })
  }, [])

  const deleteLogin = useCallback(async () => {
    if (askingClerk.current) return
    askingClerk.current = true
    setState({ step: 'deletingLogin' })
    const account = confirmed.current
    try {
      // No user here, or another one, would leave the purge running with
      // nobody told; it is the same outcome as a refusal, and says so.
      if (!clerk.user || !account || !sameAccount(account))
        throw new Error('The confirmed session is no longer signed in')
      await clerk.user.delete()
    } catch {
      setState({ step: 'stranded' })
      return
    } finally {
      askingClerk.current = false
    }
    // Deleting the login may already have ended its session, and what this
    // phone kept of it still has to go; only another session is left alone.
    if (sameAccount(account) || nobodySignedIn(account))
      return endSession(account.sessionId)
    // A second session Clerk has not activated: ending the confirmed one by id
    // could end that one, so only the phone is cleared (APP-873).
    if (nobodyActive()) forgetAccount()
    standDown()
  }, [
    clerk,
    sameAccount,
    nobodySignedIn,
    nobodyActive,
    endSession,
    forgetAccount,
    standDown,
  ])

  const start = useCallback(
    (choice: DeleteChoice) => {
      // A confirmation alert can outlive this provider; it then starts nothing.
      if (!user || !clerk.session || running.current || !mounted.current)
        return
      // Only the whole account asks Clerk to delete anything, so only it
      // needs Clerk's permission to.
      if (choice === 'wholeAccount' && accountDeletion(user) !== 'allowed')
        return
      running.current = true
      const account = { userId: user.id, sessionId: clerk.session.id }
      confirmed.current = account
      // Before anything is deleted: `true` to go on. Otherwise the run has
      // already stopped, with nothing deleted.
      const signInConfirmed = async () => {
        setState({ step: 'confirmingSignIn', choice })
        let recent: boolean
        try {
          recent = await hasRecentSignIn(account)
        } catch (cause) {
          if (!mounted.current) return false
          running.current = false
          setState({ step: 'refused', choice, cause })
          return false
        }
        if (!mounted.current) return false
        if (recent) return true
        // The run ends here, before the question: an alert that never shows
        // or never answers must not leave the delete buttons busy for good.
        standDown()
        const again = await askToSignInAgain().catch(() => false)
        // A fresh sign-in ends the confirmed session, and no other.
        if (again && mounted.current && sameAccount(account))
          endSession(account.sessionId)
        return false
      }
      void (async () => {
        if (!(await signInConfirmed())) return
        if (choice === 'wholeAccount') {
          setState({ step: 'revokingApple' })
          const apple = await revokeAppleSignIn(user, revokeApple, {
            expectedSubject: account.userId,
            stillConfirmed: () => mounted.current && sameAccount(account),
          })
          if (!mounted.current) return
          if (apple === 'cancelled') return standDown()
          // 'changed' is refused by the check before the purge, below.
          // As on the web: a grant already revoked is not restored when this
          // check then asks for a fresh sign-in, but purging with a sign-in
          // Clerk would refuse strands the login, which is worse.
          if (apple === 'continue' && !(await signInConfirmed())) return
        }
        setState({ step: 'purging', choice })
        try {
          if (!sameAccount(account))
            throw new Error('The confirmed session is no longer signed in')
          // Bound to the account the person confirmed: if the session changed
          // while the Apple sheet was up, Convex refuses and nothing is
          // deleted.
          await deleteAccount({
            expectedSubject: account.userId,
            ...(choice === 'gatherData' ? { keepLogin: true } : {}),
          })
        } catch (cause) {
          running.current = false
          setState({ step: 'refused', choice, cause })
          return
        }
        if (choice === 'wholeAccount') {
          await deleteLogin()
          return
        }
        if (!sameAccount(account)) {
          // Nobody signed in: this phone still forgets the account (APP-771),
          // also beside a session Clerk has not activated (APP-873).
          if (nobodyActive()) {
            forgetAccount()
            // Another session is listed, and the confirmed one may be too,
            // to come back as a fresh, empty account. Ending a session by id
            // could end the other one, so the person is told instead
            // (APP-955).
            if (!nobodySignedIn(account)) onGatherDataDeleted()
          }
          return standDown()
        }
        setState({ step: 'signingOut' })
        endSession(account.sessionId)
        onGatherDataDeleted()
      })()
    },
    [
      user,
      clerk,
      sameAccount,
      hasRecentSignIn,
      askToSignInAgain,
      nobodyActive,
      nobodySignedIn,
      deleteAccount,
      revokeApple,
      deleteLogin,
      endSession,
      forgetAccount,
      standDown,
      onGatherDataDeleted,
    ],
  )

  const retryLogin = useCallback(() => {
    if (state.step === 'stranded') void deleteLogin()
  }, [state.step, deleteLogin])

  const value = useMemo(
    () => ({ state, start, retryLogin }),
    [state, start, retryLogin],
  )

  return (
    <AccountDeleteContext value={value}>
      {purgeStarted(state) ? underway(value) : children}
    </AccountDeleteContext>
  )
}
