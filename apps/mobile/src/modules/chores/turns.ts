/**
 * What the task screen's Turns row says (APP-1089): who comes after whoever
 * has the turn now, or Off.
 */
import { rotationOrder } from '@gather/core/chores'
import { fmt } from '@gather/core/i18n'
import type { Task } from '../tasks/types'

export function turnsValue(
  task: Pick<Task, 'rotation' | 'assigneeId'>,
  people: ReadonlyMap<string, { name: string }>,
  words: { off: string; next: string },
): string {
  const order = rotationOrder(task.rotation ?? [], task.assigneeId, (id) =>
    people.has(id),
  )
  if (order.length === 0) return words.off
  // The first is whose turn it is now, unless the chore sits with somebody
  // outside the rotation; then the first of the rotation is next.
  const next =
    task.assigneeId !== undefined && order[0] === task.assigneeId
      ? (order[1] ?? order[0])
      : order[0]
  const name = next === undefined ? undefined : people.get(next)?.name
  return name ? fmt(words.next, { name }) : words.off
}
