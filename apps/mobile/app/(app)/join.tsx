/**
 * `https://gather.appelent.nl/join?code=…`: a Group invite (APP-84).
 *
 * No screen of its own: the join form is on Groups, and `InviteLinkCapture`
 * has already held the code for it. Signed out, `(app)` remembers the link and
 * sign-in comes back here.
 */
import { router } from 'expo-router'
import { useEffect } from 'react'

export default function JoinLink() {
  useEffect(() => {
    // Back to the tabs already under this route, with Settings beneath Groups.
    router.dismissTo('/settings/groups', { withAnchor: true })
  }, [])

  return null
}
