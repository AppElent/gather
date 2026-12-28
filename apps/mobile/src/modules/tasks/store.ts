/**
 * Tasks' one door to the backend: what a Group's lists hold, and every write.
 *
 * Local lists are Convex subscriptions, which the query cache already shares
 * between every screen that mounts them. A linked list is not: its tasks come
 * from Notion or Todoist through an action, so the last answer for each list is
 * kept here, once for the app, and fetched again only when someone asks
 * (ADR-0021: first open, then manual refresh). A failed fetch keeps the last
 * rows readable and says so through the list's `sync`. A write to one goes to
 * the provider first and changes these rows only once it was accepted
 * (`writeLinkedTask`, ADR-0020).
 */
import { todayIn } from '@gather/core/civil-date'
import {
  type GroceryAisle,
  type GroceryRetailer,
  type GroceryUnit,
  groceryAddFields,
  groceryLineText,
} from '@gather/core/groceries'
import {
  completeKey,
  connectionOf,
  type ExternalEntry,
  ensureExternalLists,
  externalSnapshot,
  type FetchTasks,
  type LinkedTaskWrite,
  moveLinkedToList,
  type SendWrite,
  subscribeExternal,
  syncExternalList,
  writeLinkedTask,
} from '@gather/core/linked-lists'
import {
  type ClockNow,
  isOverdue,
  nowIn,
  taskOverdue,
} from '@gather/core/task-dates'
import type {
  Assignable,
  TaskListColor,
  TaskListIcon,
  TaskListKind,
} from '@gather/core/task-lists'
import {
  indexModel,
  linkedHomeOf,
  listView,
  type SmartLists,
  smartModel,
  type TaskAddedVia,
  taskFromRow,
  toggled,
  toggledRows,
  withProgress,
} from '@gather/core/task-model'
import type { QuickAdd } from '@gather/core/task-quick-add'
import type { ReminderClock } from '@gather/core/task-reminders'
import { occurrenceOf, type TaskRepeat } from '@gather/core/task-repeat'
import { deviceTimeZone } from '@gather/core/time-zones'
import type { OptimisticLocalStore } from 'convex/browser'
import { useAction, useConvex, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { api, type Doc, type Id } from '../../convex/api'
import { useQueries, useQuery } from '../../convex/queries'
import { useGroceryOffline } from '../../features/grocery-offline/sync/grocery-offline-context'
import {
  changesOf,
  isOfflineId,
  type OutboxChange,
  overlayRows,
} from '../../features/grocery-offline/sync/grocery-outbox'
import { useGroup } from '../../group/GroupProvider'
import { newSaveKey } from '../../ui/composer-drafts'
import { type ComposedTask, parsedTask } from './composerDraft'
import type { ComposedGrocery } from './groceryDraft'
import type { ListDisplay, ListSync, Priority, Task, TaskList } from './types'

export {
  ensureExternalLists,
  externalEntry,
  externalSnapshot,
  LinkedWriteError,
  PROVIDER_WAIT_MS,
  syncExternalList,
  writeLinkedTask,
} from '@gather/core/linked-lists'
export {
  indexModel,
  type ListCount,
  linkedHomeOf,
  listFace,
  type SmartLists,
  smartModel,
  taskFromRow,
  withProgress,
} from '@gather/core/task-model'

type ListRow = FunctionReturnType<typeof api.taskLists.list>[number]

/**
 * The dynamic local-list subscriptions for one Group.
 *
 * `useQueries` owns subscription state, so its complete request object must be
 * stable between renders that do not change the Group or its local lists.
 */
export function localTaskQueries(
  lists: readonly Pick<Doc<'taskLists'>, '_id' | 'provider'>[],
  groupSlug: string,
) {
  return Object.fromEntries(
    lists
      .filter((list) => list.provider === 'local')
      .map((list) => [
        list._id,
        {
          query: api.tasks.listByList,
          args: { listId: list._id, groupSlug },
        },
      ]),
  )
}

/** Local rows and linked rows as one model: the only place the two meet. */
export function mergeTasks(
  lists: readonly ListRow[],
  local: Readonly<Record<string, unknown>>,
  linked: ReadonlyMap<string, ExternalEntry>,
): { lists: TaskList[]; tasks: Task[] } {
  const tasks: Task[] = []
  const views = lists.map((list): TaskList => {
    let sync: ListSync
    let entry: ExternalEntry | undefined
    if (list.provider === 'local') {
      const rows = local[list._id]
      // `useQueries` hands back the Error a failed subscription threw.
      sync = Array.isArray(rows)
        ? 'live'
        : rows instanceof Error
          ? 'failed'
          : 'loading'
      if (Array.isArray(rows)) {
        for (const row of rows as Doc<'tasks'>[]) tasks.push(taskFromRow(row))
      }
    } else {
      entry = linked.get(list._id)
      sync = entry?.sync ?? 'loading'
      tasks.push(...(entry?.tasks ?? []))
    }
    return listView(list, sync, entry)
  })
  return { lists: views, tasks: withProgress(tasks) }
}

export function taskSections<T extends { done: boolean }>(tasks: readonly T[]) {
  return {
    active: tasks.filter((task) => !task.done),
    completed: tasks.filter((task) => task.done),
  }
}

/**
 * Ticks a task in every cached list that holds it, before the server agrees.
 * An open repeating task is not ticked: it stays open on its next date, the
 * date the server will work out from the same rule (APP-303).
 */
export function toggleInPlace(
  store: OptimisticLocalStore,
  {
    taskId,
    today,
    withSubtasks,
  }: { taskId: Id<'tasks'>; today?: string; withSubtasks?: boolean },
) {
  for (const { args, value } of store.getAllQueries(api.tasks.listByList)) {
    const target = value?.find((task) => task._id === taskId)
    if (!value || !target) continue
    store.setQuery(
      api.tasks.listByList,
      args,
      toggledRows(value, taskId, today, withSubtasks),
    )
  }
  // A smart list holds open tasks only: a checked one leaves it at once, and
  // a repeating one stays with its next date (APP-301).
  for (const { args, value } of store.getAllQueries(api.tasks.smartLists)) {
    const target = value?.tasks.find((task) => task._id === taskId)
    if (!value || !target) continue
    // "Complete all" takes the parent's open subtasks off with it (APP-304).
    const closing = withSubtasks && !target.done && !target.repeat
    store.setQuery(api.tasks.smartLists, args, {
      ...value,
      tasks: value.tasks.flatMap((task) => {
        if (closing && task.parentTaskId === taskId) return []
        if (task._id !== taskId) return [task]
        const next = toggled(task, today)
        return next.done ? [] : [next]
      }),
    })
  }
}

/**
 * A linked task that just moved to another list (APP-821), for the screen in
 * front. Kept for a moment: the moved task's own screen leaves first, and the
 * one under it says it.
 */
export type MovedTask = {
  taskId: string
  undo: () => Promise<void>
} & (
  | { listName: string }
  /**
   * What to say instead of "Moved to {list}": a waiting grocery item put on
   * the list or no longer repeating from its own screen (APP-987), which
   * leaves it as a move does.
   */
  | { message: string }
)

const MOVED_KEPT_MS = 3000
let moved: { news: MovedTask; at: number; left: boolean } | null = null
const movedListeners = new Set<() => void>()

export function announceMove(news: MovedTask) {
  moved = { news, at: Date.now(), left: false }
  for (const listener of movedListeners) listener()
}

/** The move still to be told, unless the asking screen is that task's own. */
export function takeMove(aboutTaskId?: string): MovedTask | 'leave' | null {
  if (!moved || Date.now() - moved.at > MOVED_KEPT_MS) return null
  if (moved.news.taskId === aboutTaskId) {
    // Once: a screen that asks again must not leave the one under it too.
    if (moved.left) return null
    moved.left = true
    return 'leave'
  }
  const { news } = moved
  moved = null
  return news
}

export function onMoved(listener: () => void) {
  movedListeners.add(listener)
  return () => {
    movedListeners.delete(listener)
  }
}

/**
 * A repeating task that was just completed, for the screen that shows the
 * undo toast. Any row or menu can complete one, so the news goes through
 * here rather than up through every caller.
 */
export interface CompletedOccurrence {
  taskId: string
  title: string
  completionId: Id<'taskCompletions'>
  dueDate: string
}

const completionListeners = new Set<(done: CompletedOccurrence) => void>()

export function onOccurrenceCompleted(
  listener: (done: CompletedOccurrence) => void,
) {
  completionListeners.add(listener)
  return () => {
    completionListeners.delete(listener)
  }
}

export function announceCompletion(done: CompletedOccurrence) {
  for (const listener of completionListeners) listener(done)
}

const NO_LISTS: readonly ListRow[] = []

/**
 * The linked lists' last answers, and a way to ask for one again. A linked
 * list is fetched once when first seen (ADR-0021); a local list is never asked.
 */
function useLinkedLists(lists: readonly ListRow[]) {
  const { group } = useGroup()
  const linked = useSyncExternalStore(subscribeExternal, externalSnapshot)
  const getTasks = useAction(api.taskLists.getTasks)
  const fetchTasks = useCallback(
    (listId: string) =>
      getTasks({ listId: listId as Id<'taskLists'>, groupSlug: group.slug }),
    [getTasks, group.slug],
  )
  const linkedIds = lists
    .filter((list) => list.provider !== 'local')
    .map((list) => list._id)
    .join(',')
  useEffect(() => {
    if (linkedIds) ensureExternalLists(linkedIds.split(','), fetchTasks)
  }, [linkedIds, fetchTasks])
  const refresh = useCallback(
    (listId: string) => syncExternalList(listId, fetchTasks),
    [fetchTasks],
  )
  return { linked, refresh }
}

function useListsOf(lists: readonly ListRow[]) {
  const { group } = useGroup()
  const localQueries = useMemo(
    () => localTaskQueries(lists, group.slug),
    [lists, group.slug],
  )
  const live = useQueries(localQueries)
  const offline = useGroceryOffline()
  const local = withOfflineGroceries(lists, live, {
    rows: offline.connected ? undefined : offline.copy,
    changes: changesOf(offline.changes, group._id),
  })
  const { linked, refresh } = useLinkedLists(lists)
  const merged = mergeTasks(lists, local, linked)
  return { ...merged, tasks: markWaiting(merged.tasks), refresh }
}

/**
 * A local grocery list's rows as this phone shows them (APP-1255): Convex's
 * answer, or without signal the copy kept on the phone where Convex has none,
 * with the changes still in the outbox laid over either.
 */
export function withOfflineGroceries(
  lists: readonly Pick<ListRow, '_id' | 'provider' | 'grocery'>[],
  live: Readonly<Record<string, unknown>>,
  offline: {
    rows: { lists: { list: { _id: string }; rows: unknown[] }[] } | undefined
    changes: readonly OutboxChange[]
  },
): Readonly<Record<string, unknown>> {
  if (!offline.rows && offline.changes.length === 0) return live
  const result: Record<string, unknown> = { ...live }
  for (const list of lists) {
    if (list.provider !== 'local' || !list.grocery) continue
    let rows = live[list._id]
    if (!Array.isArray(rows))
      rows =
        offline.rows?.lists.find((each) => each.list._id === list._id)?.rows ?? rows
    if (Array.isArray(rows))
      result[list._id] = overlayRows(rows as Doc<'tasks'>[], list._id, offline.changes)
  }
  return result
}

/**
 * Whether a grocery write on `listId` goes into the outbox (APP-1255): every
 * one on a local grocery list without signal, and while the Group's outbox
 * drains. Which lists those are is Convex's answer, the last one it gave
 * while offline, or the copy's when Convex has none.
 */
export function goesToOutbox(
  listId: string,
  state: {
    connected: boolean
    draining: boolean
    groupId: string
    copy: { groupId: string; lists: { list: { _id: string } }[] } | undefined
    live: readonly { _id: string; provider: string; grocery: boolean }[] | undefined
  },
): boolean {
  if (state.connected && !state.draining) return false
  // Convex's own word on the list, also the last it gave before the signal
  // went, so a list newer than the copy still goes to the outbox.
  const live = state.live?.find((list) => list._id === listId)
  if (live) return live.grocery && live.provider === 'local'
  return (
    state.copy?.groupId === state.groupId &&
    state.copy.lists.some((each) => each.list._id === listId)
  )
}

/**
 * An outbox row is drawn as waiting to sync: it can be checked off (into the
 * outbox, APP-2128), but not opened, moved or edited until it syncs.
 */
function markWaiting(tasks: Task[]): Task[] {
  if (!tasks.some((task) => isOfflineId(task.id))) return tasks
  return tasks.map((task) =>
    isOfflineId(task.id) ? { ...task, pending: true, waitingToSync: true } : task,
  )
}

function everyMinute(onChange: () => void) {
  const timer = setInterval(onChange, 60_000)
  return () => clearInterval(timer)
}

/**
 * The Current Group's calendar day, moving on at its midnight while a screen
 * stays open (APP-991): a repeating grocery item waiting for today comes back
 * without anything else changing. Checked each minute; a screen re-renders
 * only when the day itself changes.
 */
export function useGroupToday(): string {
  const { group } = useGroup()
  const today = () => todayIn(group.timeZone)
  return useSyncExternalStore(everyMinute, today, today)
}

function never() {
  return () => {}
}

/**
 * Whether a task is late on the Group's clock. An all-day task is late from
 * the day after; a timed one due today turns late at its minute while it is
 * on screen (APP-1259), so only those rows watch the clock, and a row
 * re-renders only when it turns. `today` is the screen's `useGroupToday`.
 */
export function useTaskOverdue(
  task: { dueDate?: string; dueTime?: string } | undefined,
  today: string,
): boolean {
  const { group } = useGroup()
  const dueDate = task?.dueDate
  const dueTime = task?.dueTime
  const ticking = dueTime !== undefined && dueDate === today
  const read = () =>
    dueDate !== undefined &&
    (ticking
      ? taskOverdue({ dueDate, dueTime }, nowIn(group.timeZone))
      : isOverdue(dueDate, today))
  return useSyncExternalStore(ticking ? everyMinute : never, read, read)
}

/**
 * The Current Group's day and minute (APP-1259): a timed task turns late at
 * its minute while a screen stays open. Re-renders once a minute.
 */
export function useGroupClock(): ClockNow {
  const { group } = useGroup()
  const read = () => {
    const now = nowIn(group.timeZone)
    return `${now.today} ${now.time}`
  }
  const at = useSyncExternalStore(everyMinute, read, read)
  return useMemo(() => {
    const [today = '', time = ''] = at.split(' ')
    return { today, time }
  }, [at])
}

/**
 * The Current Group's lists as names and settings, without their tasks: no
 * task subscription and no provider fetch. `undefined` until Convex answers.
 */
export function useTaskLists(): readonly ListRow[] | undefined {
  const { group } = useGroup()
  const live = useQuery(api.taskLists.list, { groupSlug: group.slug })
  const { connected, copy } = useGroceryOffline()
  // Without signal, and nothing from Convex: the grocery lists kept on the
  // phone (APP-1255). Every other list waits for the connection.
  if (live !== undefined || connected || copy?.groupId !== group._id)
    return live
  return copy.lists.map((each) => each.list)
}

/**
 * Whom a linked list's tasks can be given to, from its last answer
 * (APP-875). Asks the provider for nothing.
 */
export function useAssignable(listId: string | undefined): Assignable | undefined {
  const linked = useSyncExternalStore(subscribeExternal, externalSnapshot)
  return listId ? linked.get(listId)?.assignable : undefined
}

/** Every list in the Current Group, and every task on them. */
export function useTaskState() {
  const today = useGroupToday()
  const lists = useTaskLists()
  const state = useListsOf(lists ?? NO_LISTS)
  return { today, ...state }
}

/**
 * Every local list in the Current Group, and every task on them, without
 * asking Notion or Todoist for anything: Home reads only what Convex already
 * holds (ADR-0021 keeps a provider fetch behind opening its list).
 */
export function useLocalTaskState() {
  const today = useGroupToday()
  const lists = useTaskLists()
  const local = useMemo(
    () => (lists ?? NO_LISTS).filter((list) => list.provider === 'local'),
    [lists],
  )
  const state = useListsOf(local)
  return { today, loaded: lists !== undefined, ...state }
}

/**
 * One list and its tasks in their order, without subscribing to the rest of
 * the Group's lists or asking any other provider.
 */
export function useTaskList(listId: string) {
  const today = useGroupToday()
  const lists = useTaskLists()
  const only = useMemo(
    () => (lists ?? NO_LISTS).filter((list) => list._id === listId),
    [lists, listId],
  )
  const state = useListsOf(only)
  return {
    today,
    list: state.lists[0],
    tasks: [...state.tasks].sort((a, b) => a.order - b.order),
    refresh: () => state.refresh(listId),
  }
}

/**
 * One task's list and its tasks (APP-565: the task's detail screen), without
 * subscribing to the rest of the Group's lists. A linked task is found in its
 * list's last answer; any other is placed by `tasks.listOf`. Only a task
 * neither knows (a linked one nobody has fetched yet, say from Recents) asks
 * the Group's linked lists, as opening them would. `task` stays the last row
 * seen while the server still places it, so moving it to another list does
 * not blank the screen while that list's rows arrive. One project can be linked
 * to two lists, so a linked task stays with `openedFrom`, the list it was
 * opened from (APP-799).
 */
export function useTaskOf(taskId: string, openedFrom?: string) {
  const { group } = useGroup()
  const today = useGroupToday()
  const lists = useTaskLists()
  const linked = useSyncExternalStore(subscribeExternal, externalSnapshot)
  const opened = lists?.find(
    (list) => list._id === openedFrom && list.provider !== 'local',
  )?._id
  const linkedHome = opened ?? linkedHomeOf(lists, linked, taskId)
  const localHome = useQuery(
    api.tasks.listOf,
    linkedHome ? 'skip' : { groupSlug: group.slug, taskId },
  )
  const home = linkedHome ?? localHome ?? undefined
  const unknown = !linkedHome && localHome === null
  const only = useMemo(() => {
    const all = lists ?? NO_LISTS
    if (home) return all.filter((list) => list._id === home)
    if (unknown) return all.filter((list) => list.provider !== 'local')
    return NO_LISTS
  }, [lists, home, unknown])
  const state = useListsOf(only)
  const found = state.tasks.find((task) => task.id === taskId)
  const last = useRef<Task | undefined>(undefined)
  if (found) last.current = found
  else if (!home || (opened && linked.get(opened)?.sync === 'synced')) {
    // Nothing holds it any more.
    last.current = undefined
  }
  return {
    today,
    lists: state.lists,
    tasks: state.tasks,
    task: found ?? last.current,
  }
}

/**
 * Every label typed in the Current Group (APP-565: the Labels sheet's
 * suggestions): one `tasks.labels` subscription for the local lists, and the
 * last fetched rows of its linked lists, without asking any provider.
 */
export function useGroupLabels(): readonly string[] {
  const { group } = useGroup()
  const lists = useTaskLists()
  const local = useQuery(api.tasks.labels, { groupSlug: group.slug })
  const linked = useSyncExternalStore(subscribeExternal, externalSnapshot)
  return useMemo(() => {
    const found = new Set(local ?? [])
    for (const list of lists ?? NO_LISTS) {
      if (list.provider === 'local') continue
      for (const task of linked.get(list._id)?.tasks ?? []) {
        for (const label of task.labels) found.add(label)
      }
    }
    return Array.from(found).sort()
  }, [local, lists, linked])
}

/**
 * The tasks of the given lists only (APP-313: the Grocery lists sheet's
 * counts). `lists` must be memoised by the caller, as `useQueries` needs.
 */
export function useTasksOf(lists: readonly ListRow[]) {
  const today = useGroupToday()
  const state = useListsOf(lists)
  return { today, ...state }
}

/**
 * The Tasks index's lists and counts: one Convex subscription for every local
 * list's counts, never a subscription to a list's rows. A linked list is
 * fetched from its provider once, as anywhere else (ADR-0021).
 */
export function useTaskIndex() {
  const { group } = useGroup()
  const lists = useTaskLists()
  // The day travels with the question, so a cached answer is asked again at
  // the Group's midnight (APP-991).
  const today = useGroupToday()
  const answer = useQuery(api.tasks.openCounts, {
    groupSlug: group.slug,
    today,
  })
  const { linked } = useLinkedLists(lists ?? NO_LISTS)
  return useMemo(
    () => indexModel(lists, answer, linked),
    [lists, answer, linked],
  )
}

/**
 * The Current Group's smart lists: one Convex subscription for every local
 * list's open rows, plus whatever the linked lists last answered.
 */
export function useSmartLists(): SmartLists {
  const { group } = useGroup()
  const today = useGroupToday()
  const lists = useTaskLists()
  const answer = useQuery(api.tasks.smartLists, {
    groupSlug: group.slug,
    today,
  })
  const linked = useSyncExternalStore(subscribeExternal, externalSnapshot)
  return useMemo(
    () => smartModel(lists, answer, linked, today),
    [lists, answer, linked, today],
  )
}

/** Every write Tasks makes, in the Current Group. */
/** How the note and reminder written after a composed task went. */
export interface ComposedDetails {
  notesFailed: boolean
  reminderFailed: boolean
  /** A reminder went in with this write: the moment to ask to notify. */
  reminderSet: boolean
  /** Writes again only what failed, onto the same task; none when all went in. */
  retry?: () => Promise<ComposedDetails>
}

/**
 * What a task's note and reminder writes came to, each on its own: a reminder
 * that went in is set even when the note failed, and what failed is what a
 * retry writes again.
 */
export function settledDetails(
  details: Pick<ComposedTask, 'notes' | 'reminder'>,
  notes: PromiseSettledResult<unknown>,
  reminder: PromiseSettledResult<unknown>,
): Omit<ComposedDetails, 'retry'> & {
  failed: Pick<ComposedTask, 'notes' | 'reminder'>
} {
  const failed = {
    notes: notes.status === 'rejected' ? details.notes : undefined,
    reminder: reminder.status === 'rejected' ? details.reminder : undefined,
  }
  return {
    notesFailed: failed.notes !== undefined,
    reminderFailed: failed.reminder !== undefined,
    reminderSet: details.reminder !== undefined && reminder.status === 'fulfilled',
    failed,
  }
}

/** A name on In stock; `created` is false for one the Group already had. */
export interface AddedStaple {
  id: Id<'groceryStaples'>
  created: boolean
}

/** A grocery item's whole amount; null is a part it does not have. */
export interface WholeAmount {
  quantity: number | null
  unit: GroceryUnit | null
}

/** What an item's own writes after its add came to. */
export interface GroceryDetails {
  /** The staple it is now, and whether this add made it. */
  staple?: AddedStaple
  /** Writes again only what failed; none when all went in. */
  retry?: () => Promise<GroceryDetails>
}

/** A task as a write names it: a linked one by its own list. */
type TaskRef = Pick<Task, 'id'> & Partial<Pick<Task, 'listId' | 'linked'>>

/** A linked task's list. Two lists can show the same provider task. */
function linkedListOf(task: TaskRef) {
  return task.linked ? task.listId : undefined
}

export function useTaskActions() {
  const { group } = useGroup()
  const groupSlug = group.slug
  const offline = useGroceryOffline()
  /**
   * Without signal, a check, uncheck, put back or add on a local grocery list
   * goes into the outbox instead (APP-1255, ADR-0057); nothing else does. So
   * does one made while the Group's outbox still drains, so it cannot pass a
   * change made before it. Without signal the copy names the Current Group's
   * local grocery lists; with it, Convex does, so a list newer than the copy
   * cannot let a change pass the queue.
   */
  const draining = changesOf(offline.changes, group._id).length > 0
  const liveLists = useQuery(api.taskLists.list, { groupSlug })
  /**
   * A grocery write the outbox does not take (a pick adding to an open item,
   * a repeat brought forward), refused without signal rather than left in the
   * Convex client, where nothing counts it and a restart loses it.
   */
  const offlineRefused = () =>
    offline.connected
      ? undefined
      : Promise.reject(new Error('This change needs a connection'))
  const queued = (listId: string) =>
    goesToOutbox(listId, {
      connected: offline.connected,
      draining,
      groupId: group._id,
      copy: offline.copy,
      live: liveLists,
    })
  const add = useMutation(api.tasks.add)
  const toggle = useMutation(api.tasks.toggleDone).withOptimisticUpdate(
    toggleInPlace,
  )
  const update = useMutation(api.tasks.update)
  const addAmount = useMutation(api.tasks.addAmount)
  const bringForward = useMutation(api.tasks.bringForward)
  const addStapleRow = useMutation(api.groceryStaples.add)
  const removeStaple = useMutation(api.groceryStaples.remove)
  const remove = useMutation(api.tasks.remove)
  const moveToList = useMutation(api.tasks.moveToList)
  const reorder = useMutation(api.tasks.reorder)
  const updateDisplay = useMutation(api.taskLists.updateDisplay)
  const renameList = useMutation(api.taskLists.rename)
  const removeList = useMutation(api.taskLists.remove)
  const renameLabel = useMutation(api.tasks.renameLabel)
  const removeLabel = useMutation(api.tasks.removeLabel)
  const createList = useMutation(api.taskLists.create)
  const setAppearance = useMutation(api.taskLists.setAppearance)
  const setDoneInList = useMutation(api.tasks.setDoneInList)
  const undoCompletion = useMutation(api.tasks.undoCompletion)
  const clearChecked = useMutation(api.taskLists.clearCheckedUndoable)
  const restoreCheckedCleared = useMutation(api.taskLists.restoreCheckedCleared)
  const setAisleOrder = useMutation(api.taskLists.setAisleOrder)
  const setRetailer = useMutation(api.taskLists.setRetailer)
  const putBack = useMutation(api.tasks.putBack)
  const putBackChecked = useMutation(api.tasks.putBackChecked)
  const removePutBack = useMutation(api.tasks.removePutBack)
  const setSuggestions = useMutation(api.taskLists.setSuggestions)
  const hideSuggestion = useMutation(api.taskLists.hideSuggestion)
  const unhideSuggestion = useMutation(api.taskLists.unhideSuggestion)
  const unhideAllSuggestions = useMutation(api.taskLists.unhideAllSuggestions)
  const markSeen = useMutation(api.tasks.markAssignmentSeen)
  const reorderSubtasks = useMutation(api.tasks.reorderSubtasks)
  const setReminder = useMutation(api.tasks.setReminder)
  const setSection = useMutation(api.tasks.setSection)
  const addSection = useMutation(api.taskSections.add)
  const renameSection = useMutation(api.taskSections.rename)
  const reorderSections = useMutation(api.taskSections.reorder)
  const removeSection = useMutation(api.taskSections.remove)

  const getTasks = useAction(api.taskLists.getTasks)
  const sendWrite = useAction(api.taskLists.writeTask)
  const convex = useConvex()

  const send: SendWrite = (id, sent) =>
    sendWrite({
      listId: id as Id<'taskLists'>,
      groupSlug,
      write: sent as Parameters<typeof sendWrite>[0]['write'],
    })
  const fetchTasks: FetchTasks = (id) =>
    getTasks({ listId: id as Id<'taskLists'>, groupSlug })
  const write = (listId: string, change: LinkedTaskWrite) =>
    writeLinkedTask(listId, change, send, fetchTasks, connectionOf(convex))

  /** A linked task's fields in its provider, or a local one's in Convex. */
  const edit = (
    task: TaskRef,
    fields: {
      title?: string
      dueDate?: string | null
      /** `HH:MM`, or null for all-day again (APP-1259). */
      dueTime?: string | null
      priority?: Priority | null
      labels?: string[]
    },
  ): Promise<unknown> => {
    const listId = linkedListOf(task)
    return listId
      ? write(listId, { kind: 'update', taskId: task.id, ...fields })
      : patch(task.id, fields)
  }

  const patch = (
    id: string,
    fields: Omit<Parameters<typeof update>[0], 'taskId' | 'groupSlug'>,
  ) => update({ taskId: id as Id<'tasks'>, groupSlug, ...fields })

  /** The note and reminder `add` does not take, as writes of their own. */
  const composedDetails = async (
    taskId: string,
    details: Pick<ComposedTask, 'notes' | 'reminder'>,
  ): Promise<ComposedDetails> => {
    const [notes, reminder] = await Promise.allSettled([
      details.notes ? patch(taskId, { notes: details.notes }) : null,
      details.reminder
        ? setReminder({
            taskId: taskId as Id<'tasks'>,
            groupSlug,
            reminder: { ...details.reminder, timeZone: deviceTimeZone() },
          })
        : null,
    ])
    const { failed, ...outcome } = settledDetails(details, notes, reminder)
    return {
      ...outcome,
      retry:
        outcome.notesFailed || outcome.reminderFailed
          ? () => composedDetails(taskId, failed)
          : undefined,
    }
  }

  const addComposed = async (
    listId: string,
    task: ComposedTask,
    saveKey: string | undefined,
    sectionId?: string,
  ): Promise<{ taskId: string } & ComposedDetails> => {
    if (externalSnapshot().has(listId)) {
      // The composer offers only what the provider can hold (APP-448).
      const { taskId } = await write(listId, {
        kind: 'create',
        title: task.title,
        ...(saveKey ? { requestKey: saveKey } : {}),
        ...(task.dueDate ? { dueDate: task.dueDate } : {}),
        ...(task.dueDate && task.dueTime ? { dueTime: task.dueTime } : {}),
        ...(task.labels.length > 0 ? { labels: task.labels } : {}),
        ...(task.priority ? { priority: task.priority } : {}),
        // Set only where its provider can give it to that Member (APP-875).
        ...(task.assigneeId ? { assigneeId: task.assigneeId } : {}),
      })
      return {
        taskId: taskId ?? '',
        notesFailed: false,
        reminderFailed: false,
        reminderSet: false,
      }
    }
    const taskId = await add({
      listId: listId as Id<'taskLists'>,
      groupSlug,
      title: task.title,
      today: todayIn(group.timeZone),
      // The draft's own key: sent twice (a close and reopen mid-save, or a
      // retry after a lost answer), it still makes one task.
      ...(saveKey ? { idempotencyKey: saveKey } : {}),
      ...(task.dueDate ? { dueDate: task.dueDate } : {}),
      ...(task.dueDate && task.dueTime ? { dueTime: task.dueTime } : {}),
      ...(task.repeat ? { repeat: task.repeat } : {}),
      ...(task.assigneeId
        ? { assigneeId: task.assigneeId as Id<'users'> }
        : {}),
      ...(task.labels.length > 0 ? { labels: task.labels } : {}),
      ...(task.priority ? { priority: task.priority } : {}),
      ...(sectionId ? { sectionId } : {}),
    })
    // `add` takes no notes and no reminder: both are their own writes, so
    // an installed server from before the composer is all this needs.
    return { taskId, ...(await composedDetails(taskId, task)) }
  }

  const addStaple = async (name: string): Promise<AddedStaple> => {
    const answer = await addStapleRow({ groupSlug, name, report: true })
    // Always the report when asked for one; an id alone says nothing of who
    // made it, so it is not ours.
    return typeof answer === 'string' ? { id: answer, created: false } : answer
  }

  const groceryDetails = async (
    taskId: string,
    item: Pick<ComposedGrocery, 'title' | 'aisle' | 'note' | 'staple'>,
  ): Promise<GroceryDetails> => {
    const [aisle, note, staple] = await Promise.allSettled([
      item.aisle ? patch(taskId, { category: item.aisle }) : null,
      item.note ? patch(taskId, { notes: item.note }) : null,
      item.staple ? addStaple(item.title) : null,
    ])
    const failed = {
      title: item.title,
      aisle: aisle.status === 'rejected' ? item.aisle : undefined,
      note: note.status === 'rejected' ? item.note : undefined,
      staple: staple.status === 'rejected',
    }
    return {
      staple: staple.status === 'fulfilled' ? (staple.value ?? undefined) : undefined,
      retry:
        failed.aisle || failed.note || failed.staple
          ? () => groceryDetails(taskId, failed)
          : undefined,
    }
  }

  return {
    /**
     * A line onto a list. On a grocery list the amount is read off it first
     * ("2 pakken melk" is "melk", 2 pak), here rather than on the server, so
     * an installed app that sends only the line keeps it as typed (APP-309).
     * `sectionId` is the section the composer sits in (APP-357).
     */
    addTask: async (
      listId: string,
      title: string,
      grocery = false,
      sectionId?: string,
    ): Promise<string> =>
      grocery && queued(listId)
        ? offline.enqueue({
            listId,
            title,
            change: { kind: 'add', listId, text: title },
          })
        : add({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        ...(grocery ? groceryAddFields(title) : { title }),
        ...(sectionId ? { sectionId } : {}),
      }),
    /**
     * A quick-add line onto a list (APP-307): the title with what was
     * recognised in it as the task's fields. A time becomes the caller's
     * reminder, written once the task exists; if that write fails the task
     * stays, without it, and the answer says so.
     */
    addParsedTask: async (
      listId: string,
      parsed: QuickAdd,
      sectionId?: string,
    ): Promise<{ taskId: string; reminderFailed: boolean }> =>
      addComposed(listId, parsedTask(parsed), undefined, sectionId),
    /**
     * A task from the keyboard composer (APP-587), every detail it was given
     * at once. Notes and a reminder are written once the task exists; the
     * task stays if either fails, and the answer says which.
     */
    addComposedTask: (
      listId: string,
      task: ComposedTask,
      saveKey: string,
      sectionId?: string,
    ) => addComposed(listId, task, saveKey, sectionId),
    /**
     * Ticks a task, or completes a repeating one's open occurrence. The
     * phone's own day goes along, so "after done" counts from it.
     */
    toggleTask: async (
      task: TaskRef & Pick<Task, 'title'> & Partial<Pick<Task, 'done' | 'repeat' | 'dueDate' | 'round'>>,
      options: { withSubtasks?: boolean } = {},
    ) => {
      const linkedId = linkedListOf(task)
      if (
        !linkedId &&
        task.listId &&
        task.done !== undefined &&
        // A waiting add is checked off in the outbox too, after its add
        // (APP-2128): it has no server row yet.
        (queued(task.listId) || isOfflineId(task.id))
      ) {
        offline.enqueue({
          listId: task.listId,
          title: task.title,
          change: task.done
            ? { kind: 'uncheck', taskId: task.id }
            : {
                kind: 'check',
                taskId: task.id,
                ...(options.withSubtasks ? { withSubtasks: true as const } : {}),
                // The occurrence it ticks, so replay never ticks the next one.
                ...(task.repeat ? { occurrence: occurrenceOf(task) } : {}),
              },
          ...(!task.done && task.repeat ? { repeats: true as const } : {}),
        })
        return null
      }
      if (linkedId) {
        const row = externalSnapshot()
          .get(linkedId)
          ?.tasks.find((each) => each.id === task.id)
        await write(linkedId, {
          kind: 'setDone',
          taskId: task.id,
          done: !row?.done,
          ...(options.withSubtasks
            ? { withSubtasks: true, requestKey: completeKey(linkedId, task.id, newSaveKey) }
            : {}),
        })
        return null
      }
      const completion = await toggle({
        taskId: task.id as Id<'tasks'>,
        groupSlug,
        today: todayIn(group.timeZone),
        // Only "Complete all" sends it (APP-304).
        ...(options.withSubtasks ? { withSubtasks: true } : {}),
        // The occurrence it ticks, so a tick after another Member's
        // completion of it completes nothing twice (APP-2204).
        // Only a tick that completes: an uncheck names none.
        ...(task.repeat && !task.done ? { occurrence: occurrenceOf(task) } : {}),
      })
      if (completion) {
        announceCompletion({ taskId: task.id, title: task.title, ...completion })
      }
      return completion
    },
    /** Puts the previous date back and forgets the completion. */
    undoCompletion: (completionId: Id<'taskCompletions'>) =>
      undoCompletion({ completionId, groupSlug }),
    /**
     * The task's latest completion as the server has it, by whoever made it:
     * the one `undoCompletion` can take back. Null when it has none.
     */
    latestCompletion: async (taskId: string) => {
      const [latest] = await convex.query(api.tasks.completions, {
        taskId: taskId as Id<'tasks'>,
        groupSlug,
      })
      return latest?._id ?? null
    },
    /** A rule, or null for no repeat; the server anchors it on the date. */
    setRepeat: (id: string, repeat: TaskRepeat | null) =>
      patch(id, { repeat, today: todayIn(group.timeZone) }),
    renameTask: (task: TaskRef, title: string) => edit(task, { title }),
    /** No date clears the due time with it, on the server (APP-1259). */
    setDue: (task: TaskRef, value: string | undefined) =>
      edit(task, { dueDate: value ?? null }),
    /**
     * A due time, `HH:MM` on the Group's clock, or null for all-day again
     * (APP-1259). Only beside a due date; it sets no reminder.
     */
    setDueTime: (task: TaskRef, value: string | null) =>
      edit(task, { dueTime: value }),
    setPriority: (task: TaskRef, value: Priority | undefined) =>
      edit(task, { priority: value ?? null }),
    setLabels: (task: TaskRef, labels: string[]) => edit(task, { labels }),
    setNotes: (id: string, notes: string) => patch(id, { notes }),
    /**
     * An item added without signal and not yet sent leaves the outbox
     * (APP-1255). Once sent it is the server's and stays until it syncs, so
     * the delete fails, as it does when the outbox cannot be written.
     */
    deleteTask: async (id: string) => {
      if (isOfflineId(id)) {
        // Not taken back (sent already, or not written): Undo says it failed.
        if (!offline.cancel(id)) throw new Error('The item could not be taken back')
        return null
      }
      return await remove({ taskId: id as Id<'tasks'>, groupSlug })
    },
    /** A linked task deleted in its provider, subtasks too (APP-753). */
    deleteLinkedTask: (task: Pick<Task, 'id' | 'listId'>) =>
      write(task.listId, { kind: 'delete', taskId: task.id }),
    /** A linked task under another on its list, or out of it with null. */
    moveUnder: (task: Pick<Task, 'id' | 'listId'>, parentId: string | null) =>
      write(task.listId, { kind: 'move', taskId: task.id, parentId }),
    /** A linked task to a list of its own connection; answers the way back. */
    moveToLinkedList: (
      task: Pick<Task, 'id' | 'listId' | 'parentTaskId'>,
      listId: string,
    ) =>
      moveLinkedToList(task, listId, send, fetchTasks, connectionOf(convex)),
    moveTask: (id: string, listId: string) =>
      moveToList({
        taskId: id as Id<'tasks'>,
        groupSlug,
        listId: listId as Id<'taskLists'>,
      }),
    /**
     * The tasks in their new order; with `sectionIds`, each one's section
     * after the drag, by position (null is "No section", APP-357).
     */
    reorderTasks: (
      listId: string,
      ids: string[],
      sectionIds?: (string | null)[],
    ) =>
      reorder({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        ids: ids as Id<'tasks'>[],
        ...(sectionIds ? { sectionIds } : {}),
      }),
    /** Into a section of its own list, or out of every section with null. */
    setTaskSection: (id: string, sectionId: string | null) =>
      setSection({ taskId: id as Id<'tasks'>, groupSlug, sectionId }),
    addSection: (listId: string, name: string) =>
      addSection({ listId: listId as Id<'taskLists'>, groupSlug, name }),
    renameSection: (listId: string, sectionId: string, name: string) =>
      renameSection({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        sectionId,
        name,
      }),
    reorderSections: (listId: string, sectionIds: string[]) =>
      reorderSections({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        sectionIds,
      }),
    /** Its tasks stay on the list, under "No section". */
    deleteSection: (listId: string, sectionId: string) =>
      removeSection({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        sectionId,
      }),
    /** One option changes; the others keep the list's current value. */
    setListDisplay: (list: TaskList, change: Partial<ListDisplay>) =>
      updateDisplay({
        listId: list.id as Id<'taskLists'>,
        groupSlug,
        display: { ...list.display, ...change },
      }),
    renameList: (id: string, name: string) =>
      renameList({ listId: id as Id<'taskLists'>, groupSlug, name }),
    deleteList: (id: string) =>
      removeList({ listId: id as Id<'taskLists'>, groupSlug }),
    renameLabel: (from: string, to: string) =>
      renameLabel({ groupSlug, from, to }),
    removeLabel: (label: string) => removeLabel({ groupSlug, label }),
    /** A local list from the New list sheet, with its template's items. */
    createList: (fields: {
      name: string
      kind: TaskListKind
      icon: TaskListIcon
      color: TaskListColor
      /** The template's items in their sections, in the Group's words. */
      starterSections: { name: string; tasks: string[] }[]
      /** The store a grocery list is for (APP-1185). */
      retailer?: GroceryRetailer
      idempotencyKey: string
    }) =>
      // This build opens a grocery list by id (APP-313), so a new one leaves
      // the list installed phones open where it is.
      createList({
        groupSlug,
        provider: 'local',
        keepGroceryList: true,
        ...fields,
      }),
    setListAppearance: (
      id: string,
      face: { icon?: TaskListIcon; color?: TaskListColor },
    ) =>
      setAppearance({ listId: id as Id<'taskLists'>, groupSlug, ...face }),
    /** Every item on a list, or only `ids`, checked or unchecked at once. */
    setDoneInList: async (
      listId: string,
      done: boolean,
      ids?: string[],
      /** The items' names, for the outbox (APP-1255), in the order of `ids`. */
      titles?: string[],
    ) => {
      if (ids && (queued(listId) || ids.some(isOfflineId))) {
        ids.forEach((taskId, i) => {
          offline.enqueue({
            listId,
            title: titles?.[i] ?? '',
            change: { kind: done ? 'check' : 'uncheck', taskId },
          })
        })
        return ids
      }
      return await setDoneInList({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        done,
        taskIds: ids as Id<'tasks'>[] | undefined,
      })
    },
    setUrl: (id: string, url: string | null) => patch(id, { url }),
    setPrice: (id: string, priceCents: number | null) =>
      patch(id, { priceCents }),
    /**
     * A grocery item's amount and unit; null clears either (APP-309). Refused
     * as `amount-changed` when it is no longer `expected` (APP-671).
     */
    setAmount: (id: string, to: WholeAmount, expected: WholeAmount) =>
      patch(id, { ...to, expectedAmount: expected }),
    /** More of an item, on top of what it has then (APP-671). */
    addAmount: (id: string, more: { quantity?: number; unit?: GroceryUnit }) =>
      offlineRefused() ??
      addAmount({
        taskId: id as Id<'tasks'>,
        groupSlug,
        ...(more.quantity !== undefined ? { quantity: more.quantity } : {}),
        ...(more.unit !== undefined ? { unit: more.unit } : {}),
      }),
    /**
     * A repeating grocery item waiting for its next date, back on the list
     * today (APP-1000). Answers whether it moved.
     */
    bringForward: (id: string) =>
      offlineRefused() ?? bringForward({ taskId: id as Id<'tasks'>, groupSlug }),
    /**
     * A waiting grocery item's "Stop repeating" (APP-987): no rule and no
     * date, and checked, as it was before it waited. One write, so its undo
     * and the offline queue are one step too.
     */
    stopRepeating: (id: string) =>
      patch(id, { repeat: null, done: true, dueDate: null }),
    /**
     * A grocery item waiting again as it did (APP-987): the undo of Put on
     * the list now and of Stop repeating. The rule goes back as it was, so a
     * moved date does not re-anchor it (a monthly rule on the 31st waiting on
     * the 30th keeps the 31st).
     */
    waitAgain: (
      id: string,
      was: { dueDate: string; repeat: TaskRepeat; reopen?: boolean },
    ) =>
      patch(id, {
        dueDate: was.dueDate,
        repeat: was.repeat,
        today: todayIn(group.timeZone),
        ...(was.reopen ? { done: false } : {}),
      }),
    /** A reminder for the caller at this wall clock, or none (APP-305). */
    setReminder: (id: string, clock: ReminderClock | null) =>
      setReminder({ taskId: id as Id<'tasks'>, groupSlug, reminder: clock }),
    /** The aisle a Member chose; the Group keeps it for the name. */
    setAisle: (id: string, category: GroceryAisle) => patch(id, { category }),
    /**
     * "Clear checked" on a grocery list (APP-310). Answers the moment it
     * cleared and the one it replaced; the undo passes both back, so it puts
     * back only this clear, never one another Member made since (APP-403).
     */
    // Not while checks made without signal are still on their way to this
    // list (APP-1255): the clear would stamp the trip before they land, and
    // they would come back as Checked.
    clearChecked: async (listId: string) => {
      if (offline.changes.some((each) => each.listId === listId))
        throw new Error('Checks are still on their way')
      return await clearChecked({ listId: listId as Id<'taskLists'>, groupSlug })
    },
    restoreCheckedCleared: (
      listId: string,
      cleared: { clearedAt: number; previous: number | null },
    ) =>
      restoreCheckedCleared({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        checkedClearedAt: cleared.previous,
        clearedAt: cleared.clearedAt,
      }),
    /**
     * A grocery list's aisle order, the way its store is walked (APP-313);
     * null restores the default walking order.
     */
    setAisleOrder: (listId: string, order: readonly GroceryAisle[] | null) =>
      setAisleOrder({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        order: order ? [...order] : null,
      }),
    /** The store a grocery list is for (APP-1185); null for none. */
    setRetailer: (listId: string, retailer: GroceryRetailer | null) =>
      setRetailer({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        retailer,
      }),
    /** A Recent item back onto a grocery list, with its amount and aisle. */
    putBack: async (
      taskId: string,
      listId: string,
      /** What the outbox shows until the server answers (APP-1255). */
      item?: {
        title: string
        quantity?: number
        unit?: string
        category?: string
      },
    ): Promise<string> =>
      item && queued(listId)
        ? offline.enqueue({
            listId,
            title: item.title,
            ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
            ...(item.unit ? { unit: item.unit } : {}),
            ...(item.category ? { category: item.category } : {}),
            change: { kind: 'putBack', taskId, listId },
          })
        : await putBack({
            taskId: taskId as Id<'tasks'>,
            listId: listId as Id<'taskLists'>,
            groupSlug,
          }),
    /**
     * A grocery list's "Put back all" (APP-427): open copies of its checked
     * items, which stay in the history. Answers the copies, for the undo.
     */
    putBackChecked: (listId: string, taskIds: string[]) =>
      putBackChecked({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        taskIds: taskIds as Id<'tasks'>[],
      }),
    /** The undo of `putBackChecked`: its copies still open leave the list. */
    removePutBack: (listId: string, taskIds: string[]) =>
      removePutBack({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        taskIds: taskIds as Id<'tasks'>[],
      }),
    /**
     * A grocery item with a known amount onto a grocery list: a suggestion or
     * an autocomplete row (APP-311). The server picks its aisle as for any
     * typed line. One from Maybe needed says so (APP-569).
     */
    // Async, so a refused enqueue rejects rather than throws (the suggestion
    // row restores itself on a rejection).
    addGrocery: async (
      listId: string,
      item: {
        title: string
        quantity?: number
        unit?: GroceryUnit
        addedVia?: TaskAddedVia
      },
    ): Promise<string> =>
      queued(listId)
        ? offline.enqueue({
            listId,
            title: item.title,
            change: {
              kind: 'add',
              listId,
              text: groceryLineText(item.title, item.quantity, item.unit),
            },
          })
        : add({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        title: item.title,
        ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
        ...(item.unit !== undefined ? { unit: item.unit } : {}),
        ...(item.addedVia ? { addedVia: item.addedVia } : {}),
      }),
    /**
     * An item from the grocery composer (APP-664). The draft's own key goes
     * along, so it is one item however often it is sent. `tasks.add` takes
     * none of the details: each is its own write once the item is there, and
     * `retry` writes only those that failed.
     */
    addComposedGrocery: async (
      listId: string,
      item: ComposedGrocery,
      saveKey: string,
    ): Promise<{ taskId: string } & GroceryDetails> => {
      if (queued(listId)) {
        // Without signal only the line goes into the outbox, as typed; the
        // server reads its amount and aisle on sync (APP-1255). A note, an
        // aisle, a staple or a repeat needs the connection: refused, so the
        // composer keeps the draft and offers Try again, never drops them.
        if (item.aisle || item.repeat || item.note?.trim() || item.staple)
          throw new Error('Grocery details need a connection')
        const taskId = offline.enqueue({
          listId,
          title: item.title,
          change: {
            kind: 'add',
            listId,
            text: groceryLineText(item.title, item.quantity, item.unit),
          },
        })
        return { taskId, staple: undefined, retry: undefined }
      }
      const today = todayIn(group.timeZone)
      const taskId = await add({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        title: item.title,
        idempotencyKey: saveKey,
        ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
        ...(item.unit !== undefined ? { unit: item.unit } : {}),
        // A typed repeat (APP-993): on the list today, back on its schedule.
        ...(item.repeat ? { repeat: item.repeat, dueDate: today, today } : {}),
      })
      return { taskId, ...(await groceryDetails(taskId, item)) }
    },
    /** A name onto In stock, or the staple it already is (APP-314). */
    addStaple,
    /**
     * The undo of `addStaple`: one marked running low, or added by another
     * Member, since stays.
     */
    undoStaple: (id: Id<'groceryStaples'>) =>
      removeStaple({ groupSlug, id, unlessLow: true }),
    /** A grocery list's "Maybe needed" strip on or off (APP-311). */
    setSuggestions: (listId: string, on: boolean) =>
      setSuggestions({ listId: listId as Id<'taskLists'>, groupSlug, on }),
    /** A name off a grocery list's suggestions for good, and its undo. */
    hideSuggestion: (listId: string, title: string) =>
      hideSuggestion({ listId: listId as Id<'taskLists'>, groupSlug, title }),
    unhideSuggestion: (listId: string, title: string) =>
      unhideSuggestion({ listId: listId as Id<'taskLists'>, groupSlug, title }),
    /** By the stored key, from the Hidden suggestions sheet (APP-568). */
    unhideSuggestionKey: (listId: string, key: string) =>
      unhideSuggestion({
        listId: listId as Id<'taskLists'>,
        groupSlug,
        title: key,
        key,
      }),
    /** Every hidden name back on the list's suggestions (APP-568). */
    unhideAllSuggestions: (listId: string) =>
      unhideAllSuggestions({ listId: listId as Id<'taskLists'>, groupSlug }),
    /** A step of a task, on its list and in its section (APP-304). */
    addSubtask: (
      parent: Pick<Task, 'id' | 'listId'>,
      title: string,
    ): Promise<unknown> =>
      externalSnapshot().has(parent.listId)
        ? write(parent.listId, { kind: 'create', title, parentId: parent.id })
        : add({
            listId: parent.listId as Id<'taskLists'>,
            groupSlug,
            title,
            parentTaskId: parent.id as Id<'tasks'>,
          }),
    /** A task's subtasks in their new order; every one, once. */
    reorderSubtasks: (parentId: string, ids: string[]) =>
      reorderSubtasks({
        taskId: parentId as Id<'tasks'>,
        groupSlug,
        ids: ids as Id<'tasks'>[],
      }),
    /** The Member responsible, or nobody (APP-302). */
    setAssignee: (task: TaskRef, userId: string | null): Promise<unknown> => {
      const assigneeId = userId as Id<'users'> | null
      const listId = linkedListOf(task)
      return listId
        ? write(listId, { kind: 'update', taskId: task.id, assigneeId })
        : patch(task.id, { assigneeId })
    },
    /** The assignee opened a task someone gave them: its notice is seen. */
    markAssignmentSeen: (id: string) =>
      markSeen({ taskId: id as Id<'tasks'>, groupSlug }),
  }
}

/**
 * The Current Group's Recent (APP-310): its grocery lists' checked items,
 * newest first, one per name, at most 100. `undefined` until Convex answers.
 */
export function useRecentGroceries() {
  const { group } = useGroup()
  const live = useQuery(api.tasks.recentGroceries, { groupSlug: group.slug })
  const { connected, copy } = useGroceryOffline()
  if (live !== undefined || connected || copy?.groupId !== group._id)
    return live
  return copy.recent
}

const HOUR_MS = 60 * 60_000

/** The start of the hour `now` falls in. */
export function hourOf(now: number): number {
  return now - (now % HOUR_MS)
}

/**
 * The start of the current hour, moving on at each hour while mounted: often
 * enough for a strip measured in days, rare enough that every phone of the
 * Group asks the server the same question within the hour.
 */
function useHourClock(): number {
  const [hour, setHour] = useState(() => hourOf(Date.now()))
  useEffect(() => {
    const timer = setTimeout(
      () => setHour(hourOf(Date.now())),
      hour + HOUR_MS - Date.now(),
    )
    return () => clearTimeout(timer)
  }, [hour])
  return hour
}

type GroceryHabits = FunctionReturnType<typeof api.tasks.groceryHabits>

/**
 * What the Current Group usually buys, for one grocery list (APP-311): its
 * habits, most bought first, for the composer, and the "Maybe needed"
 * suggestions, computed on the server from the hour it is, so the strip moves
 * on while the list stays open (APP-427). `undefined` until Convex first
 * answers for this list; on the hour, the last answer stays until the next.
 */
export function useGroceryHabits(listId: string): GroceryHabits | undefined {
  const { group } = useGroup()
  const now = useHourClock()
  const today = useGroupToday()
  const live = useQuery(api.tasks.groceryHabits, {
    groupSlug: group.slug,
    listId: listId as Id<'taskLists'>,
    now,
    today,
  })
  const last = useRef<{ key: string; value: GroceryHabits } | null>(null)
  const key = `${group.slug}:${listId}`
  if (live !== undefined) last.current = { key, value: live }
  return live ?? (last.current?.key === key ? last.current.value : undefined)
}
