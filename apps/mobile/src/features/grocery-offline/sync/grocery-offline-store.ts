/**
 * Where Groceries' offline copy and outbox live on this phone (APP-1255,
 * ADR-0057): durable entries of the last-known store (`convex/lastKnown.ts`),
 * keyed per account, deleted on confirmed sign-out with the rest of the copy
 * (`clearLastKnown`) and when Convex confirms another account here.
 *
 * The copy holds every grocery list of one Group with its rows, and the
 * Group's Recent, as the server last sent them; one copy per Group, and a
 * pointer to the Group that was current. Every read failure is "no copy".
 */
import type { FunctionReturnType } from 'convex/server'

import type { api } from '../../../convex/api'
import {
  durableNames,
  readDurable,
  removeDurable,
  writeDurable,
} from '../../../convex/lastKnown'
import { type OutboxChange, type Settlement, settledRows } from './grocery-outbox'

export type CopiedListRow = FunctionReturnType<typeof api.taskLists.list>[number]
export type CopiedTaskRow = FunctionReturnType<typeof api.tasks.listByList>[number]
export type CopiedRecentRow = FunctionReturnType<
  typeof api.tasks.recentGroceries
>[number]

/** Bumped when the copy's shape changes; an older copy is no copy. */
const COPY_VERSION = 2
const OUTBOX_VERSION = 2

export type GroceryCopy = {
  v: typeof COPY_VERSION
  /** The Group's id, which a rename keeps; the slug is what queries take. */
  groupId: string
  groupSlug: string
  groupName: string
  timeZone?: string
  savedAt: number
  lists: { list: CopiedListRow; rows: CopiedTaskRow[] }[]
  recent: CopiedRecentRow[]
}

/** Checked rows kept per list: what the Checked row and Recent can show. */
export const CHECKED_ROWS_KEPT = 100

const COPY_PREFIX = 'grocery-copy|'
const copyName = (groupId: string) => `${COPY_PREFIX}${groupId}`
const CURRENT = 'grocery-current'
const OUTBOX = 'grocery-outbox'

/** A list's rows as kept: every open one, and the newest checked ones. */
export function keptRows(rows: readonly CopiedTaskRow[], checked = CHECKED_ROWS_KEPT) {
  const open = rows.filter((row) => !row.done)
  const done = rows
    .filter((row) => row.done)
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    .slice(0, checked)
  return [...open, ...done]
}

/**
 * Saves a Group's copy and marks it current. Too large with its checked rows,
 * it is saved with open rows only; `false` when not even that fits.
 */
export function saveCopy(account: string, copy: Omit<GroceryCopy, 'v'>): boolean {
  const saved = writeCopy(account, { ...copy, v: COPY_VERSION })
  if (saved) writeDurable(account, CURRENT, copy.groupId)
  return saved
}

/** Writes a Group's copy, with open rows only when it is too large otherwise. */
function writeCopy(account: string, copy: GroceryCopy): boolean {
  const full: GroceryCopy = {
    ...copy,
    lists: copy.lists.map(({ list, rows }) => ({ list, rows: keptRows(rows) })),
  }
  return (
    writeDurable(account, copyName(copy.groupId), full) ||
    writeDurable(account, copyName(copy.groupId), {
      ...full,
      recent: [],
      lists: full.lists.map(({ list, rows }) => ({ list, rows: keptRows(rows, 0) })),
    })
  )
}

/**
 * Writes a change the server applied into its Group's saved copy (APP-2177),
 * so a restart without signal shows what this session did, not the copy from
 * before it. The current-Group pointer and `savedAt` stay: the rows are still
 * the server's last copy, with this change on top. `false` when it could not
 * be written; a missing copy or list has nothing to change.
 */
export function settleInCopy(
  account: string,
  each: OutboxChange,
  settlement: Settlement,
): boolean {
  const copy = readCopy(account, each.groupId)
  if (!copy) return true
  let changed = false
  const lists = copy.lists.map((entry) => {
    if (entry.list._id !== each.listId) return entry
    const rows = settledRows(entry.rows, each, settlement)
    if (rows === entry.rows) return entry
    changed = true
    return { ...entry, rows: rows as CopiedTaskRow[] }
  })
  if (!changed) return true
  return writeCopy(account, { ...copy, lists })
}

function isCopy(value: unknown): value is GroceryCopy {
  if (typeof value !== 'object' || value === null) return false
  const copy = value as Partial<GroceryCopy>
  return (
    copy.v === COPY_VERSION &&
    typeof copy.groupId === 'string' &&
    typeof copy.groupSlug === 'string' &&
    Array.isArray(copy.lists) &&
    Array.isArray(copy.recent)
  )
}

/** A Group's copy, or the current Group's when none is named. */
export function readCopy(account: string, groupId?: string): GroceryCopy | undefined {
  const id = groupId ?? readDurable(account, CURRENT)
  if (typeof id !== 'string') return undefined
  const value = readDurable(account, copyName(id))
  return isCopy(value) && value.groupId === id ? value : undefined
}

/**
 * Drops every copy of a Group Convex says the account is no longer a Member
 * of (`groupIds` are the Groups it is in), and the pointer to one, so a
 * launch without signal never shows a Group the Member left or was removed
 * from.
 */
export function forgetCopiesOutside(account: string, groupIds: readonly string[]) {
  const kept = new Set(groupIds)
  for (const name of durableNames(account, COPY_PREFIX)) {
    if (!kept.has(name.slice(COPY_PREFIX.length))) removeDurable(account, name)
  }
  // By name too: a sweep that could not list the store still drops the
  // current copy, and the pointer goes only once its copy has.
  const current = readDurable(account, CURRENT)
  if (typeof current === 'string' && !kept.has(current) && removeDurable(account, copyName(current)))
    removeDurable(account, CURRENT)
}

function isChange(value: unknown): value is OutboxChange {
  if (typeof value !== 'object' || value === null) return false
  const change = value as Partial<OutboxChange>
  return (
    typeof change.id === 'string' &&
    typeof change.groupId === 'string' &&
    typeof change.listId === 'string' &&
    typeof change.change === 'object' &&
    change.change !== null
  )
}

/** The account's outbox, oldest first; empty on a miss. */
export function readOutbox(account: string): OutboxChange[] {
  const value = readDurable(account, OUTBOX) as
    | { v?: unknown; changes?: unknown }
    | undefined
  if (!value || value.v !== OUTBOX_VERSION || !Array.isArray(value.changes))
    return []
  return value.changes.filter(isChange)
}

/** Replaces the account's outbox; `false` when it could not be written. */
export function writeOutbox(account: string, changes: readonly OutboxChange[]) {
  if (changes.length === 0) return removeDurable(account, OUTBOX)
  return writeDurable(account, OUTBOX, { v: OUTBOX_VERSION, changes })
}
