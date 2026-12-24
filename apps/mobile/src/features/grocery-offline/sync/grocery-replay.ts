/**
 * Sending the outbox (APP-1255): oldest change first, one at a time, each
 * through `groceryChanges.apply`. A change is taken off the queue only once
 * the server answered for it, applied or dropped; a dropped one is reported.
 * A lost connection, or any answer that is not the server's, stops the run
 * with the change still first, to be sent again with the same id. A run whose
 * account or session has gone stops before its next send.
 */
import { ConvexError } from 'convex/values'

import type { OutboxChange } from './grocery-outbox'

/** Why the server did not apply a change; `failed` is any other refusal. */
export type DropReason =
  | 'removed'
  | 'list-gone'
  | 'not-a-member'
  | 'key-reused'
  | 'failed'

export type ApplyAnswer = { ok: true } | { ok: false; dropped: Exclude<DropReason, 'failed'> }

export type ReplayDeps = {
  /** False once the run's account or session is gone: nothing more is sent. */
  alive: () => boolean
  /** The queue as it is now: changes may be added while a run goes on. */
  read: () => readonly OutboxChange[]
  /** Marks a change sent, kept, before it goes (`OutboxChange.sent`). */
  sending: (id: string) => void
  /** Takes one change off the queue, by id. */
  remove: (id: string) => void
  apply: (change: OutboxChange) => Promise<ApplyAnswer>
  /** Records a refusal, kept, before the change leaves the queue. */
  dropped: (change: OutboxChange, reason: DropReason) => void
}

/** Thrown when the caller is not, or no longer, the change's account. */
const KEEP = new Set(['Not signed in', 'Wrong account'])

/** `done` when the queue is empty, `retry` when a change must be sent again. */
export async function replayOutbox(deps: ReplayDeps): Promise<'done' | 'retry'> {
  for (;;) {
    if (!deps.alive()) return 'done'
    const [first] = deps.read()
    if (!first) return 'done'
    if (!first.sent) deps.sending(first.id)
    let answer: ApplyAnswer
    try {
      answer = await deps.apply(first)
    } catch (error) {
      // Signed out on the server, or another account: keep everything for
      // when Convex knows this account again. Any other refusal it threw
      // will not change on a retry.
      if (error instanceof ConvexError && !KEEP.has(error.data as string)) {
        deps.dropped(first, 'failed')
        deps.remove(first.id)
        continue
      }
      return 'retry'
    }
    if (!answer.ok) deps.dropped(first, answer.dropped)
    deps.remove(first.id)
  }
}
