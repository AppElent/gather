/**
 * When this phone last put each grocery list on Mijn lijst at AH (APP-1185),
 * for the line under the list's action row. Device-local: another Member's
 * phone pushed at another moment, or never.
 */
import { addDays, localIsoDate } from '@gather/core/civil-date'

import {
  clearPreference,
  PREFERENCE_KEYS,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'

export interface AhLastPush {
  /** Epoch ms. */
  at: number
  /** How many items AH took. */
  count: number
}

const isPush = (value: unknown): value is AhLastPush => {
  const push = value as Partial<AhLastPush> | null
  return (
    typeof push === 'object' &&
    push !== null &&
    Number.isFinite(push.at) &&
    Number.isFinite(push.count)
  )
}

/** Every list's last push, each entry checked as it is read. */
function readAll(): Record<string, AhLastPush> {
  const raw = readPreference(PREFERENCE_KEYS.ahLastPush)
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return {}
    return Object.fromEntries(
      Object.entries(value).filter(([, push]) => isPush(push)),
    )
  } catch {
    return {}
  }
}

export function readAhLastPush(listId: string): AhLastPush | null {
  return readAll()[listId] ?? null
}

export function writeAhLastPush(listId: string, push: AhLastPush) {
  writePreference(
    PREFERENCE_KEYS.ahLastPush,
    JSON.stringify({ ...readAll(), [listId]: push }),
  )
}

/** Signing out of Gather: the next account starts without them. */
export function forgetAhPushes() {
  clearPreference(PREFERENCE_KEYS.ahLastPush)
}

/** "today 17:42", "yesterday 9:05", "8 Dec 17:42": mid-sentence, phone time. */
export function ahPushWhen(
  at: number,
  now: number,
  locale: string,
  words: { today: string; yesterday: string },
): string {
  const date = new Date(at)
  const time = date.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  })
  const day = localIsoDate(date)
  const today = localIsoDate(new Date(now))
  if (day === today) return `${words.today} ${time}`
  if (day === addDays(today, -1)) return `${words.yesterday} ${time}`
  return `${date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time}`
}
