import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useMessages } from '../lib/i18n'
import { linkTo } from '../lib/links'
import { holdInvite } from '../lib/pendingInvite'

/**
 * `/join?code=…`: a Group invite (APP-84). The phone app claims this address;
 * in a browser it opens the join form on `/groups` with the code filled in.
 *
 * Outside `_app`, so the code is held before the sign-in check can send a
 * newcomer away. `/` brings them back to the form after signing in or up.
 */
export const Route = createFileRoute('/join')({
  // A code of eight digits arrives as a number. Anything else a hand-made link
  // can carry is no code.
  validateSearch: ({ code }: Record<string, unknown>): { code?: string } =>
    typeof code === 'string' || typeof code === 'number'
      ? { code: String(code) }
      : {},
  component: JoinPage,
})

export function JoinPage() {
  const { code } = Route.useSearch()
  const navigate = useNavigate()
  const messages = useMessages()

  useEffect(() => {
    holdInvite(code ?? null)
    void navigate({ ...linkTo('groups'), replace: true })
  }, [code, navigate])

  return (
    <div className="app-shell grid min-h-svh place-items-center text-sm text-[var(--muted)]">
      {messages.common.errors.loading}
    </div>
  )
}
