/**
 * Sending the outbox (APP-1255): oldest change first, one at a time, each
 * through `groceryChanges.apply`. A change is taken off the queue only once
 * the server answered for it, applied or dropped; a dropped one is reported.
 * A lost connection, or any answer that is not the server's, stops the run
 * with the change still first, to be sent again with the same id. So does a
 * write the phone could not keep: a change goes only once it is marked sent,
 * and leaves only once its refusal is recorded. A run whose account or
 * session has gone writes nothing more, not even for an answer still out;
 * the next run sends that change again and its receipt answers.
 */
import { ConvexError } from 'convex/values'

import type { OutboxChange, Settlement } from './grocery-outbox'

/** Why the server did not apply a change; `failed` is any other refusal. */
export type DropReason =
  | 'removed'
  | 'list-gone'
  | 'not-a-member'
  | 'key-reused'
  | 'failed'

/**
 * `taskId`: the item an applied change applied to, or an add became; an
 * older server names none.
 */
export type ApplyAnswer =
  | { ok: true; taskId?: string }
  | { ok: false; dropped: Exclude<DropReason, 'failed'> }

export type ReplayDeps = {
  /** False once the run's account or session is gone: nothing more is sent. */
  alive: () => boolean
  /** The queue as it is now: changes may be added while a run goes on. */
  read: () => readonly OutboxChange[]
  /**
   * Marks a change sent, kept, before it goes (`OutboxChange.sent`); false
   * when it could not be kept.
   */
  sending: (id: string) => boolean
  /**
   * Takes one change off the queue, by id, with what the server answered
   * (`withSettled`); false when it could not.
   */
  remove: (id: string, settlement: Settlement) => boolean
  apply: (change: OutboxChange) => Promise<ApplyAnswer>
  /** Records a refusal, kept, before the change leaves the queue; false when not kept. */
  dropped: (change: OutboxChange, reason: DropReason) => boolean
}

const REFUSED: Settlement = { applied: false }

/** Thrown when the caller is not, or no longer, the change's account. */
const KEEP = new Set(['Not signed in', 'Wrong account'])

/** `done` when the queue is empty, `retry` when a change must be sent again. */
export async function replayOutbox(deps: ReplayDeps): Promise<'done' | 'retry'> {
  for (;;) {
    if (!deps.alive()) return 'done'
    const [first] = deps.read()
    if (!first) return 'done'
    if (!first.sent && !deps.sending(first.id)) return 'retry'
    let answer: ApplyAnswer
    try {
      answer = await deps.apply(first)
    } catch (error) {
      if (!deps.alive()) return 'done'
      // Signed out on the server, or another account: keep everything for
      // when Convex knows this account again. Any other refusal it threw
      // will not change on a retry.
      if (error instanceof ConvexError && !KEEP.has(error.data as string)) {
        if (!deps.dropped(first, 'failed') || !deps.remove(first.id, REFUSED)) return 'retry'
        continue
      }
      return 'retry'
    }
    if (!deps.alive()) return 'done'
    if (!answer.ok && !deps.dropped(first, answer.dropped)) return 'retry'
    const settlement: Settlement = answer.ok
      ? { applied: true, ...(answer.taskId ? { taskId: answer.taskId } : {}) }
      : REFUSED
    if (!deps.remove(first.id, settlement)) return 'retry'
  }
}
