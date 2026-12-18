/** Shared with the web (APP-308). */
export {
  dueLabel,
  dueLabelWithTime,
  isOverdue,
  taskOverdue,
  weekendFrom,
} from '@gather/core/task-dates'

/**
 * A due time (APP-1259) on the time wheel and back. The wheel shows a wall
 * clock; the time is stored as that wall clock, `HH:MM` on the Group's clock,
 * so only the hours and minutes cross, never a moment.
 */
export function dateOfDueTime(time: string, day: Date = new Date()): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  const at = new Date(day)
  at.setHours(hours, minutes, 0, 0)
  return at
}

export function dueTimeOfDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}
