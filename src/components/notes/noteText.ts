import { dayIn, todayIn } from '@gather/core/civil-date'
import { notePreview } from '@gather/core/note-markdown'
import { runtimeTimeZone } from '@gather/core/time-zones'

/**
 * When a note was last touched, as the phone says it (`noteWhen` in
 * `apps/mobile/src/modules/notes/noteText.ts`): a clock today, a date before.
 * The day and the clock are the Group's.
 */
export function noteWhen(
  updatedAt: number,
  locale: string,
  todayWord: string,
  timeZone?: string,
): string {
  const when = new Date(updatedAt)
  const today = dayIn(timeZone)(updatedAt) === todayIn(timeZone)
  const resolved = timeZone
    ? (runtimeTimeZone(timeZone) ?? undefined)
    : undefined
  const format = (zone: string | undefined) =>
    today
      ? `${todayWord} ${when.toLocaleTimeString(locale, {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: zone,
        })}`
      : when.toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
          timeZone: zone,
        })
  try {
    return format(resolved)
  } catch {
    // A zone this browser does not know: its own calendar, as `dayIn` does.
    return format(undefined)
  }
}

/**
 * The first line with anything on it, which is what a preview is, without
 * its Markdown (APP-345).
 */
export function preview(body: string): string {
  return notePreview(body)
}
