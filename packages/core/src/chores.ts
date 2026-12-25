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
