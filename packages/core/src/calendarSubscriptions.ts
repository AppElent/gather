/** How a subscribed calendar reads, on the phone and the web (APP-332). */
import type { CalendarSubscriptionStatus } from './calendar'
import { fmt, plural } from './i18n'
import type { Messages } from './messages'
import type { CalendarRefusalCode } from './refusals'

type Words = Messages['calendar']['subscriptions']

/**
 * When a refresh happened, in the Group's zone: the time on the same day,
 * else the day and the time ("Updated 14:02", "Updated 3 Dec, 09:00").
 */
export function syncedAt(
  at: number,
  { locale, timeZone, now }: { locale: string; timeZone: string; now: number },
): string {
  const day = (ms: number) =>
    new Date(ms).toLocaleDateString('en-CA', { timeZone })
  const time = new Date(at).toLocaleTimeString(locale, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  })
  if (day(at) === day(now)) return time
  const date = new Date(at).toLocaleDateString(locale, {
    timeZone,
    day: 'numeric',
    month: 'short',
  })
  return `${date}, ${time}`
}

/** A subscription's status line, and whether it is a failure. */
export function subscriptionStatusLine(
  words: Words,
  status: CalendarSubscriptionStatus,
  when: { locale: string; timeZone: string; now: number },
): { text: string; failed: boolean } {
  const last =
    status.lastSyncedAt === undefined ? null : syncedAt(status.lastSyncedAt, when)
  if (status.lastError)
    return {
      text: last ? fmt(words.failed, { time: last }) : words.failedNever,
      failed: true,
    }
  return {
    text: last ? fmt(words.updated, { time: last }) : words.checking,
    failed: false,
  }
}

/** What a checked link holds: "32 events, 21 Dec to 18 Jul". */
export function previewLine(
  words: Words,
  preview: { eventCount: number; firstDate?: string; lastDate?: string },
  locale: string,
): string {
  if (!preview.eventCount || !preview.firstDate || !preview.lastDate)
    return words.foundNone
  // A feed spanning years names them, or "Dec 5 to Dec 31" reads as weeks.
  const years = preview.firstDate.slice(0, 4) !== preview.lastDate.slice(0, 4)
  const date = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(years ? { year: 'numeric' } : {}),
    })
  return fmt(plural(locale, preview.eventCount, words.found), {
    from: date(preview.firstDate),
    to: date(preview.lastDate),
  })
}

/** Why subscribing failed, in the Member's words. */
export function subscribeErrorText(
  errors: Messages['calendar']['errors'],
  code: CalendarRefusalCode | null,
  fallback: string,
): string {
  switch (code) {
    case 'feed-invalid-url':
      return errors.feedInvalidUrl
    case 'feed-unreachable':
      return errors.feedUnreachable
    case 'feed-not-calendar':
      return errors.feedNotCalendar
    case 'feed-too-large':
      return errors.feedTooLarge
    case 'too-many-subscriptions':
      return errors.tooManySubscriptions
    default:
      return fallback
  }
}
