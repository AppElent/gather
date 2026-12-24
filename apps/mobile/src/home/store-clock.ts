/**
 * Store screenshots aid: `EXPO_PUBLIC_STORE_CLOCK=09:41` pins the time Home's
 * day timeline calls "Now", so it matches the 9:41 status bar the store
 * screenshot script sets (APP-2133). Off by default, and never in a release
 * build: only a development build reads it.
 *
 * Only the timeline's Now moves. The day, the overdue and due-today lists and
 * every query still follow the real clock.
 *
 * Free of React Native, so the Node suite can drive it.
 */
import { clockTime } from '@gather/core/home-today'

/** `HH:MM` (24-hour) from the variable, or `null` when it is unset or not a time. */
export function parseStoreClock(value: string | undefined): string | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value?.trim() ?? '')
  if (!match) return null
  return `${match[1]?.padStart(2, '0')}:${match[2]}`
}

/** The timeline's Now as `HH:MM`: the pinned time, else the Group's clock. */
export function railNow(
  now: number,
  timeZone: string | undefined,
  pinned: string | null,
): string {
  return pinned ?? clockTime(now, timeZone)
}

// `typeof` first: the Node suite has no `__DEV__`, and Home imports this.
export const STORE_CLOCK: string | null =
  typeof __DEV__ !== 'undefined' && __DEV__
    ? // Static dot access: Metro inlines `EXPO_PUBLIC_*` textually.
      parseStoreClock(process.env.EXPO_PUBLIC_STORE_CLOCK)
    : null
