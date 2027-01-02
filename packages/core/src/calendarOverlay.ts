/**
 * Meals and tasks shown beside a calendar's events (APP-343, design A).
 *
 * Each Member chooses, per Group, whether their calendar also shows the
 * Group's planned dinners and its tasks that fall due. Both are off until
 * they turn one on (`memberships.calendarOverlays`, absent = off). The rows
 * belong to their own Modules: the calendar only shows them, ticks a task off,
 * and opens the record where it lives.
 */
import { compareIsoDates } from './civilDate'
import type { SubtaskProgress } from './subtasks'
import { byDue } from './taskDates'

export interface CalendarOverlays {
  meals: boolean
  tasks: boolean
}

/** What a Member has not chosen yet: both off. */
export const CALENDAR_OVERLAYS_OFF: CalendarOverlays = {
  meals: false,
  tasks: false,
}

/** The stored choice, or both off when there is none. */
export function resolveCalendarOverlays(
  stored: Partial<CalendarOverlays> | null | undefined,
): CalendarOverlays {
  return {
    meals: stored?.meals === true,
    tasks: stored?.tasks === true,
  }
}

/** A planned dinner on one day. */
export interface OverlayMeal {
  id: string
  date: string
  title: string
  /** The recipe it cooks, when it cooks one; tapping it opens that recipe. */
  recipeId?: string
}

/** A task due on one day. */
export interface OverlayTask {
  id: string
  listId: string
  title: string
  dueDate: string
  /** `HH:MM` on the Group's clock (APP-1259); absent is all-day. */
  dueTime?: string
  done: boolean
  /** Whether it repeats; a repeating task's tick never asks about subtasks. */
  repeats?: boolean
  /** A repeating task's open occurrence, sent back with a tick (APP-2204). */
  occurrence?: string | null
  /** Its subtasks, when it has any, so a tick asks as it does in Tasks. */
  subtasks?: SubtaskProgress
}

/** One day's quiet card under its events. */
export interface OverlayDay {
  meal: OverlayMeal | null
  tasks: OverlayTask[]
}

/**
 * The meals and tasks of each day that has any, for the agenda's day cards.
 * A day has at most one dinner (the planner keeps one per slot); tasks keep
 * open ones first, then the timed ones by time before the all-day ones
 * (APP-1259), then by title, so the order does not jump as data lands.
 */
export function overlayDays(
  meals: readonly OverlayMeal[],
  tasks: readonly OverlayTask[],
): Map<string, OverlayDay> {
  const days = new Map<string, OverlayDay>()
  const dayOf = (date: string) => {
    let day = days.get(date)
    if (!day) {
      day = { meal: null, tasks: [] }
      days.set(date, day)
    }
    return day
  }
  for (const meal of meals) {
    const day = dayOf(meal.date)
    if (!day.meal) day.meal = meal
  }
  for (const task of tasks) dayOf(task.dueDate).tasks.push(task)
  for (const day of days.values())
    day.tasks.sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        byDue(a, b) ||
        a.title.localeCompare(b.title) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
  return days
}

/** The days that have a meal or a task, in date order. */
export function overlayDates(days: ReadonlyMap<string, OverlayDay>): string[] {
  return [...days.keys()].sort(compareIsoDates)
}
