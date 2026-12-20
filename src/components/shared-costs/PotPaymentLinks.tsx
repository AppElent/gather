import { paymentLinkOrNull, shortLink } from '@gather/core/finance'
import { useMutation } from 'convex/react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { inputClass } from '../recipes/fields'
import type { Pot } from './PotSettleDialog'

type Participant = Pot['participants'][number]

/**
 * "Payment links" in Settle up (APP-1828), as on the phone's Settle up
 * screen: each participant's link, and, in an open pot, a form for the ones
 * the reader may set. A Member sets only their own link; anyone may set a
 * guest's. Only your own link can also be your default for every pot of the
 * Group. The server holds the same rules (`pots.setPaymentLink`).
 */
export function PotPaymentLinks({
  pot,
  groupSlug,
}: {
  pot: Pot
  groupSlug: string
}) {
  const { messages } = useI18n()
  const words = messages.finances.pots
  const baseId = useId()
  const [editing, setEditing] = useState<string | null>(null)
  // The row whose form closed: focus goes back to its button.
  const returnTo = useRef<string | null>(null)
  const open = pot.status === 'open'
  const buttonId = (id: string) => `${baseId}-${id}`

  useEffect(() => {
    if (editing !== null || !returnTo.current) return
    document.getElementById(buttonId(returnTo.current))?.focus()
    returnTo.current = null
  })

  const close = (id: string) => {
    returnTo.current = id
    setEditing(null)
  }

  return (
    <section className="grid gap-2">
      <h3 className="m-0 text-footnote font-semibold text-[var(--muted)]">
        {words.paymentLinks}
      </h3>
      <ul className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-4 py-0">
        {pot.participants.map((participant) => {
          const mine = participant._id === pot.myParticipantId
          const editable = open && (participant.guest || mine)
          return (
            <li
              key={participant._id}
              className="py-2.5 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
            >
              {editing === participant._id ? (
                <LinkForm
                  participant={participant}
                  potName={pot.name}
                  mine={mine}
                  groupSlug={groupSlug}
                  onDone={() => close(participant._id)}
                />
              ) : (
                <div className="flex min-h-9 items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold">
                      {mine ? `${participant.name} (${words.you})` : participant.name}
                    </span>
                    <span className="block truncate text-footnote text-[var(--muted)]">
                      {participant.paymentLink
                        ? shortLink(participant.paymentLink)
                        : words.noLink}
                    </span>
                  </span>
                  {editable ? (
                    <button
                      type="button"
                      id={buttonId(participant._id)}
                      // aria-disabled, not disabled: a button that leaves the
                      // tab order would drop keyboard focus.
                      aria-disabled={editing !== null || undefined}
                      onClick={() => {
                        if (editing === null) setEditing(participant._id)
                      }}
                      className={`${buttonClass.onWash} min-h-9 shrink-0 px-4 text-subhead`}
                    >
                      {participant.paymentLink
                        ? messages.common.actions.edit
                        : words.addLink}
                      <span className="sr-only">
                        {`: ${fmt(words.linkFor, { name: participant.name })}`}
                      </span>
                    </button>
                  ) : null}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function LinkForm({
  participant,
  potName,
  mine,
  groupSlug,
  onDone,
}: {
  participant: Participant
  potName: string
  mine: boolean
  groupSlug: string
  onDone: () => void
}) {
  const { messages } = useI18n()
  const words = messages.finances.pots
  const actions = messages.common.actions
  const errorText = useErrorMessage()
  const setPaymentLink = useMutation(api.pots.setPaymentLink)
  const formId = useId()
  const [link, setLink] = useState(participant.paymentLink ?? '')
  const [everywhere, setEverywhere] = useState(participant.linkEverywhere)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const typed = link.trim()
  const valid = typed === '' || paymentLinkOrNull(typed) !== null

  async function save(next: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await setPaymentLink({
        groupSlug,
        participantId: participant._id,
        link: next,
        everywhere: mine && everywhere,
      })
      onDone()
    } catch (caught) {
      setError(errorText(caught, words.web.saveError))
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (valid) void save(typed)
  }

  const noteId = `${formId}-note`
  const invalidId = `${formId}-invalid`

  return (
    <form
      onSubmit={submit}
      aria-label={fmt(words.linkFor, { name: participant.name })}
      className="grid gap-3 py-1"
    >
      <div className="grid gap-1">
        <span className="text-body font-semibold">
          {fmt(words.linkFor, { name: participant.name })}
        </span>
        <span className="text-footnote text-[var(--muted)]">
          {fmt(words.linkSub, { name: participant.name })}
        </span>
      </div>
      <label className="grid gap-1 text-footnote font-semibold text-[var(--muted)]">
        {words.link}
        <input
          type="url"
          inputMode="url"
          value={link}
          onChange={(event) => setLink(event.target.value)}
          placeholder={words.linkPlaceholder}
          autoComplete="off"
          // biome-ignore lint/a11y/noAutofocus: the form opens on a click that asked for it
          autoFocus
          aria-invalid={!valid}
          aria-describedby={valid ? noteId : `${invalidId} ${noteId}`}
          className={`${inputClass} min-h-11 text-body font-normal text-[var(--ink)]`}
        />
      </label>
      {valid ? null : (
        <p
          id={invalidId}
          className="m-0 text-footnote font-semibold text-[var(--danger)]"
        >
          {words.linkInvalid}
        </p>
      )}
      {mine ? (
        <label className="flex min-h-11 items-center gap-3 text-body">
          <input
            type="checkbox"
            checked={everywhere}
            onChange={(event) => setEverywhere(event.target.checked)}
            className="size-5 accent-[var(--accent-text)]"
          />
          {words.linkEverywhere}
        </label>
      ) : null}
      <p id={noteId} className="m-0 text-footnote text-[var(--muted)]">
        {fmt(mine ? words.linkNote : words.linkNoteOther, { pot: potName })}
      </p>
      {error ? (
        <p
          role="alert"
          className="m-0 text-footnote font-semibold text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          // aria-disabled keeps keyboard focus on the button while it saves.
          aria-disabled={busy || !valid || undefined}
          className={`${buttonClass.primary} min-h-9 px-4 text-subhead`}
        >
          {busy ? actions.saving : actions.save}
        </button>
        <button
          type="button"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onDone()
          }}
          className={`${buttonClass.onWash} min-h-9 px-4 text-subhead`}
        >
          {actions.cancel}
        </button>
        {participant.paymentLink ? (
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={() => void save('')}
            className={`${buttonClass.onWash} min-h-9 px-4 text-subhead text-[var(--danger)]`}
          >
            {words.removeLink}
          </button>
        ) : null}
      </div>
    </form>
  )
}
