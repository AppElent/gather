/**
 * Groceries without signal on the phone (APP-1255, ADR-0057), while the app
 * runs: the one exception to Connected-only.
 *
 * Mounted inside the Group gate. While connected it keeps a copy of every
 * grocery list of the Current Group, with its rows and the Group's Recent, so
 * a list never opened this session still shows when the signal goes. Without
 * signal, the tasks store reads that copy where Convex has nothing, and sends
 * check, uncheck, put back and add here instead of to Convex: into an ordered
 * outbox kept on the phone, which survives a restart. Once Convex is back the
 * outbox is sent in order (`grocery-replay.ts`); a change the server refused
 * is reported, never dropped silently.
 *
 * The copy and the outbox are the signed-in account's own and go on sign-out
 * (`grocery-offline-store.ts`). Each change names its Group, and the server
 * applies it in that Group only, so a Group switch never moves a change.
 */
import { useAuth } from '@clerk/expo'
import { todayIn } from '@gather/core/civil-date'
import { useConvexAuth, useConvexConnectionState, useMutation } from 'convex/react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { api, type Id } from '../../../convex/api'
import { readDurable, writeDurable } from '../../../convex/lastKnown'
import { useLiveQueries, useLiveQuery } from '../../../convex/queries'
import { useGroup } from '../../../group/GroupProvider'
import { newSaveKey } from '../../../ui/composer-drafts'
import {
  type DroppedChange,
  GroceryOfflineContext,
  type GroceryOfflineValue,
  type NewChange,
} from './grocery-offline-context'
import {
  type CopiedTaskRow,
  type GroceryCopy,
  readCopy,
  readOutbox,
  saveCopy,
  writeOutbox,
} from './grocery-offline-store'
import { type OutboxChange, withChange } from './grocery-outbox'
import { replayOutbox } from './grocery-replay'

/** How long a run waits before sending a change again after a failure. */
export const RETRY_MS = 5000
/** How long the copy waits for the rows to settle before it is saved. */
export const SAVE_DELAY_MS = 1500
const DROPPED = 'grocery-dropped'

export function GroceryOfflineProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth()
  const account = userId ?? null
  const { group } = useGroup()
  const { isAuthenticated } = useConvexAuth()
  const { isWebSocketConnected } = useConvexConnectionState()
  const connected = isAuthenticated && isWebSocketConnected

  // Read after the query cache confirmed the account (a layout effect above),
  // which a render or a child's layout effect would come before.
  const [changes, setChangesState] = useState<readonly OutboxChange[]>([])
  const [dropped, setDroppedState] = useState<readonly DroppedChange[]>([])
  const changesRef = useRef<readonly OutboxChange[]>([])
  useEffect(() => {
    if (!account) return
    changesRef.current = readOutbox(account)
    setChangesState(changesRef.current)
    const saved = readDurable(account, DROPPED)
    setDroppedState(Array.isArray(saved) ? (saved as DroppedChange[]) : [])
  }, [account])

  const setChanges = useCallback(
    (next: readonly OutboxChange[]) => {
      changesRef.current = next
      if (account) writeOutbox(account, next)
      setChangesState(next)
    },
    [account],
  )
  const setDropped = useCallback(
    (update: (current: readonly DroppedChange[]) => readonly DroppedChange[]) => {
      setDroppedState((current) => {
        const next = update(current)
        if (account) writeDurable(account, DROPPED, next)
        return next
      })
    },
    [account],
  )

  const { copy, readFor } = useGroceryCopy(
    account,
    group.slug,
    group.name,
    group.timeZone,
    connected,
  )

  const apply = useMutation(api.groceryChanges.apply)
  const running = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const waiting = changes.length > 0
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` starts a run again after a failure
  useEffect(() => {
    if (!connected || !waiting || running.current) return
    running.current = true
    let retry: ReturnType<typeof setTimeout> | undefined
    void replayOutbox({
      read: () => changesRef.current,
      remove: (id) => setChanges(changesRef.current.filter((each) => each.id !== id)),
      apply: (each) =>
        apply({
          groupSlug: each.groupSlug,
          changeId: each.id,
          change: each.change as Parameters<typeof apply>[0]['change'],
          today: each.today,
        }),
      dropped: (each, reason) =>
        setDropped((current) => [
          ...current,
          { id: each.id, title: each.title, reason },
        ]),
    })
      .then((outcome) => {
        if (outcome === 'retry')
          retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS)
      })
      .finally(() => {
        running.current = false
      })
    return () => {
      if (retry) clearTimeout(retry)
    }
  }, [connected, waiting, attempt, apply, setChanges, setDropped])

  const enqueue = useCallback(
    (change: NewChange) => {
      const id = newSaveKey()
      setChanges(
        withChange(changesRef.current, {
          ...change,
          id,
          groupSlug: group.slug,
          today: todayIn(group.timeZone),
          at: Date.now(),
        }),
      )
      return id
    },
    [group.slug, group.timeZone, setChanges],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: `readFor` marks a new read of the `copy` ref
  const value = useMemo<GroceryOfflineValue>(
    () => ({
      connected,
      changes,
      copy: copy.current,
      dropped,
      dismissDropped: () => setDropped(() => []),
      enqueue,
    }),
    // `copy` is a ref: a new save does not re-render every list. The value is
    // read again when the connection changes, which is when it matters.
    [connected, changes, dropped, enqueue, setDropped, copy, readFor],
  )

  return <GroceryOfflineContext value={value}>{children}</GroceryOfflineContext>
}

/**
 * The Current Group's copy, kept up to date while connected: every local
 * grocery list with its rows, and Recent. A ref, saved a moment after the
 * rows settle.
 */
function useGroceryCopy(
  account: string | null,
  groupSlug: string,
  groupName: string,
  timeZone: string | undefined,
  connected: boolean,
) {
  const copy = useRef<GroceryCopy | undefined>(undefined)
  const [readFor, setReadFor] = useState<string | null>(null)
  const scope = account ? `${account}|${groupSlug}` : null
  useEffect(() => {
    if (!account) return
    copy.current = readCopy(account, groupSlug)
    setReadFor(`${account}|${groupSlug}`)
  }, [account, groupSlug])

  const lists = useLiveQuery(api.taskLists.list, { groupSlug })
  const grocery = useMemo(
    () => (lists ?? []).filter((list) => list.grocery && list.provider === 'local'),
    [lists],
  )
  const queries = useMemo(
    () =>
      Object.fromEntries(
        grocery.map((list) => [
          list._id,
          {
            query: api.tasks.listByList,
            args: { listId: list._id as Id<'taskLists'>, groupSlug },
          },
        ]),
      ),
    [grocery, groupSlug],
  )
  const rows = useLiveQueries(queries)
  const recent = useLiveQuery(api.tasks.recentGroceries, { groupSlug })

  // `useLiveQueries` answers a new object each render; Convex keeps each
  // result's identity while it is unchanged. The save waits on this count of
  // actual changes, so a re-render alone never restarts its delay.
  const seen = useRef<readonly unknown[]>([])
  const version = useRef(0)
  const answers = [lists, recent, ...grocery.map((list) => rows[list._id])]
  if (
    answers.length !== seen.current.length ||
    answers.some((answer, i) => answer !== seen.current[i])
  ) {
    seen.current = answers
    version.current += 1
  }
  const changed = version.current

  // biome-ignore lint/correctness/useExhaustiveDependencies: the answers are followed through `changed`
  useEffect(() => {
    if (!account || !connected || readFor !== scope) return
    if (lists === undefined || recent === undefined) return
    const all = grocery.map((list) => ({ list, rows: rows[list._id] }))
    if (all.some((each) => !Array.isArray(each.rows))) return
    const timer = setTimeout(() => {
      const next = {
        groupSlug,
        groupName,
        ...(timeZone ? { timeZone } : {}),
        savedAt: Date.now(),
        lists: all.map(({ list, rows: listRows }) => ({
          list,
          rows: listRows as CopiedTaskRow[],
        })),
        recent,
      }
      if (saveCopy(account, next)) copy.current = readCopy(account, groupSlug)
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [account, connected, readFor, scope, changed, groupSlug, groupName, timeZone])

  return { copy, readFor }
}
