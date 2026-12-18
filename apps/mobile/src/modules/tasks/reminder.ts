import {
  clockMoment,
  dueClock,
  type ReminderClock,
} from '@gather/core/task-reminders'

/** Shared with the web (APP-308). */
export {
  availablePresets,
  clockOfDate,
  dateOfClock,
  initialPick,
  reminderLabel,
  reminderPassed,
} from '@gather/core/task-reminder-pick'

/**
 * "At due time" (APP-1259): the reminder on a timed task's own minute, in the
 * Group's zone, while that minute is still ahead. Null for an all-day task,
 * one whose time has gone, or a zone this phone cannot read.
 */
export function atDueClock(
  task: { dueDate?: string; dueTime?: string },
  timeZone: string,
  now: Date,
): ReminderClock | null {
  if (!task.dueDate || !task.dueTime) return null
  const clock = dueClock(task.dueDate, task.dueTime, timeZone)
  try {
    return clockMoment(clock) > now.getTime() ? clock : null
  } catch {
    return null
  }
}
