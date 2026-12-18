/**
 * Reads the invite code off a `/join` link as it arrives in the signed-in app.
 *
 * Above `GroupProvider`, because a Member of no Group never reaches the route
 * itself: the provider draws the no-Group forms in its place.
 */
import { useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect } from 'react'

import { appLinks } from '../lib/app-links'
import { holdInviteCode } from './inviteLink'

export function InviteLinkCapture() {
  const route = appLinks.routeFromPathname(
    usePathname(),
    useGlobalSearchParams(),
  )

  useEffect(() => {
    if (route?.startsWith('/join')) holdInviteCode(route.split('code=')[1] ?? '')
  }, [route])

  return null
}
