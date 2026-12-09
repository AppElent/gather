/**
 * Avondoverzicht and Eten vanavond (APP-1261): two pushes a Member can turn
 * on per Group, each once a day at a time they choose.
 *
 * - **Avondoverzicht** (evening briefing, default 20:00) tells what tomorrow
 *   holds: events, the planned dinner, tasks due, open groceries. Nothing
 *   goes out on a day without events, dinner or tasks.
 * - **Eten vanavond** (dinner tonight, default 16:00) names tonight's planned
 *   dinner, or says nothing is planned, to whoever eats along.
 *
 * Both are off until the Member turns them on (`memberships.eveningBriefing`,
 * `memberships.dinnerNudge`; absent means off). Times are minutes after
 * midnight in the Group's time zone, in quarter-hour steps. The content is
 * read when the push is sent, in the receiving phone's language.
 *
 * Dependency-free on purpose (ADR-0016): the server and the phone both read it.
 */
import { addDays, minutesToClock } from './civilDate'
import { FALLBACK_EVENT_TIME_ZONE } from './eventReminders'
import { fmt, plural } from './i18n'
import { clockMoment } from './taskReminders'

export const DAILY_PUSH_KINDS = ['eveningBriefing', 'dinnerNudge'] as const
export type DailyPushKind = (typeof DAILY_PUSH_KINDS)[number]

/** One Member's setting for one kind in one Group. */
export interface DailyPushSetting {
  enabled: boolean
  /** Minutes after midnight in the Group's zone; a multiple of 15. */
  minutes: number
}

/** 20:00 for the briefing, 16:00 for the nudge. */
export const DAILY_PUSH_DEFAULT_MINUTES = {
  eveningBriefing: 20 * 60,
  dinnerNudge: 16 * 60,
} as const satisfies Record<DailyPushKind, number>

/** The step a time is chosen in. */
export const DAILY_PUSH_STEP = 15

/** The zone of a Group without one. */
export const DAILY_PUSH_FALLBACK_ZONE = FALLBACK_EVENT_TIME_ZONE

/** A time the setter accepts: a whole quarter of an hour, 00:00 to 23:45. */
export function isDailyPushMinutes(minutes: number): boolean {
  return (
    Number.isInteger(minutes) &&
    minutes >= 0 &&
    minutes <= 24 * 60 - DAILY_PUSH_STEP &&
    minutes % DAILY_PUSH_STEP === 0
  )
}

/**
 * The nearest quarter of an hour, for a wheel that turns per minute. 23:53
 * stays on the same day, at 23:45.
 */
export function snapToQuarter(minutes: number): number {
  const snapped = Math.round(minutes / DAILY_PUSH_STEP) * DAILY_PUSH_STEP
  return Math.min(Math.max(snapped, 0), 24 * 60 - DAILY_PUSH_STEP)
}

/** A stored setting, or the kind's default while it is off and unset. */
export function dailyPushOrDefault(
  kind: DailyPushKind,
  stored: DailyPushSetting | undefined | null,
): DailyPushSetting {
  return stored ?? { enabled: false, minutes: DAILY_PUSH_DEFAULT_MINUTES[kind] }
}

/**
 * Whether Home offers the two pushes in this Group: never answered, and
 * neither kind set from Settings.
 */
export function offersDailyPushes(membership: {
  dailyPushOfferedAt?: number | null
  eveningBriefing?: DailyPushSetting | null
  dinnerNudge?: DailyPushSetting | null
}): boolean {
  return (
    membership.dailyPushOfferedAt == null &&
    membership.eveningBriefing == null &&
    membership.dinnerNudge == null
  )
}

/**
 * The key one day's send is scheduled under, per person: at most one of each
 * kind per Member per Group per day. `sendDay` is the Group's day it goes
 * out on.
 */
export function dailyPushKey(
  kind: DailyPushKind,
  groupId: string,
  sendDay: string,
): string {
  return `${kind}:${groupId}:${sendDay}`
}

/**
 * The day a push is about, from the day it is sent: the briefing tells
 * tomorrow, the nudge tonight.
 */
export function dailyPushAboutDay(kind: DailyPushKind, sendDay: string): string {
  return kind === 'eveningBriefing' ? addDays(sendDay, 1) : sendDay
}

/** The inverse of `dailyPushAboutDay`. */
export function dailyPushSendDay(kind: DailyPushKind, aboutDay: string): string {
  return kind === 'eveningBriefing' ? addDays(aboutDay, -1) : aboutDay
}

/**
 * The moment a day's send goes out: `minutes` after midnight on `day` in the
 * zone, through daylight-saving changes (a skipped time lands just after the
 * gap).
 */
export function dailyPushMoment(
  day: string,
  minutes: number,
  timeZone: string | undefined,
): number {
  return clockMoment({
    date: day,
    time: minutesToClock(minutes),
    timeZone: timeZone ?? DAILY_PUSH_FALLBACK_ZONE,
  })
}

/** The words the pushes are said in, from `notifications.dailyPush`. */
export interface DailyPushWords {
  title: { eveningBriefing: string; dinnerNudge: string }
  briefing: {
    events: { one: string; other: string }
    dinner: string
    tasks: { one: string; other: string }
    groceries: { one: string; other: string }
    separator: string
  }
  nudge: { planned: string; minutes: string; nothing: string }
}

/** What tomorrow holds, as the briefing counts it for one Member. */
export interface BriefingCounts {
  events: number
  /** The planned dinner's title, or null. */
  dinner: string | null
  tasks: number
  groceries: number
}

/**
 * The briefing's body: "2 events · dinner: Lasagne · 3 tasks due · 7 grocery
 * items", parts that are zero left out. Null when tomorrow has no events, no
 * dinner and no tasks: open groceries alone are no reason to send it.
 */
export function briefingBody(
  counts: BriefingCounts,
  words: DailyPushWords['briefing'],
  locale: string,
): string | null {
  if (counts.events === 0 && !counts.dinner && counts.tasks === 0) return null
  const parts: string[] = []
  if (counts.events > 0) parts.push(plural(locale, counts.events, words.events))
  if (counts.dinner) parts.push(fmt(words.dinner, { title: counts.dinner }))
  if (counts.tasks > 0) parts.push(plural(locale, counts.tasks, words.tasks))
  if (counts.groceries > 0)
    parts.push(plural(locale, counts.groceries, words.groceries))
  return parts.join(words.separator)
}

/**
 * The nudge's body: "On the menu: Lasagne · 45 min", without the time when
 * the dinner has none, or "Nothing planned tonight" without a dinner.
 */
export function nudgeBody(
  dinner: { title: string; prepMinutes?: number } | null,
  words: DailyPushWords['nudge'],
): string {
  if (!dinner) return words.nothing
  const planned = fmt(words.planned, { title: dinner.title })
  return dinner.prepMinutes
    ? `${planned}${fmt(words.minutes, { count: dinner.prepMinutes })}`
    : planned
}

/** The push's title: "Tomorrow · Thuis", "Tonight · Thuis". */
export function dailyPushTitle(
  kind: DailyPushKind,
  groupName: string,
  words: DailyPushWords,
): string {
  return fmt(words.title[kind], { group: groupName })
}
