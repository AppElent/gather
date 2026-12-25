/**
 * Groceries' outbox (APP-1255, ADR-0057): the check, uncheck, put back and
 * add a Member made on this phone without signal, in the order they were
 * made, until `groceryChanges.apply` has taken each one.
 *
 * Pure: what a new change does to the queue, what the queue does to a list's
 * rows, and what each change sends. Storage is `grocery-offline-store.ts`.
 */
import { groceryKey, parseGroceryLine } from '@gather/core/groceries'

/** A change as the server takes it (`convex/groceryChanges.ts`). */
export type GroceryChangeBody =
  | { kind: 'check'; taskId: string; withSubtasks?: true; occurrence?: string | null }
  | { kind: 'uncheck'; taskId: string }
  | { kind: 'putBack'; taskId: string; listId: string }
  | { kind: 'add'; listId: string; text: string }

/** One queued change, with what this phone needs to show and send it. */
export type OutboxChange = {
  /** Its change id: the server applies it once per id. */
  id: string
  /** The Group's id: a rename changes its slug, never this. */
  groupId: string
  /** The list it shows on: the item's own list, or where it is put or added. */
  listId: string
  /** The item's name, for the "not applied" notice. */
  title: string
  /** The phone's day when it was made, for a repeating item. */
  today: string
  at: number
  /** A put back's amount and aisle, shown until the server answers. */
  quantity?: number
  unit?: string
  category?: string
  change: GroceryChangeBody
  /**
   * Set before it is first sent, and kept: the server may have applied it
   * already, so a later change never cancels it out or folds into it.
   */
  sent?: true
  /** A check of a repeating item: the server moves it on rather than ticking it. */
  repeats?: true
}

/** The id of a row the outbox drew: an add or a put back still waiting. */
export const OFFLINE_ID_PREFIX = 'offline:'
export const isOfflineId = (id: string) => id.startsWith(OFFLINE_ID_PREFIX)

/** The longest add the server takes, as `groceryChanges.MAX_ADD_LENGTH`. */
export const MAX_ADD_LENGTH = 500

const sameItem = (a: OutboxChange, b: OutboxChange) =>
  'taskId' in a.change &&
  'taskId' in b.change &&
  a.change.taskId === b.change.taskId

/**
 * Whether the phone must refuse `next` without signal: unchecking a repeating
 * item whose check was sent already. The server may have moved that item on
 * to its next date, which an uncheck does not take back; that is Undo's, and
 * needs a connection.
 */
export function refusedOffline(changes: readonly OutboxChange[], next: OutboxChange): boolean {
  if (next.change.kind !== 'uncheck') return false
  const last = [...changes]
    .reverse()
    .find(
      (each) =>
        sameItem(each, next) &&
        (each.change.kind === 'check' || each.change.kind === 'uncheck'),
    )
  return last?.change.kind === 'check' && last.sent === true && last.repeats === true
}

/** Whether the row `rowId` was last checked, not unchecked, in the queue. */
function checkedSince(changes: readonly OutboxChange[], rowId: string) {
  const last = [...changes]
    .reverse()
    .find(
      (each) =>
        (each.change.kind === 'check' || each.change.kind === 'uncheck') &&
        each.change.taskId === rowId,
    )
  return last?.change.kind === 'check'
}

/**
 * The queue with `next` added. A check and the uncheck of the same item still
 * waiting cancel out (an Undo, or a tap back), so nothing is sent for either;
 * the same check twice, or the same put back twice, is one change. Only a
 * change not yet sent folds: one that was sent may have been applied, so the
 * next goes after it and the server applies both in order.
 */
export function withChange(
  changes: readonly OutboxChange[],
  next: OutboxChange,
): OutboxChange[] {
  const { kind } = next.change
  if (kind === 'check' || kind === 'uncheck') {
    const last = [...changes]
      .reverse()
      .find(
        (each) =>
          sameItem(each, next) &&
          (each.change.kind === 'check' || each.change.kind === 'uncheck'),
      )
    if (last && !last.sent) {
      if (last.change.kind === kind) return [...changes]
      return changes.filter((each) => each !== last)
    }
    if (last?.change.kind === kind) return [...changes]
  }
  if (kind === 'putBack') {
    // Twice only while the first copy is still open: one checked off since
    // may be put back again.
    const twice = changes.some(
      (each) =>
        each.change.kind === 'putBack' &&
        sameItem(each, next) &&
        each.listId === next.listId &&
        !checkedSince(changes, `${OFFLINE_ID_PREFIX}${each.id}`),
    )
    if (twice) return [...changes]
  }
  return [...changes, next]
}

/**
 * The queue without the change `id`, as an Undo of an add takes it back,
 * with the checks and unchecks of the row it drew (APP-2128). Unchanged when
 * it was sent already: the server may have it.
 */
export function withoutChange(changes: readonly OutboxChange[], id: string) {
  const change = changes.find((each) => each.id === id)
  if (!change || change.sent) return [...changes]
  const row = `${OFFLINE_ID_PREFIX}${id}`
  return changes.filter(
    (each) =>
      each.id !== id &&
      !(!each.sent && 'taskId' in each.change && each.change.taskId === row),
  )
}

/**
 * What the server answered for a change: applied, with the item it applied
 * to (an older server names none), or not applied.
 */
export type Settlement = { applied: true; taskId?: string } | { applied: false }

/**
 * The queue once the server answered for change `id` (APP-2128). The checks
 * and unchecks of the row it drew, `offline:<id>`, then name the item it
 * became, so they find it on the live list and the server never guesses.
 * Refused, they go with it: their row is gone. Applied with no item named,
 * they stay as they are, and the server's answer to them is reported.
 */
export function withSettled(
  changes: readonly OutboxChange[],
  id: string,
  settlement: Settlement,
): OutboxChange[] {
  const row = `${OFFLINE_ID_PREFIX}${id}`
  return changes.flatMap((each) => {
    if (each.id === id) return []
    if (!('taskId' in each.change) || each.change.taskId !== row) return [each]
    if (!settlement.applied) return []
    if (!settlement.taskId) return [each]
    return [{ ...each, change: { ...each.change, taskId: settlement.taskId } }]
  })
}

/**
 * `next` as the queue takes it: a check or uncheck of a row whose add was
 * answered names the item it became (`settled`, row id to task id), as Undo
 * of a waiting add checked off before it synced does. Null for a row whose
 * add was refused: there is nothing left to change.
 */
export function renamedChange(
  changes: readonly OutboxChange[],
  settled: ReadonlyMap<string, string>,
  next: OutboxChange,
): OutboxChange | null {
  const { change } = next
  if (change.kind !== 'check' && change.kind !== 'uncheck') return next
  if (!isOfflineId(change.taskId)) return next
  const id = change.taskId.slice(OFFLINE_ID_PREFIX.length)
  if (changes.some((each) => each.id === id)) return next
  const taskId = settled.get(change.taskId)
  return taskId ? { ...next, change: { ...change, taskId } } : null
}

/**
 * A list's saved rows once the server applied `each` (APP-2177), so a restart
 * without signal finds what this session showed: a check or uncheck applied,
 * and an add or put back as the open item the server answered with. Unchanged
 * for a refusal, an answer naming no item, and a check of a repeating item,
 * which the server moved on rather than ticked: the next copy from the server
 * tells.
 */
export function settledRows<R extends OverlayRow>(
  rows: readonly R[],
  each: OutboxChange,
  settlement: Settlement,
): readonly R[] {
  if (!settlement.applied) return rows
  const { change } = each
  if (change.kind === 'check' && each.repeats) return rows
  if (change.kind === 'add' || change.kind === 'putBack') {
    const { taskId } = settlement
    if (!taskId) return rows
    // The server answers with an item open on the list (`putBackOnto`): one
    // the copy has already is open now, though the copy may have it checked.
    const known = rows.find((row) => row._id === taskId)
    if (known) {
      if (!known.done) return rows
      return rows.map((one) => {
        if (one !== known) return one
        const { doneAt: _doneAt, ...open } = one
        return { ...open, done: false } as R
      })
    }
    // Drawn even when the copy has an open item of that name: the server
    // made a new one, so the copy's is checked by now (`putBackOnto`).
    const text = change.kind === 'add' ? change.text : each.title
    const added: OutboxChange = { ...each, change: { kind: 'add', listId: each.listId, text } }
    const row = `${OFFLINE_ID_PREFIX}${each.id}`
    return overlayRows(rows, each.listId, [added]).map((one) =>
      one._id === row ? { ...one, _id: taskId } : one,
    )
  }
  if (isOfflineId(change.taskId)) return rows
  return overlayRows(rows, each.listId, [each])
}

/** The queue with `id` marked as sent. */
export function markedSent(changes: readonly OutboxChange[], id: string) {
  return changes.map((each) =>
    each.id === id && !each.sent ? { ...each, sent: true as const } : each,
  )
}

/** The changes of one Group, in their order. */
export function changesOf(changes: readonly OutboxChange[], groupId: string) {
  return changes.filter((each) => each.groupId === groupId)
}

/** The fields of a task row the overlay reads and writes. */
export type OverlayRow = {
  _id: string
  listId: string
  title: string
  done: boolean
  order: number
  doneAt?: number
  category?: string
  quantity?: number
  unit?: string
  parentTaskId?: string
}

const keyOf = (title: string) => groceryKey(parseGroceryLine(title).name)

/**
 * A grocery list's rows as this phone shows them while changes wait: checks
 * and unchecks applied, and an add or a put back as a row of its own at the
 * end, with an `offline:` id, which a later check or uncheck names until the
 * server answers with the item it became (`withSettled`, APP-2128). A put
 * back of a name already open on the list adds nothing, as the server does. `rows` is untouched.
 */
export function overlayRows<R extends OverlayRow>(
  rows: readonly R[],
  listId: string,
  changes: readonly OutboxChange[],
): R[] {
  const mine = changes.filter((each) => each.listId === listId)
  if (mine.length === 0) return [...rows]
  let result = [...rows]
  let order = Math.max(0, ...rows.map((row) => row.order))
  for (const each of mine) {
    const { change } = each
    if (change.kind === 'check' || change.kind === 'uncheck') {
      const done = change.kind === 'check'
      // "Complete all" checks the open subtasks with their parent.
      const also = change.kind === 'check' && change.withSubtasks
      result = result.map((row) => {
        const mine =
          row._id === change.taskId || (also && row.parentTaskId === change.taskId)
        if (!mine || row.done === done) return row
        const next = { ...row, done }
        if (done) next.doneAt = each.at
        else delete next.doneAt
        return next
      })
      continue
    }
    if (change.kind === 'putBack') {
      const key = keyOf(each.title)
      if (result.some((row) => !row.done && keyOf(row.title) === key)) continue
    }
    order += 1
    result.push({
      _id: `${OFFLINE_ID_PREFIX}${each.id}`,
      listId,
      title: change.kind === 'add' ? change.text : each.title,
      done: false,
      order,
      ...(each.category ? { category: each.category } : {}),
      ...(each.quantity !== undefined ? { quantity: each.quantity } : {}),
      ...(each.unit ? { unit: each.unit } : {}),
    } as R)
  }
  return result
}
