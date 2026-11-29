/**
 * The line under the paired watch (APP-658): "Paired · seen at 17:42" today,
 * a date before that, or "not seen yet" before its first call.
 */
import { fmt } from '@gather/core/i18n'

export type SeenWords = {
  paired: string
  pairedOn: string
  pairedNotSeen: string
}

export function seenLine(
  words: SeenWords,
  device: { lastSeenAt: number | null } | null,
  { now, locale }: { now: number; locale: string },
): string {
  const seen = device?.lastSeenAt
  if (!seen) return words.pairedNotSeen
  const at = new Date(seen)
  const today = new Date(now)
  if (at.toDateString() === today.toDateString())
    return fmt(words.paired, {
      time: at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    })
  return fmt(words.pairedOn, {
    date: at.toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
  })
}
