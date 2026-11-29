import { useUser } from '@clerk/react'
import {
  NAME_ASKED_KEY,
  namePromptUpdate,
  shouldAskForName,
} from '@gather/core/member-names'
import { type FormEvent, useId, useRef, useState } from 'react'
import { useMessages } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'
import { inputClass } from '../recipes/fields'

/**
 * Asks an account with no name for one, once (APP-665).
 *
 * Without a name the household sees "Member". The answer is written to Clerk,
 * where the Account page's Profile fields edit it later; `_app.tsx` then sends
 * it on to the `users` row. Save and Later both mark the account as asked in
 * Clerk's `unsafeMetadata`, so neither app asks again; Escape and the scrim
 * mean Later.
 */
export function NamePrompt() {
  const { user } = useUser()
  const [answered, setAnswered] = useState(false)
  if (answered || !shouldAskForName(user)) return null
  return <NamePromptDialog onAnswered={() => setAnswered(true)} />
}

function NamePromptDialog({ onAnswered }: { onAnswered: () => void }) {
  const { user } = useUser()
  const words = useMessages().settings.namePrompt
  const working = useMessages().common.actions.working
  const formId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const markAsked = () =>
    user
      ?.updateMetadata({ unsafeMetadata: { [NAME_ASKED_KEY]: true } })
      .catch(() => {
        // Best effort: at worst the next open asks once more.
      })

  const later = () => {
    if (busy) return
    void markAsked()
    onAnswered()
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !user) return
    const update = namePromptUpdate(name)
    if (!update) {
      setError(words.required)
      nameRef.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await user.update(update)
    } catch {
      setError(words.failed)
      setBusy(false)
      return
    }
    void markAsked()
    onAnswered()
  }

  return (
    <Dialog
      title={words.title}
      onClose={later}
      initialFocus={nameRef}
      closeButton={false}
      actions={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={later}
            className={buttonClass.secondary}
          >
            {words.later}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className={buttonClass.primary}
          >
            {busy ? working : words.save}
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={save} className="grid gap-3.5">
        <p className="m-0 text-subhead text-[var(--muted)]">
          {words.description}
        </p>
        <label className="grid gap-1 text-footnote text-[var(--muted)]">
          {words.label}
          <input
            ref={nameRef}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError(null)
            }}
            autoComplete="name"
            maxLength={80}
            aria-invalid={error !== null}
            aria-describedby={error ? `${formId}-error` : undefined}
            className={`${inputClass} min-h-11 text-[var(--ink)]`}
          />
        </label>
        {error ? (
          <p
            id={`${formId}-error`}
            role="alert"
            className="m-0 text-footnote font-semibold text-[var(--danger)]"
          >
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  )
}
