/**
 * `https://gather.appelent.nl/join?code=…`: a Group invite (APP-84).
 *
 * No screen of its own: the join form is on Groups, and `InviteLinkCapture`
 * has already held the code for it. Signed out, `(app)` remembers the link and
 * sign-in comes back here.
 *
 * Without a Group the form was on the no-Group screen, and this mounts only
 * once there is one: the invite is done with, so it opens Home.
 */
import { router } from 'expo-router'
import { useEffect } from 'react'

import { takeInviteWithoutGroup } from '../../src/group/inviteLink'

export default function JoinLink() {
  useEffect(() => {
    if (takeInviteWithoutGroup()) {
      router.dismissTo('/home')
      return
    }
    // Back to the tabs already under this route, with Settings beneath Groups.
    router.dismissTo('/settings/groups', { withAnchor: true })
  }, [])

  return null
}
