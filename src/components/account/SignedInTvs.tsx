import { tvDetail } from '@gather/core/signed-in-tvs'
import { useMutation, useQuery } from 'convex/react'
import { TvMinimal } from 'lucide-react'
import { api } from '../../../convex/_generated/api'
import { fmt, useI18n } from '../../lib/i18n'
import { useConfirmAction } from '../app/ConfirmAction'

/**
 * The Gather TVs signed in to this account (APP-1006,
 * `designs/tv/devices_final.md`), under "Signed-in devices" on the Account
 * page: the phone's TV card (`apps/mobile/src/features/account/tvs/`) in a
 * section, with its words and rules.
 *
 * Not rendered until the list answers, nor when there are no TVs. Signing a
 * TV out asks first and names it; the list is a Convex subscription, so the
 * row leaves by itself and the TV loses access at once.
 */
export function SignedInTvs() {
  const { messages, locale } = useI18n()
  const words = messages.settings.signedInTvs
  const tvs = useQuery(api.tvGrants.list, {})
  const revoke = useMutation(api.tvGrants.revoke)
  const { confirm, dialog } = useConfirmAction()

  if (!tvs || tvs.length === 0) return dialog
  const now = Date.now()

  return (
    <>
      <section aria-labelledby="signed-in-tvs-title" className="rm-panel p-4">
        <h2 id="signed-in-tvs-title" className="rm-label">
          {words.title}
        </h2>
        <p className="m-0 mb-3 text-sm text-[var(--muted)]">{words.description}</p>
        <ul className="m-0 list-none divide-y divide-[var(--hair)] rounded-[var(--radius-control)] border border-[var(--hair)] p-0">
          {tvs.map((tv) => {
            const name = tv.name || words.unnamed
            const title = fmt(words.revokeTitle, { tv: name })
            return (
              <li key={tv.grantId} className="flex min-h-12 items-center gap-3 px-3 py-2">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--surface-2)]"
                >
                  <TvMinimal size={18} strokeWidth={1.8} />
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-sm font-semibold">{name}</span>
                  <span className="text-xs text-[var(--muted)]">
                    {tvDetail(tv, { now, locale, words })}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid={`account-revoke-tv-${tv.grantId}`}
                  aria-label={title.replace(/\?$/, '')}
                  onClick={() =>
                    confirm({
                      title,
                      body: words.revokeBody,
                      confirmLabel: words.signOut,
                      errorFallback: words.failed,
                      run: () => revoke({ grantId: tv.grantId }),
                    })
                  }
                  className="inline-flex min-h-9 shrink-0 items-center rounded-[var(--radius-control)] border border-[color-mix(in_oklch,var(--danger)_45%,var(--hair))] px-3 text-sm font-semibold text-[var(--danger)]"
                >
                  {words.signOut}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      {/* Outside the panel: its backdrop-filter would make it the containing
          block of the dialog's fixed overlay, trapping it inside the card. */}
      {dialog}
    </>
  )
}
