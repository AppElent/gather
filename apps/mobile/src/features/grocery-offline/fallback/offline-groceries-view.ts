/**
 * What the gate's offline groceries draw for one list (APP-1255): the copy's
 * rows with the outbox laid over them, open items in aisle sections in the
 * list's own order, the Checked rows newest first, and Recent without the
 * names already open. A repeating item waiting for its next date stays off
 * the open items, as on the list itself. Pure; the screen is
 * `offline-groceries.tsx`.
 */
import { groceryKey, parseGroceryLine } from '@gather/core/groceries'
import { aisleSections, onShoppingList } from '@gather/core/grocery-list'

import type {
  CopiedListRow,
  CopiedRecentRow,
  CopiedTaskRow,
  GroceryCopy,
} from '../sync/grocery-offline-store'
import { changesOf, type OutboxChange, overlayRows } from '../sync/grocery-outbox'

/** Checked rows the fallback lists, newest first. */
export const CHECKED_SHOWN = 30

const keyOf = (title: string) => groceryKey(parseGroceryLine(title).name)

export type OfflineListView = {
  list: CopiedListRow
  sections: { aisle: string; rows: CopiedTaskRow[] }[]
  checked: CopiedTaskRow[]
  recent: CopiedRecentRow[]
  open: number
}

/** The copy's lists in the order Tasks draws them. */
export function offlineLists(copy: GroceryCopy): CopiedListRow[] {
  return copy.lists.map((each) => each.list).sort((a, b) => a.order - b.order)
}

export function offlineListView(
  copy: GroceryCopy,
  listId: string,
  changes: readonly OutboxChange[],
  /** The Group's calendar day, `YYYY-MM-DD`. */
  today: string,
): OfflineListView | undefined {
  const entry = copy.lists.find((each) => each.list._id === listId)
  if (!entry) return undefined
  const rows = overlayRows(
    // Subtasks stay with their parent, as on the list itself.
    entry.rows.filter((row) => !row.parentTaskId),
    listId,
    changesOf(changes, copy.groupId),
  ).sort((a, b) => a.order - b.order)
  const open = rows.filter((row) => onShoppingList(row, today))
  const openNames = new Set(open.map((row) => keyOf(row.title)))
  const checked = rows
    .filter((row) => row.done)
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    .slice(0, CHECKED_SHOWN)
  const seen = new Set<string>()
  const recent = copy.recent.filter((row) => {
    const key = keyOf(row.title)
    if (openNames.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return {
    list: entry.list,
    sections: aisleSections(open, entry.list.aisleOrder).map(
      ({ aisle, tasks }) => ({ aisle, rows: tasks }),
    ),
    checked,
    recent,
    open: open.length,
  }
}
