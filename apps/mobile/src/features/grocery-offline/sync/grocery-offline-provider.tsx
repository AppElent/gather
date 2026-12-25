/**
 * Groceries without signal on the phone (APP-1255, ADR-0057), while the app
 * runs: the one exception to Connected-only.
 *
 * Two layers. `GroceryOutboxProvider` sits above the Group gate, inside the
 * session gate: the account's outbox and its sending, so a change still goes
 * (and a refusal is still recorded) when the account no longer has a Group.
 * `GroceryOfflineProvider` sits inside the Group gate. While connected it
 * keeps a copy of every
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
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { OFFLINE_BANNER_DELAY_MS, useLostFor } from '../../../availability/useLostFor'
import { api, type Id } from '../../../convex/api'
import { readDurable, removeDurable, writeDurable } from '../../../convex/lastKnown'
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
  forgetCopiesOutside,
  type GroceryCopy,
  readCopy,
  readOutbox,
  saveCopy,
  settleInCopy,
  writeOutbox,
} from './grocery-offline-store'
import {
  markedSent,
  OFFLINE_ID_PREFIX,
  type OutboxChange,
  refusedOffline,
  renamedChange,
  withChange,
  withoutChange,
  withSettled,
} from './grocery-outbox'
import { replayOutbox } from './grocery-replay'

/** How long a run waits before sending a change again after a failure. */
export const RETRY_MS = 5000
/** How long the copy waits for the rows to settle before it is saved. */
export const SAVE_DELAY_MS = 1500
const DROPPED = 'grocery-dropped'

/**
 * A refusal as kept on the phone. One dismissed while its change is still in
 * the outbox (its removal failed) stays, hidden, so a retry cannot report it
 * again. One `seen` was shown on a grocery list, so the notice over other
 * screens no longer shows it (APP-2128); the list still does until dismissed.
 */
type KeptDrop = DroppedChange & { dismissed?: true; seen?: true }

type Outbox = {
  account: string | null
  connected: boolean
  /** Not connected for `OFFLINE_BANNER_DELAY_MS` already. */
  offline: boolean
  changes: readonly OutboxChange[]
  dropped: readonly DroppedChange[]
  /** Refusals not yet shown on a grocery list: the notice elsewhere shows these. */
  unseen: readonly DroppedChange[]
  dismissDropped: () => void
  /** Marks every refusal shown as seen on a grocery list. */
  seeDropped: () => void
  /** Queues a change; throws when the phone could not keep it. */
  add: (change: OutboxChange) => void
  /** Takes back a change not yet sent; false when it was sent already. */
  cancel: (id: string) => boolean
  /** Rows of adds and put backs the server answered, by row id: the item each became. */
  settled: ReadonlyMap<string, string>
}

const OutboxContext = createContext<Outbox | null>(null)

/** Thrown for a change the outbox does not take without signal (`refusedOffline`). */
export class OfflineRefusedError extends Error {
  constructor() {
    super('This change needs a connection')
  }
}

/** Thrown when the outbox could not be written: the change is not kept. */
export class OutboxWriteError extends Error {
  constructor() {
    super('The change could not be kept on this phone')
  }
}

/**
 * The account's outbox, and its sending once Convex is back. Inside the
 * session gate, above the Group gate.
 */
export function GroceryOutboxProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth()
  const account = userId ?? null
  const { isAuthenticated } = useConvexAuth()
  const { isWebSocketConnected } = useConvexConnectionState()
  const connected = isAuthenticated && isWebSocketConnected
  const offline = useLostFor(connected, OFFLINE_BANNER_DELAY_MS)

  // Read after the query cache confirmed the account (a layout effect above),
  // which a render or a child's layout effect would come before.
  const [changes, setChangesState] = useState<readonly OutboxChange[]>([])
  const [kept, setDroppedState] = useState<readonly KeptDrop[]>([])
  const changesRef = useRef<readonly OutboxChange[]>([])
  const droppedRef = useRef<readonly KeptDrop[]>([])
  useEffect(() => {
    if (!account) return
    changesRef.current = readOutbox(account)
    setChangesState(changesRef.current)
    const saved = readDurable(account, DROPPED)
    droppedRef.current = Array.isArray(saved) ? (saved as KeptDrop[]) : []
    setDroppedState(droppedRef.current)
  }, [account])

  /** Writes first: what the screen shows is what a restart finds. */
  const setChanges = useCallback(
    (next: readonly OutboxChange[]) => {
      if (!account || !writeOutbox(account, next)) return false
      changesRef.current = next
      setChangesState(next)
      return true
    },
    [account],
  )
  const setDropped = useCallback(
    (next: readonly KeptDrop[]) => {
      if (!account) return false
      if (next.length === 0 ? !removeDurable(account, DROPPED) : !writeDurable(account, DROPPED, next))
        return false
      droppedRef.current = next
      setDroppedState(next)
      return true
    },
    [account],
  )

  // The Groups Convex says the account is in: a copy of any other goes.
  const groups = useLiveQuery(api.groups.myGroups, connected ? {} : 'skip')
  useEffect(() => {
    if (account && groups) forgetCopiesOutside(account, groups.map((each) => each._id))
  }, [account, groups])

  // This session's answered rows (`Outbox.settled`). A restart has none: by
  // then the saved copy holds the item each became (`settleInCopy`).
  const settledRef = useRef<ReadonlyMap<string, string>>(new Map())
  const [settled, setSettled] = useState<ReadonlyMap<string, string>>(settledRef.current)
  const apply = useMutation(api.groceryChanges.apply)
  const running = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const waiting = changes.length > 0
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` starts a run again after a failure
  useEffect(() => {
    if (!account || !connected || !waiting || running.current) return
    running.current = true
    let alive = true
    let retry: ReturnType<typeof setTimeout> | undefined
    void replayOutbox({
      alive: () => alive,
      read: () => changesRef.current,
      sending: (id) => setChanges(markedSent(changesRef.current, id)),
      remove: (id, settlement) => {
        const each = changesRef.current.find((change) => change.id === id)
        // Into the saved copy first: a restart without signal before the next
        // copy is saved shows this, not the row as it was (APP-2177). Removed
        // after, so a failed removal sends it again and settles it again. A
        // copy that cannot be written does not hold the queue: the copy only
        // shows, and the server's next copy has the change.
        if (each) settleInCopy(account, each, settlement)
        if (!setChanges(withSettled(changesRef.current, id, settlement))) return false
        // What a waiting row became, for an Undo or a trip still naming it.
        const drewRow = each?.change.kind === 'add' || each?.change.kind === 'putBack'
        if (settlement.applied && settlement.taskId && drewRow) {
          settledRef.current = new Map(settledRef.current).set(
            `${OFFLINE_ID_PREFIX}${id}`,
            settlement.taskId,
          )
          setSettled(settledRef.current)
        }
        return true
      },
      apply: (each) =>
        apply({
          groupId: each.groupId,
          account,
          changeId: each.id,
          change: each.change as Parameters<typeof apply>[0]['change'],
          today: each.today,
        }),
      // Once per change: a refusal recorded before a failed removal is not
      // reported twice when the change is sent again.
      dropped: (each, reason) =>
        droppedRef.current.some((known) => known.id === each.id) ||
        setDropped([...droppedRef.current, { id: each.id, title: each.title, reason }]),
    })
      .then((outcome) => {
        if (outcome === 'retry' && alive)
          retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS)
      })
      .finally(() => {
        running.current = false
        // Stopped by a change while a send was out: look again, so a
        // connection back meanwhile is not missed.
        if (!alive) setAttempt((n) => n + 1)
      })
    // The account or the connection changed: this run sends nothing more.
    return () => {
      alive = false
      if (retry) clearTimeout(retry)
    }
  }, [account, connected, waiting, attempt, apply, setChanges, setDropped])

  const dropped = useMemo(() => kept.filter((each) => !each.dismissed), [kept])
  const unseen = useMemo(() => dropped.filter((each) => !each.seen), [dropped])
  const seeDropped = useCallback(() => {
    if (!droppedRef.current.some((each) => !each.dismissed && !each.seen)) return
    void setDropped(
      droppedRef.current.map((each) =>
        each.dismissed || each.seen ? each : { ...each, seen: true as const },
      ),
    )
  }, [setDropped])
  const dismissDropped = useCallback(() => {
    const waiting = new Set(changesRef.current.map((each) => each.id))
    void setDropped(
      droppedRef.current
        .filter((each) => waiting.has(each.id))
        .map((each) => ({ ...each, dismissed: true as const })),
    )
  }, [setDropped])

  const add = useCallback(
    (change: OutboxChange) => {
      const next = renamedChange(changesRef.current, settledRef.current, change)
      // A row whose add was refused: nothing is left to change.
      if (!next) return
      if (refusedOffline(changesRef.current, next)) throw new OfflineRefusedError()
      if (!setChanges(withChange(changesRef.current, next)))
        throw new OutboxWriteError()
    },
    [setChanges],
  )
  const cancel = useCallback(
    (id: string) => {
      const next = withoutChange(changesRef.current, id)
      if (next.length === changesRef.current.length) return false
      return setChanges(next)
    },
    [setChanges],
  )

  const value = useMemo<Outbox>(
    () => ({
      account,
      connected,
      offline,
      changes,
      dropped,
      unseen,
      dismissDropped,
      seeDropped,
      add,
      cancel,
      settled,
    }),
    [
      account,
      connected,
      offline,
      changes,
      dropped,
      unseen,
      dismissDropped,
      seeDropped,
      add,
      cancel,
      settled,
    ],
  )
  return <OutboxContext value={value}>{children}</OutboxContext>
}

/**
 * The refusals no grocery list has shown yet, for the notice over every other
 * screen (APP-2128). Outside the provider: none.
 */
export function useDroppedElsewhere(): {
  unseen: readonly DroppedChange[]
  dismiss: () => void
} {
  const outbox = use(OutboxContext)
  return { unseen: outbox?.unseen ?? NO_DROPS, dismiss: outbox?.dismissDropped ?? noop }
}
const NO_DROPS: readonly DroppedChange[] = []
const noop = () => {}

/**
 * The Current Group's side: its copy, and changes queued in it. Inside the
 * Group gate, under `GroceryOutboxProvider`.
 */
export function GroceryOfflineProvider({ children }: { children: ReactNode }) {
  const outbox = use(OutboxContext)
  if (!outbox) throw new Error('GroceryOfflineProvider needs GroceryOutboxProvider')
  const {
    account,
    connected,
    offline,
    changes,
    dropped,
    unseen,
    dismissDropped,
    seeDropped,
    add,
    cancel,
    settled,
  } = outbox
  const { group } = useGroup()

  const { copy, readFor } = useGroceryCopy(
    account,
    group._id,
    group.slug,
    group.name,
    group.timeZone,
    connected,
  )

  const enqueue = useCallback(
    (change: NewChange) => {
      const id = newSaveKey()
      add({
        ...change,
        id,
        groupId: group._id,
        today: todayIn(group.timeZone),
        at: Date.now(),
      })
      return `${OFFLINE_ID_PREFIX}${id}`
    },
    [group._id, group.timeZone, add],
  )
  const takeBack = useCallback(
    (rowId: string) => cancel(rowId.slice(OFFLINE_ID_PREFIX.length)),
    [cancel],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: `readFor` marks a new read of the `copy` ref
  const value = useMemo<GroceryOfflineValue>(
    () => ({
      connected,
      offline,
      changes,
      copy: copy.current,
      dropped,
      unseen: unseen.length,
      dismissDropped,
      seeDropped,
      enqueue,
      cancel: takeBack,
      settled,
    }),
    // `copy` is a ref: a new save does not re-render every list. The value is
    // read again when the connection changes, which is when it matters.
    [
      connected,
      offline,
      changes,
      dropped,
      unseen,
      dismissDropped,
      seeDropped,
      enqueue,
      takeBack,
      settled,
      copy,
      readFor,
    ],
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
  groupId: string,
  groupSlug: string,
  groupName: string,
  timeZone: string | undefined,
  connected: boolean,
) {
  const copy = useRef<GroceryCopy | undefined>(undefined)
  const [readFor, setReadFor] = useState<string | null>(null)
  const scope = account ? `${account}|${groupId}` : null
  useEffect(() => {
    if (!account) return
    copy.current = readCopy(account, groupId)
    setReadFor(`${account}|${groupId}`)
  }, [account, groupId])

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
        groupId,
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
      if (saveCopy(account, next)) copy.current = readCopy(account, groupId)
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [account, connected, readFor, scope, changed, groupId, groupSlug, groupName, timeZone])

  return { copy, readFor }
}
