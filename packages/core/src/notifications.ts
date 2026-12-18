/**
 * Push notifications as the server and the phone both see them (APP-298).
 *
 * Four kinds, two Modules by two reasons. A person's switches are personal
 * defaults that hold in every Group; a per-Group mute sits on top of them.
 * An absent switch is on, so somebody who never opened the screen gets the
 * notifications the product promises.
 *
 * A fifth, Energy's cheapest hours tomorrow (APP-499), has no switch: it is
 * off until a Member turns it on for a Group (`memberships.energyCheapestPush`),
 * and that opt-in is its switch. The Group mute still silences it.
 *
 * Avondoverzicht and Eten vanavond (APP-1261, `daily-pushes`) work the same
 * way: each is off until the Member turns it on for a Group
 * (`memberships.eveningBriefing`, `memberships.dinnerNudge`).
 *
 * A notification names its record, never carries a copy of it: the server
 * reads the task or event when it sends, so a renamed record sends its new
 * title and a deleted one sends nothing. The tap target is a `/g/<slug>/…`
 * address the phone already resolves for links (`shell/groupLink.ts`), so a
 * tap and a link open the same screen in the same Group.
 *
 * Dependency-free on purpose (ADR-0016).
 */
import { parseIsoDate } from './civilDate'
import { fmt } from './i18n'

export const NOTIFICATION_KINDS = [
  'taskReminder',
  'taskAssignment',
  'eventReminder',
  'eventAssignment',
  'energyCheapestHours',
  'eveningBriefing',
  'dinnerNudge',
  'kitReview',
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

/** The personal switch each kind answers to. */
export const NOTIFICATION_SWITCHES = [
  'taskReminders',
  'taskAssignments',
  'eventReminders',
  'eventAssignments',
] as const
export type NotificationSwitch = (typeof NOTIFICATION_SWITCHES)[number]

export const SWITCH_OF_KIND = {
  taskReminder: 'taskReminders',
  taskAssignment: 'taskAssignments',
  eventReminder: 'eventReminders',
  eventAssignment: 'eventAssignments',
  // Its opt-in is on the membership, checked where the push is sent.
  energyCheapestHours: null,
  // APP-1261: the same, on `memberships.eveningBriefing` / `dinnerNudge`.
  eveningBriefing: null,
  dinnerNudge: null,
  kitReview: null,
} as const satisfies Record<NotificationKind, NotificationSwitch | null>

/** The stored switches: each one optional, absent meaning on. */
export type NotificationSwitches = Partial<Record<NotificationSwitch, boolean>>

/** Every switch resolved, with the default (on) filled in. */
export function resolveSwitches(
  stored: NotificationSwitches | undefined,
): Record<NotificationSwitch, boolean> {
  return {
    taskReminders: stored?.taskReminders ?? true,
    taskAssignments: stored?.taskAssignments ?? true,
    eventReminders: stored?.eventReminders ?? true,
    eventAssignments: stored?.eventAssignments ?? true,
  }
}

/**
 * Whether a kind may be sent to this person in this Group: their switch for
 * it is on and they have not muted the Group. Checked when the notification
 * is sent, not when it is queued, so a switch turned off after a reminder was
 * set still silences it.
 */
export function mayNotify(
  kind: NotificationKind,
  switches: NotificationSwitches | undefined,
  groupMuted: boolean | undefined,
): boolean {
  if (groupMuted) return false
  const name = SWITCH_OF_KIND[kind]
  return name === null || resolveSwitches(switches)[name]
}

/** The record a notification opens. */
export type NotificationTarget =
  | { type: 'kitBatch'; id: string }
  | { type: 'task'; id: string }
  | { type: 'event'; id: string; occurrenceDate?: string }
  /** Energy › Prices on this day (APP-499). */
  | { type: 'energyPrices'; day: string }
  /** Calendar's agenda on this day: the evening briefing (APP-1261). */
  | { type: 'calendarDay'; day: string }
  /** A recipe: tonight's dinner, when it has one (APP-1261). */
  | { type: 'recipe'; id: string }
  /** The Meal planner on this day: tonight without a recipe (APP-1261). */
  | { type: 'mealPlannerDay'; day: string }
  /** Groceries, on the list this phone last used: a Home Screen widget (APP-1256). */
  | { type: 'groceries' }
  /**
   * One day of a repeating event: a Home Screen widget's row (APP-1256). A
   * push names its occurrence in its data instead, so `event` keeps its path.
   */
  | { type: 'occurrence'; id: string; day: string }

/** Convex ids, and nothing a path segment could be confused by. */
const RECORD_ID = /^[a-z0-9]{1,64}$/i

/**
 * The address a tap opens: the Group's slug and the record's native screen,
 * in the `/g/<slug>/…` form `shell/groupLink.ts` resolves.
 */
export function notificationPath(
  groupSlug: string,
  target: NotificationTarget,
): string {
  const slug = encodeURIComponent(groupSlug)
  switch (target.type) {
    case 'kitBatch':
      return `/g/${slug}/emergency-kit/batch/${target.id}`
    case 'energyPrices':
      return `/g/${slug}/energy/prices/${target.day}`
    case 'calendarDay':
      return `/g/${slug}/calendar/day/${target.day}`
    case 'recipe':
      return `/g/${slug}/recipes/${target.id}`
    case 'mealPlannerDay':
      return `/g/${slug}/meal-planner/${target.day}`
    case 'groceries':
      return `/g/${slug}/groceries`
    case 'task':
      return `/g/${slug}/tasks/task/${target.id}`
    case 'event':
      return `/g/${slug}/calendar/${target.id}`
    case 'occurrence':
      return `/g/${slug}/calendar/${target.id}/${target.day}`
  }
}

/**
 * The record segments of a `/g/<slug>/…` address, or null when they name
 * none. The inverse of `notificationPath` past the slug.
 */
export function recordOfSegments(
  segments: readonly string[],
): NotificationTarget | null {
  const [first, second, third] = segments
  if (segments.length === 1 && first === 'groceries') return { type: 'groceries' }
  if (
    segments.length === 3 &&
    first === 'emergency-kit' &&
    second === 'batch' &&
    third &&
    RECORD_ID.test(third)
  )
    return { type: 'kitBatch', id: third }
  if (
    segments.length === 3 &&
    first === 'tasks' &&
    second === 'task' &&
    third &&
    RECORD_ID.test(third)
  )
    return { type: 'task', id: third }
  if (
    segments.length === 2 &&
    first === 'calendar' &&
    second &&
    RECORD_ID.test(second)
  )
    return { type: 'event', id: second }
  if (
    segments.length === 3 &&
    first === 'energy' &&
    second === 'prices' &&
    third &&
    parseIsoDate(third)
  )
    return { type: 'energyPrices', day: third }
  if (
    segments.length === 3 &&
    first === 'calendar' &&
    second === 'day' &&
    third &&
    parseIsoDate(third)
  )
    return { type: 'calendarDay', day: third }
  if (
    segments.length === 3 &&
    first === 'calendar' &&
    second &&
    RECORD_ID.test(second) &&
    third &&
    parseIsoDate(third)
  )
    return { type: 'occurrence', id: second, day: third }
  if (
    segments.length === 2 &&
    first === 'recipes' &&
    second &&
    RECORD_ID.test(second)
  )
    return { type: 'recipe', id: second }
  if (
    segments.length === 2 &&
    first === 'meal-planner' &&
    second &&
    parseIsoDate(second)
  )
    return { type: 'mealPlannerDay', day: second }
  return null
}

/**
 * The `/g/<slug>/…` path in a notification's data, split into its Group and
 * segments, or null when the data carries none. The phone trusts nothing in
 * a notification beyond this shape: the handoff validates the slug against
 * the person's own Groups before anything changes.
 */
export function notificationLink(
  data: unknown,
): { groupSlug: string; segments: string[] } | null {
  if (!data || typeof data !== 'object') return null
  const url = (data as { url?: unknown }).url
  if (typeof url !== 'string' || url.length > 300) return null
  const parts = url.split('/')
  // ['', 'g', slug, ...segments]
  if (parts[0] !== '' || parts[1] !== 'g' || !parts[2]) return null
  const segments = parts.slice(3)
  if (!recordOfSegments(segments)) return null
  let groupSlug: string
  try {
    groupSlug = decodeURIComponent(parts[2])
  } catch {
    return null
  }
  return { groupSlug, segments }
}

/**
 * Where an account notice opens (APP-1008): the phone's Devices screen. An
 * account notice is about the person, not a Group, so it carries this fixed
 * path instead of a `/g/<slug>/…` one, and the phone opens nothing else.
 */
export const DEVICES_PATH = '/settings/account/devices'

/** The account screen a notification's data names, or null for any other. */
export function accountNoticeLink(data: unknown): typeof DEVICES_PATH | null {
  if (!data || typeof data !== 'object') return null
  return (data as { url?: unknown }).url === DEVICES_PATH ? DEVICES_PATH : null
}

/** An Expo push token as Expo issues it. */
const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/

export function isExpoPushToken(value: string): boolean {
  return EXPO_PUSH_TOKEN.test(value)
}

/** The words `assignmentBody` needs, from `notifications` in either tree. */
export interface AssignmentWords {
  taskAssigned: { undated: string; dated: string; someone: string }
  short: { weekdays: readonly string[]; months: readonly string[] }
}

/** A due day as a push says it: "Sat 21 Nov", "za 21 nov". */
export function shortDay(
  iso: string,
  words: AssignmentWords['short'],
): string | null {
  const parts = parseIsoDate(iso)
  if (!parts) return null
  const weekday = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day),
  ).getUTCDay()
  return `${words.weekdays[weekday]} ${parts.day} ${words.months[parts.month - 1]}`
}

/**
 * The body of a task-assignment push (APP-302): "{name} gave you a task:
 * {title}, {date}", without the date part when the task has none. A giver
 * whose account is gone reads as "Someone".
 */
export function assignmentBody(
  words: AssignmentWords,
  task: { title: string; dueDate?: string },
  giverName: string | null,
): string {
  const name = giverName?.trim() || words.taskAssigned.someone
  const date = task.dueDate ? shortDay(task.dueDate, words.short) : null
  return date
    ? fmt(words.taskAssigned.dated, { name, title: task.title, date })
    : fmt(words.taskAssigned.undated, { name, title: task.title })
}
