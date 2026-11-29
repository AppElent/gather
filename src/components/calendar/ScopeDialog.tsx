import { CALENDAR_VALIDATION_KEYS } from '@gather/core/calendar'
import { useRef, useState } from 'react'
import { useErrorMessage } from '../../lib/errorMessage'
import { useMessages } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'

/** Which occurrences of a series a change is for (APP-330). */
export type EventScope = 'this' | 'following' | 'series'

/** Whether an event is one occurrence of a series, so a change asks. */
export const isOccurrence = (event: {
  repeat?: unknown
  occurrenceDate?: string
}) => Boolean(event.repeat && event.occurrenceDate)

/**
 * The readable half of a calendar write's refusal: a field the server
 * refused, or an occurrence that is no longer in its series.
 */
export function useCalendarErrorText() {
  const errorText = useErrorMessage()
  const words = useMessages().calendar
  const refusals: Record<string, string> = {
    'calendar:not-an-occurrence': words.errors.notAnOccurrence,
    'calendar:scope-not-allowed': words.errors.scopeNotAllowed,
    'calendar:read-only': words.errors.readOnly,
    'calendar:feed-invalid-url': words.errors.feedInvalidUrl,
    'calendar:feed-unreachable': words.errors.feedUnreachable,
    'calendar:feed-not-calendar': words.errors.feedNotCalendar,
    'calendar:feed-too-large': words.errors.feedTooLarge,
    'calendar:too-many-subscriptions': words.errors.tooManySubscriptions,
  }
  for (const key of CALENDAR_VALIDATION_KEYS)
    refusals[`calendar:${key}`] = words.validation[key]
  return (caught: unknown, fallback: string) =>
    errorText(caught, fallback, refusals)
}

/**
 * Saving or deleting one occurrence of a repeating event asks what for: this
 * event only, this and the following ones, or the whole series. "This event
 * only" is left out where the change is one only a series can have (another
 * calendar, another repeat). A refusal keeps the question open with the
 * reason on it, as `ConfirmAction` does.
 */
export function ScopeDialog({
  kind,
  allowThis = true,
  onChoose,
  onClose,
}: {
  kind: 'edit' | 'delete'
  allowThis?: boolean
  /** Awaited; a rejection stays in the dialog. */
  onChoose: (scope: EventScope) => Promise<unknown> | unknown
  onClose: () => void
}) {
  const messages = useMessages()
  const words = messages.calendar.scope
  const errorText = useCalendarErrorText()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const choices: { scope: EventScope; label: string }[] = [
    ...(allowThis
      ? [
          {
            scope: 'this' as const,
            label: kind === 'edit' ? words.this : words.deleteThis,
          },
        ]
      : []),
    {
      scope: 'following',
      label: kind === 'edit' ? words.following : words.deleteFollowing,
    },
    {
      scope: 'series',
      label: kind === 'edit' ? words.series : words.deleteSeries,
    },
  ]
  const choose = async (scope: EventScope) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onChoose(scope)
    } catch (caught) {
      setBusy(false)
      setError(errorText(caught, messages.common.errors.didNotWork))
    }
  }
  return (
    <Dialog
      title={kind === 'edit' ? words.editTitle : words.deleteTitle}
      role="alertdialog"
      onClose={() => (busy ? undefined : onClose())}
      initialFocus={cancelRef}
      closeButton={false}
      actions={
        <button
          ref={cancelRef}
          type="button"
          onClick={onClose}
          disabled={busy}
          className={buttonClass.secondary}
        >
          {words.cancel}
        </button>
      }
    >
      <div className="grid gap-2" data-scope-choices={kind}>
        <p className="m-0 text-subhead text-[var(--muted)]">
          {kind === 'edit' ? words.editMessage : words.deleteMessage}
        </p>
        {choices.map(({ scope, label }) => (
          <button
            key={scope}
            type="button"
            disabled={busy}
            onClick={() => void choose(scope)}
            className={`${kind === 'delete' ? buttonClass.secondaryDanger : buttonClass.secondary} w-full`}
          >
            {label}
          </button>
        ))}
        {error ? (
          <p role="alert" className="m-0 text-subhead text-[var(--danger)]">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  )
}
