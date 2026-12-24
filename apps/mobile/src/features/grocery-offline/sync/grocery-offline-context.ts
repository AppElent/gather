/**
 * The offline state of Groceries (APP-1255, ADR-0057), as screens and the
 * tasks store read it. Kept apart from the provider so that reading it pulls
 * in nothing the provider needs (Clerk, the copy's subscriptions).
 */
import { createContext, use } from 'react'

import type { GroceryCopy } from './grocery-offline-store'
import type { GroceryChangeBody, OutboxChange } from './grocery-outbox'
import type { DropReason } from './grocery-replay'

/** A change the server did not apply, until the Member has seen it. */
export type DroppedChange = { id: string; title: string; reason: DropReason }

/** What a screen gives to queue a change; the rest is filled in here. */
export type NewChange = {
  listId: string
  title: string
  change: GroceryChangeBody
  quantity?: number
  unit?: string
  category?: string
  /** A check of a repeating item (`OutboxChange.repeats`). */
  repeats?: true
}

export type GroceryOfflineValue = {
  /** Convex is connected and knows the account: writes go straight there. */
  connected: boolean
  /**
   * Not connected for a moment already (`OFFLINE_BANNER_DELAY_MS`): what the
   * offline banner shows on, so a short reconnect never flashes it (APP-2128).
   */
  offline: boolean
  /** Every change still waiting, oldest first, of every Group. */
  changes: readonly OutboxChange[]
  /** The Current Group's copy, for reads Convex cannot answer. */
  copy: GroceryCopy | undefined
  dropped: readonly DroppedChange[]
  /** How many of `dropped` no grocery list has shown yet (APP-2128). */
  unseen: number
  dismissDropped: () => void
  /** The refusals were shown on a grocery list (APP-2128). */
  seeDropped: () => void
  /**
   * Queues a change of the Current Group; answers the `offline:` id of the row
   * it draws. Throws when the phone could not keep it.
   */
  enqueue: (change: NewChange) => string
  /** Takes back a queued add by its row id; false once it was sent. */
  cancel: (rowId: string) => boolean
  /**
   * The item each answered add or put back became, by its `offline:` row id
   * (APP-2128): a screen still showing that row follows it to the live one.
   */
  settled: ReadonlyMap<string, string>
}

const INERT: GroceryOfflineValue = {
  connected: true,
  offline: false,
  changes: [],
  copy: undefined,
  dropped: [],
  unseen: 0,
  dismissDropped: () => {},
  seeDropped: () => {},
  enqueue: () => {
    throw new Error('No GroceryOfflineProvider')
  },
  cancel: () => false,
  settled: new Map(),
}

export const GroceryOfflineContext = createContext<GroceryOfflineValue>(INERT)

/** The offline state of Groceries; inert (always connected) outside the provider. */
export function useGroceryOffline(): GroceryOfflineValue {
  return use(GroceryOfflineContext)
}
