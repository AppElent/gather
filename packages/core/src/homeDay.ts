/**
 * The household's day on Home (APP-1253, designs/home/home-day_final.md), on
 * both clients and in `convex/home.ts`: tonight's dinner, today's calendar
 * events on the Today rail, the groceries line and a new Group's setup card.
 *
 * Pure, and messages arrive as parameters (ADR-0011's third rule). Nothing
 * here reads the clock.
 */
import { addDays, compareIsoDates } from './civilDate'
import { fmt, type Locale, plural } from './i18n'
import type { Messages } from './messages'

type TodayWords = Messages['shell']['today']
type PlannerWords = Messages['mealPlanner']

/** How long a new Group's Home offers the setup card. */
export const SETUP_DAYS = 14

/** The setup card's steps, in the order it lists them. */
export const SETUP_STEPS = ['invite', 'dinner', 'calendar'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]
export type SetupSteps = Record<SetupStep, boolean>

/**
 * Whether Home shows the setup card: the Group is younger than
 * `SETUP_DAYS` on `today`, a step is still open, and this Member has not
 * hidden it.
 */
export function showsSetup({
  createdDay,
  today,
  steps,
  dismissed,
}: {
  /** The Group's first day, in its own time zone. */
  createdDay: string
  today: string
  steps: SetupSteps
  dismissed: boolean
}): boolean {
  return (
    setupWindowOpen({ createdDay, today, dismissed }) &&
    SETUP_STEPS.some((step) => !steps[step])
  )
}

/**
 * Whether the setup card could show at all, before its steps are known: the
 * Group is younger than `SETUP_DAYS` and this Member has not hidden it. The
 * server skips reading the steps when it could not.
 */
export function setupWindowOpen({
  createdDay,
  today,
  dismissed,
}: {
  createdDay: string
  today: string
  dismissed: boolean
}): boolean {
  if (dismissed) return false
  return compareIsoDates(today, addDays(createdDay, SETUP_DAYS)) < 0
}

/** How many of the setup card's steps are done. */
export function setupDone(steps: SetupSteps): number {
  return SETUP_STEPS.filter((step) => steps[step]).length
}

export interface OpenGroceryList {
  id: string
  name: string
  open: number
}

/**
 * The groceries line: "7 items on Weekly shop" for one list with open items,
 * "12 items on 2 lists" for more, and null when nothing is open. It opens the
 * one list, or Groceries itself.
 */
export function groceriesLine(
  lists: readonly OpenGroceryList[],
  words: TodayWords['groceries'],
  locale: Locale,
): { title: string; detail: string; listId: string | null } | null {
  const open = lists.filter((list) => list.open > 0)
  const count = open.reduce((sum, list) => sum + list.open, 0)
  if (count === 0) return null
  const only = open.length === 1 ? open[0] : undefined
  return {
    title: plural(locale, count, words.items),
    detail: only
      ? fmt(words.onList, { list: only.name })
      : fmt(words.onLists, { count: open.length }),
    listId: only?.id ?? null,
  }
}

export interface TonightMeal {
  title: string
  prepMinutes: number | null
  /** Who eats along, by short name, in Member order. */
  eaters: readonly string[]
  /** How many Members the Group has. */
  members: number
}

/**
 * Tonight's footnote: "45 min · Eric, Sanne and Mila eat". Everyone eating
 * reads "everyone eats"; in a Group of one, who eats is left out.
 */
export function tonightMeta(
  meal: TonightMeal,
  words: TodayWords['tonight'],
  planner: Pick<PlannerWords, 'minutes' | 'and' | 'noneEating'>,
  locale: Locale,
): string {
  const parts: string[] = []
  if (meal.prepMinutes)
    parts.push(fmt(planner.minutes, { minutes: meal.prepMinutes }))
  if (meal.members > 1) {
    if (meal.eaters.length === 0) parts.push(planner.noneEating)
    else if (meal.eaters.length === meal.members) parts.push(words.everyone)
    else
      parts.push(
        fmt(plural(locale, meal.eaters.length, words.eaters), {
          names: joinNames(meal.eaters, planner),
        }),
      )
  }
  return parts.join(' · ')
}

function joinNames(names: readonly string[], words: Pick<PlannerWords, 'and'>) {
  if (names.length <= 1) return names[0] ?? ''
  return fmt(words.and, {
    rest: names.slice(0, -1).join(', '),
    last: names[names.length - 1],
  })
}

/** `HH:MM` as minutes after midnight. */
export function clockMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number)
  return (hours ?? 0) * 60 + (minutes ?? 0)
}

export interface DayEvent {
  id: string
  title: string
  allDay: boolean
  /** On this day; absent for an all-day event. */
  startMinutes?: number
}

/**
 * Today's events as the rail draws them: all-day ones on the line above it,
 * the rest at their start time on it, in the order given (`orderForDay`).
 */
export function splitDayEvents<T extends DayEvent>(events: readonly T[]) {
  return {
    allDay: events.filter(
      (event) => event.allDay || event.startMinutes === undefined,
    ),
    timed: events.filter(
      (event) => !event.allDay && event.startMinutes !== undefined,
    ),
  }
}

/**
 * The Today rail's two halves, earliest first, around the Now capsule:
 * something at the current minute has happened.
 */
export function splitAtNow<T extends { minutes: number }>(
  items: readonly T[],
  nowMinutes: number,
): { past: T[]; upcoming: T[] } {
  const sorted = [...items].sort((a, b) => a.minutes - b.minutes)
  return {
    past: sorted.filter((item) => item.minutes <= nowMinutes),
    upcoming: sorted.filter((item) => item.minutes > nowMinutes),
  }
}
