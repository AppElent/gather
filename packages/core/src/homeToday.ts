/**
 * What Home's "Today" shows on both clients (the phone's Home, the web's
 * Start), decided without React (Tiles & Today, Step 0 inventory): which tasks are overdue or due today, which of today's baby log
 * entries go on the rail, and how the date and times read.
 *
 * Pure, and messages arrive as parameters (ADR-0011's third rule), so a test
 * can hold every rule at a fixed instant. Nothing here reads the clock.
 *
 * Only what has data is built. Baby log entries are the rail's only items, and
 * all of them are in the past, so the rail has no upcoming section. A task's
 * due time (APP-1259) orders "Anytime today" and makes it late once gone.
 */
import { summarizeBabyEvent } from './babyEvents'
import { localMidnight } from './civilDate'
import type { BabyEventType } from './domain'
import { fmt } from './i18n'
import type { Messages } from './messages'
import { byDue, isOverdue } from './taskDates'
import { resolveRuntimeZone } from './zoneAliases'

type BabyLogMessages = Parameters<typeof summarizeBabyEvent>[1]
type TodayWords = Messages['shell']['today']

interface DatedTask {
  done: boolean
  dueDate?: string
  /** `HH:MM` on the Group's clock (APP-1259). */
  dueTime?: string
}

/**
 * Open tasks whose due date has gone by, or whose due time today has
 * (APP-1259). Without `now`, only whole days count.
 */
export function overdueTasks<T extends DatedTask>(
  tasks: readonly T[],
  today: string,
  now?: string,
): T[] {
  return tasks.filter(
    (task) =>
      !task.done &&
      task.dueDate !== undefined &&
      isOverdue(task.dueDate, today, task.dueTime, now),
  )
}

/**
 * Open tasks due today and not yet late: the "Anytime today" list, the timed
 * ones first by their time.
 */
export function dueTodayTasks<T extends DatedTask>(
  tasks: readonly T[],
  today: string,
  now?: string,
): T[] {
  return tasks
    .filter(
      (task) =>
        !task.done &&
        task.dueDate === today &&
        !isOverdue(today, today, task.dueTime, now),
    )
    .sort(byDue)
}

/**
 * The list the Now card opens: the one list every overdue task is on, or
 * `null` when they are spread over several, which opens Tasks itself (its
 * Today strip lists them all).
 */
export function overdueListId(
  overdue: readonly { listId: string }[],
): string | null {
  const ids = new Set(overdue.map((task) => task.listId))
  return ids.size === 1 ? (overdue[0]?.listId ?? null) : null
}

/** How many lists the overdue tasks are on. */
export function overdueListCount(overdue: readonly { listId: string }[]) {
  return new Set(overdue.map((task) => task.listId)).size
}

export interface LoggedEntry {
  _id: string
  type: BabyEventType
  timestamp: number
  endTimestamp?: number
  data: unknown
}

export interface RailEntry {
  id: string
  type: BabyEventType
  timestamp: number
  /** "Bottle · 120 ml · Sanne": the summary, then the child. */
  line: string
}

/**
 * Today's baby log entries for every child, oldest first: the rail's past
 * items. An entry logged for later today (a time typed ahead) is left out,
 * because the rail draws only the past before the Now capsule.
 *
 * `events` holds what each child's subscription answered, keyed by child id;
 * a child still loading, or whose query failed, contributes nothing.
 */
export function railEntries(
  children: readonly { _id: string; name: string }[],
  events: Readonly<Record<string, unknown>>,
  {
    dayStart,
    now,
    babyLog,
    words,
  }: {
    dayStart: number
    now: number
    babyLog: BabyLogMessages
    words: TodayWords
  },
): RailEntry[] {
  const entries: RailEntry[] = []
  for (const child of children) {
    const rows = events[child._id]
    if (!Array.isArray(rows)) continue
    for (const row of rows as LoggedEntry[]) {
      if (row.timestamp < dayStart || row.timestamp > now) continue
      entries.push({
        id: row._id,
        type: row.type,
        timestamp: row.timestamp,
        line: fmt(words.entry, {
          summary: summarizeBabyEvent(row, babyLog),
          child: child.name,
        }),
      })
    }
  }
  return entries.sort((a, b) => a.timestamp - b.timestamp)
}

/** `HH:MM` on the 24-hour clock, in `timeZone` or local time when absent. */
export function clockTime(ms: number, timeZone?: string): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  if (timeZone !== undefined) {
    const runtime = resolveRuntimeZone(timeZone)
    if (runtime !== null) {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: runtime,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
        }).formatToParts(ms)
        const rawHour = Number(
          parts.find((part) => part.type === 'hour')?.value,
        )
        const hour = rawHour === 24 ? 0 : rawHour
        const minute = Number(
          parts.find((part) => part.type === 'minute')?.value,
        )
        if (
          Number.isInteger(hour) &&
          hour >= 0 &&
          hour < 24 &&
          Number.isInteger(minute) &&
          minute >= 0 &&
          minute < 60
        ) {
          return `${pad(hour)}:${pad(minute)}`
        }
      } catch {
        // Not a zone here: this device's clock, below.
      }
    }
  }
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * The date spelled out, "Monday 16 November", in the app's language and in
 * sentence case: Dutch writes its weekdays in lower case, and this starts a
 * line.
 */
export function spelledDate(
  day: string,
  locale: string,
  template: string,
): string {
  const date = localMidnight(day)
  const text = fmt(template, {
    weekday: date.toLocaleDateString(locale, { weekday: 'long' }),
    day: date.getDate(),
    month: date.toLocaleDateString(locale, { month: 'long' }),
  })
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}
