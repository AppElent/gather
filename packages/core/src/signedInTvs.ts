/**
 * The detail line of a signed-in Gather TV under Devices (APP-1006), the same
 * on the phone and the web: "Ingelogd 24 nov · Laatst gebruikt vandaag".
 */
import { fmt } from './i18n'

export type TvDetailWords = {
  /** `Signed in {signedIn} · Last used {lastUsed}` */
  detail: string
  /** `today` */
  today: string
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/**
 * When the TV signed in and when it last swapped a token, as the sessions list
 * writes dates (`day: 'numeric', month: 'short'`); a last use on the current
 * day reads "today".
 */
export function tvDetail(
  tv: { createdAt: number; lastSeenAt: number },
  options: { now: number; locale: string; words: TvDetailWords },
): string {
  const date = (at: number) =>
    new Date(at).toLocaleDateString(options.locale, {
      day: 'numeric',
      month: 'short',
    })
  const lastSeen = new Date(tv.lastSeenAt)
  return fmt(options.words.detail, {
    signedIn: date(tv.createdAt),
    lastUsed: sameDay(lastSeen, new Date(options.now))
      ? options.words.today
      : date(tv.lastSeenAt),
  })
}
