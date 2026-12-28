/**
 * Chores (APP-1089): the Module built on task lists of kind `chores`, the way
 * Groceries is built on lists of kind `groceries`.
 *
 * What a chores list adds to a task list is **turns**: a repeating chore can
 * rotate between some of the Group's Members. Its `rotation` holds them in
 * order, and completing an occurrence gives the chore to the next of them
 * (`nextTurn`). Whose turn it is, is the task's ordinary assignee, so every
 * screen and client that shows an assignee shows the turn.
 *
 * No display strings live here (i18n standard).
 */
import { fmt } from './i18n'
import type { TaskListKind } from './taskLists'

/** The kind of list the Chores Module shows. */
export const CHORES_KIND = 'chores' as const satisfies TaskListKind

/** At most this many Members take turns on one chore. */
export const ROTATION_LIMIT = 12

/** Is this list one the Chores Module shows? */
export function isChoresList(list: { kind?: string | null }): boolean {
  return list.kind === CHORES_KIND
}

/**
 * A rotation as stored: each Member once, in the order given, at most
 * `ROTATION_LIMIT`. Empty means the chore does not rotate.
 */
export function normalizeRotation<T extends string>(
  rotation: readonly T[],
): T[] {
  return [...new Set(rotation)].slice(0, ROTATION_LIMIT)
}

/**
 * Whose turn a rotating chore is after an occurrence was completed.
 *
 * The turn passes on from whoever did the chore, so a Member who stepped in
 * for someone else is not given it again next time; a completer outside the
 * rotation (a Member who is not taking turns) passes it on from the assignee
 * instead. Members who left the Group (`isMember` false) are skipped. When
 * nobody in the rotation is a Member any more, the answer is undefined and
 * the chore keeps its assignee.
 */
export function nextTurn<T extends string>(
  rotation: readonly T[],
  {
    completedBy,
    assigneeId,
  }: { completedBy: T; assigneeId?: T | undefined },
  isMember: (id: T) => boolean,
): T | undefined {
  if (rotation.length === 0) return undefined
  const from = rotation.includes(completedBy)
    ? rotation.indexOf(completedBy)
    : assigneeId !== undefined && rotation.includes(assigneeId)
      ? rotation.indexOf(assigneeId)
      : -1
  for (let step = 1; step <= rotation.length; step++) {
    const candidate = rotation[(from + step) % rotation.length]
    if (candidate !== undefined && isMember(candidate)) return candidate
  }
  return undefined
}

/**
 * The Members of a rotation as a screen draws them, in turn order starting
 * with whose turn it is now: "Anna, then Ben, then Carla". Members who left
 * the Group are not drawn.
 */
export function rotationOrder<T extends string>(
  rotation: readonly T[],
  assigneeId: T | undefined,
  isMember: (id: T) => boolean,
): T[] {
  const members = rotation.filter(isMember)
  const start = assigneeId === undefined ? -1 : members.indexOf(assigneeId)
  if (start <= 0) return members
  return [...members.slice(start), ...members.slice(0, start)]
}

/**
 * Who takes the turn after the current one, as both apps' Turns row says it
 * (APP-2204): the Member after the assignee when the assignee is taking
 * turns, otherwise the first of the rotation, because that is who a
 * completion or a new rotation hands the chore to. Undefined when nobody in
 * the rotation is a Member any more.
 */
export function upcomingTurn<T extends string>(
  rotation: readonly T[],
  assigneeId: T | undefined,
  isMember: (id: T) => boolean,
): T | undefined {
  const order = rotationOrder(rotation, assigneeId, isMember)
  if (assigneeId !== undefined && order[0] === assigneeId)
    return order[1] ?? order[0]
  return order[0]
}

/**
 * What both apps' Turns row says (APP-2204): who takes the next turn, by
 * name, or Off without turns or with nobody left in them. The words come
 * from the caller's message tree.
 */
export function turnsValue(
  task: { rotation?: readonly string[]; assigneeId?: string },
  people: ReadonlyMap<string, { name: string }>,
  words: { off: string; next: string },
): string {
  const next = upcomingTurn(task.rotation ?? [], task.assigneeId, (id) =>
    people.has(id),
  )
  const name = next === undefined ? undefined : people.get(next)?.name
  return name ? fmt(words.next, { name }) : words.off
}

/**
 * How many days "who did what" looks back over, today included (APP-2204):
 * four weeks, so a weekly chore has come round four times.
 */
export const SHARE_PERIOD_DAYS = 28

/** One Member's share of a period: how many occurrences they completed. */
export interface ChoreShare<T extends string = string> {
  userId: T
  count: number
}

/**
 * Completions counted by who completed them, most first; equal counts keep
 * the order their first completion came in. Each completion counts once,
 * whatever turn it was.
 */
export function tallyShares<T extends string>(
  completedBy: readonly T[],
): ChoreShare<T>[] {
  const counts = new Map<T, number>()
  for (const id of completedBy) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts]
    .map(([userId, count]) => ({ userId, count }))
    .sort((a, b) => b.count - a.count)
}
