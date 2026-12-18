/**
 * Leaving, which is one more thing than ending the session.
 *
 * The retained Group (ADR-0015) is this phone's memory of where *this account*
 * was. The next person to sign in on the same phone must land in their own
 * landing Group, not on a slug the backend would refuse every query for, and
 * must not find this account's saved Loyalty cards offline — so
 * every way out of the app goes through here, rather than each one remembering
 * to forget.
 *
 * The phone's push registration is released too (APP-298), so this account's
 * notifications stop reaching a phone it has left. The release needs no
 * session (`notifications.releaseDevice`), so sign-out does not wait for it:
 * it is kept on the phone until the server confirms it, and
 * `PushReleaseRetry` sends it again on the next launch if it did not land.
 *
 * The Apple Watch this phone paired is told to forget its key and copies, and
 * its key ends with the session (`watch.forgetSession`, APP-658). A sign-out
 * that never reaches the server is caught by Clerk's session webhook.
 *
 * The AH login Naar AH keeps in the Keychain is forgotten (APP-1092), and the
 * iPhone widgets go back to "Open Gather" (APP-1256).
 *
 * Only one session ends (APP-824): Clerk's `signOut` without a `sessionId`
 * ends every session on the phone.
 */
import { useClerk } from '@clerk/expo'
import { useMutation } from 'convex/react'
import { useCallback } from 'react'

import { api } from '../convex/api'
import { clearLastKnown } from '../convex/lastKnown'
import { forgetAhPushes } from '../features/ah/ah-last-push'
import { clearAhSession } from '../features/ah/ah-session-store'
import { forgetHomeWidgets } from '../features/home-widgets/forget-home-widgets'
import { forgetOpenCard } from '../features/loyalty-cards/card/open-card-store'
import {
  confirmPushRelease,
  moveRegistrationToRelease,
} from '../features/notifications/push/push-device'
import { forgetWatchOnThisPhone } from '../features/watch/pairing/watch-pairing-provider'
import { forgetInvite } from '../group/inviteLink'
import { clearRetainedGroup } from '../group/retainedGroup'
import { forgetHeldNotes } from '../modules/notes/heldText'

/** What this phone keeps of the account, without ending any session: for a
 * session that has already ended by itself (APP-771). */
export function useForgetAccount(): () => void {
  const release = useMutation(api.notifications.releaseDevice)

  return useCallback(() => {
    clearRetainedGroup()
    // An invite link not yet used (APP-84).
    forgetInvite()
    forgetOpenCard()
    // The saved query copy and the confirmed-account marker (APP-143), before
    // the session ends, so a relaunch offline shows nothing of this account.
    clearLastKnown()
    // A note's unsaved text kept on this phone (APP-829).
    forgetHeldNotes()
    // The AH login for Naar AH (APP-1092): it is this account's alone.
    void clearAhSession()
    // And when it last put a list on Mijn lijst (APP-1185).
    forgetAhPushes()
    // The widgets' snapshot of this account's day (APP-1256).
    forgetHomeWidgets()
    // The watch wipes its key and copies; its key ends with the session.
    forgetWatchOnThisPhone()
    const registration = moveRegistrationToRelease()
    if (registration)
      release(registration)
        .then(() => confirmPushRelease(registration))
        .catch(() => {})
  }, [release])
}

/** Leaves the account and ends the named session, and no other. Callers check
 * first: Clerk ignores the id and ends the session left when there is one. */
export function useEndSession(): (sessionId: string) => void {
  const clerk = useClerk()
  const forgetAccount = useForgetAccount()
  const forgetWatchSession = useMutation(api.watch.forgetSession)

  return useCallback(
    (sessionId: string) => {
      // Sent before the session ends, which it needs; not waited for.
      forgetWatchSession({ sessionId }).catch(() => {})
      forgetAccount()
      // A failed request can leave Clerk between sessions, which the app shows
      // as loading for good. The person has left either way; a session that
      // became current meanwhile is not theirs to end.
      clerk
        .signOut({ sessionId })
        .catch(() => {
          if (clerk.session === undefined)
            return clerk.setActive({ session: null })
        })
        .catch(() => {})
    },
    [clerk, forgetAccount, forgetWatchSession],
  )
}

/** Leaves the account and ends the session that is current when it is called. */
export function useSignOut(): () => void {
  const clerk = useClerk()
  const endSession = useEndSession()
  const forgetAccount = useForgetAccount()

  return useCallback(() => {
    // Read live. With no session there is none to end, only the phone to clear.
    if (clerk.session) endSession(clerk.session.id)
    else forgetAccount()
  }, [clerk, endSession, forgetAccount])
}
