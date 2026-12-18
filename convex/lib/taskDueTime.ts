import { taskRefusal } from '@gather/core/refusals'
import { isDueTime } from '@gather/core/task-dates'
import { dueClock, isAtDue } from '@gather/core/task-reminders'
import { ConvexError } from 'convex/values'
import type { Doc } from '../_generated/dataModel'

/**
 * A task's due time (APP-1259): `HH:MM` on the Group's clock, only ever beside
 * a due date. See designs/tasks/APP-1259-data-model.md.
 */

/** The zone a due time is on: the Group's, or the Netherlands' without one. */
export function dueTimeZone(group: Pick<Doc<'groups'>, 'timeZone'>): string {
  return group.timeZone ?? 'Europe/Amsterdam'
}

export const NOT_A_DUE_TIME = taskRefusal('not-due-time')
export const DUE_TIME_WITHOUT_DATE = taskRefusal('due-time-without-date')

/** A time for a new task: none on a grocery list, refused without a date. */
export function newDueTime(
  dueTime: string | undefined,
  dueDate: string | undefined,
  onGroceryList: boolean,
): string | undefined {
  if (dueTime === undefined || onGroceryList) return undefined
  if (!isDueTime(dueTime)) throw new ConvexError(NOT_A_DUE_TIME)
  if (!dueDate) throw new ConvexError(DUE_TIME_WITHOUT_DATE)
  return dueTime
}

/**
 * The time a task has after a change, `undefined` for none. Not sent leaves it
 * as it is (every installed app), also when the date moves; a cleared date
 * clears it; a grocery item never has one.
 */
export function changedDueTime(
  current: string | undefined,
  sent: string | null | undefined,
  dueDate: string | undefined,
  onGroceryList: boolean,
): string | undefined {
  if (onGroceryList || !dueDate) {
    if (typeof sent === 'string' && !onGroceryList)
      throw new ConvexError(DUE_TIME_WITHOUT_DATE)
    return undefined
  }
  if (sent === undefined) return current
  if (sent === null) return undefined
  if (!isDueTime(sent)) throw new ConvexError(NOT_A_DUE_TIME)
  return sent
}

/**
 * A reminder set "At due time" follows a changed due time; any other reminder
 * stays at the moment somebody chose, and clearing the time leaves it.
 */
export function followedReminder<R extends Doc<'tasks'>['reminder']>(
  reminder: R,
  before: { dueDate?: string; dueTime?: string },
  after: { dueDate?: string; dueTime?: string },
  timeZone: string,
): R {
  if (!reminder || !after.dueDate || !after.dueTime) return reminder
  if (
    before.dueDate === after.dueDate &&
    before.dueTime === after.dueTime
  )
    return reminder
  if (!isAtDue(reminder, before, timeZone)) return reminder
  return {
    ...reminder,
    ...dueClock(after.dueDate, after.dueTime, timeZone),
  }
}
