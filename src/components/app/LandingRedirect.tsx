import { useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { linkTo } from '../../lib/links'
import { heldInvite } from '../../lib/pendingInvite'
import { useCurrentGroup } from './useCurrentGroup'

/**
 * Sends the root of the app to the locally selected Group, if there is one.
 * Somebody who signed in from an invite link goes to the join form instead.
 */
export function LandingRedirect() {
  const navigate = useNavigate()
  const { current, groups } = useCurrentGroup()
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current || groups === undefined) return
    sent.current = true
    void navigate({ ...linkTo(current && !heldInvite() ? 'home' : 'groups'), replace: true })
  }, [current, groups, navigate])

  return (
    <p className="py-16 text-center text-sm text-[var(--muted)]">
      Taking you there…
    </p>
  )
}
