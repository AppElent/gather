import {
  CALENDAR_COLORS,
  type CalendarColor,
  type CalendarSubscriptionStatus,
} from '@gather/core/calendar'
import {
  previewLine,
  subscribeErrorText,
  subscriptionStatusLine,
} from '@gather/core/calendar-subscriptions'
import { readCalendarRefusal } from '@gather/core/refusals'
import { deviceTimeZone } from '@gather/core/time-zones'
import { useAction } from 'convex/react'
import { Check } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { fieldClass } from '../recipes/fields'
import { COLOR_BAR } from './colors'

/**
 * A subscribed calendar's status (APP-332): when it was last updated, or that
 * its latest refresh failed, with Retry. The link shows only as its end.
 */
export function SubscriptionStatus({
  calendarId,
  status,
}: {
  calendarId: Id<'calendars'>
  status: CalendarSubscriptionStatus
}) {
  const { slug: groupSlug, timeZone } = useRequiredCurrentGroup()
  const { locale, messages } = useI18n()
  const words = messages.calendar.subscriptions
  const refresh = useAction(api.calendarSubscriptions.refresh)
  const [retrying, setRetrying] = useState(false)
  const line = subscriptionStatusLine(words, status, {
    locale,
    timeZone: timeZone ?? deviceTimeZone(),
    now: Date.now(),
  })
  return (
    <span className="flex basis-full flex-wrap items-center gap-x-2 text-footnote">
      <span
        className={line.failed ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}
      >
        {line.text}
      </span>
      {status.feedHint ? (
        <span className="break-all text-[var(--muted)]">
          · {status.feedHint}
        </span>
      ) : null}
      {line.failed ? (
        <button
          type="button"
          disabled={retrying}
          onClick={() => {
            setRetrying(true)
            void refresh({ groupSlug, calendarId })
              .catch(() => undefined)
              .finally(() => setRetrying(false))
          }}
          className="bg-transparent p-0 font-semibold text-[var(--accent-text)]"
        >
          {retrying ? words.checking : words.retry}
        </button>
      ) : null}
    </span>
  )
}

/**
 * Subscribe to a link (APP-332): paste it, check what it holds, name it and
 * subscribe. The link goes to the server and never comes back.
 */
export function SubscribeForm() {
  const { slug: groupSlug } = useRequiredCurrentGroup()
  const { locale, messages } = useI18n()
  const words = messages.calendar.subscriptions
  const preview = useAction(api.calendarSubscriptions.preview)
  const subscribe = useAction(api.calendarSubscriptions.subscribe)
  const id = useId()
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [color, setColor] = useState<CalendarColor>('money')
  const [busy, setBusy] = useState<'check' | 'subscribe' | null>(null)
  const [found, setFound] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fail = (caught: unknown) =>
    setError(
      subscribeErrorText(
        messages.calendar.errors,
        readCalendarRefusal(caught),
        messages.common.errors.didNotWork,
      ),
    )
  const check = async () => {
    if (!url.trim() || busy) return
    setBusy('check')
    setError(null)
    try {
      setFound(previewLine(words, await preview({ groupSlug, url }), locale))
    } catch (caught) {
      fail(caught)
    }
    setBusy(null)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!url.trim() || !name.trim() || busy) return
    setBusy('subscribe')
    setError(null)
    try {
      await subscribe({ groupSlug, url, name: name.trim(), color })
      setUrl('')
      setName('')
      setFound(null)
    } catch (caught) {
      fail(caught)
    }
    setBusy(null)
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${id}-heading`}
      className="grid gap-2 border-t border-[var(--hair)] pt-4"
    >
      <h3 id={`${id}-heading`} className="m-0 text-body font-semibold">
        {words.heading}
      </h3>
      <label htmlFor={`${id}-url`} className="text-subhead">
        {words.url}
      </label>
      <input
        id={`${id}-url`}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        value={url}
        placeholder={words.urlPlaceholder}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          setUrl(event.target.value)
          setFound(null)
          setError(null)
        }}
        className={fieldClass}
      />
      <p id={`${id}-help`} className="m-0 text-footnote text-[var(--muted)]">
        {words.urlHelp}
      </p>
      <label htmlFor={`${id}-name`} className="text-subhead">
        {words.name}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={`${id}-name`}
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass} min-w-40 flex-1`}
        />
        <span className="flex">
          {CALENDAR_COLORS.map((each) => {
            const label = messages.calendar.web.colors[each]
            return (
              <button
                key={each}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={color === each}
                onClick={() => setColor(each)}
                className="grid size-9 pointer-coarse:size-[var(--size-control-min)] place-items-center rounded-[var(--radius-pill)] bg-transparent"
              >
                <span
                  className={`grid size-5 place-items-center rounded-[var(--radius-pill)] text-[var(--surface)] ${COLOR_BAR[each]}`}
                >
                  {color === each ? (
                    <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                  ) : null}
                </span>
              </button>
            )
          })}
        </span>
      </div>
      {found ? (
        <p role="status" className="m-0 text-subhead">
          {found}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-subhead text-[var(--danger)]">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!url.trim() || busy !== null}
          onClick={() => void check()}
          className={buttonClass.secondary}
        >
          {busy === 'check' ? words.checking : words.check}
        </button>
        <button
          type="submit"
          disabled={!url.trim() || !name.trim() || busy !== null}
          className={buttonClass.primary}
        >
          {busy === 'subscribe' ? words.checking : words.subscribe}
        </button>
      </div>
    </form>
  )
}
