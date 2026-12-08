import { formatGroceryAmount } from '@gather/core/groceries'
import {
  repeatInSentence,
  waitingWhen,
  waitsToRepeat,
} from '@gather/core/grocery-list'
import type { TaskRepeat } from '@gather/core/task-repeat'
import { useMutation, useQuery } from 'convex/react'
import {
  ArrowRightLeft,
  PanelRightOpen,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Doc } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, useI18n } from '../../lib/i18n'
import { useDayIn } from '../../lib/useDayIn'
import { buttonClass } from '../app/buttons'
import { CompletedSection } from '../app/CompletedSection'
import { InsetList, InsetRow, SectionFooter } from '../app/InsetList'
import { RowMenu, type RowMenuAction } from '../app/RowMenu'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'

/** A grocery item as `tasks.listByList` answers it: with `everChecked`. */
export type WaitingTask = Doc<'tasks'> & { everChecked?: boolean }

/** The status line's words and what its Undo does. */
export interface WaitingNews {
  message: string
  undo: () => void
}

/**
 * What a waiting grocery item's two actions write (APP-987;
 * `designs/groceries/waiting-repeats_final.md`, states 4 and 5), and the
 * words and undo of the status line that follows. Undo passes the rule it
 * had, so a moved date never re-anchors it.
 */
export function useWaitingWrites(onError: (caught: unknown) => void) {
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const w = messages.tasks.grocery.waiting
  const today = useDayIn(group.timeZone)
  const bringForward = useMutation(api.tasks.bringForward)
  const update = useMutation(api.tasks.update)

  const waitAgain = (
    task: WaitingTask,
    was: { dueDate: string; repeat: TaskRepeat },
    reopen: boolean,
  ) =>
    void update({
      taskId: task._id,
      groupSlug: group.slug,
      dueDate: was.dueDate,
      repeat: was.repeat,
      today,
      ...(reopen ? { done: false } : {}),
    }).catch(onError)

  const waiting = (task: WaitingTask) =>
    task.repeat && task.dueDate && waitsToRepeat(task, today)
      ? { dueDate: task.dueDate, repeat: task.repeat }
      : null

  /** "Put on the list now": back on today's list. */
  const bringBack = async (task: WaitingTask): Promise<WaitingNews | null> => {
    const was = waiting(task)
    if (!was) return null
    try {
      if (!(await bringForward({ taskId: task._id, groupSlug: group.slug })))
        return null
    } catch (caught) {
      onError(caught)
      return null
    }
    return {
      message: fmt(w.broughtBack, { name: task.title }),
      undo: () => waitAgain(task, was, false),
    }
  }

  /** "Stop repeating": a plain checked item, in Checked and Recent. */
  const stop = async (task: WaitingTask): Promise<WaitingNews | null> => {
    const was = waiting(task)
    if (!was) return null
    try {
      await update({
        taskId: task._id,
        groupSlug: group.slug,
        repeat: null,
        done: true,
        dueDate: null,
      })
    } catch (caught) {
      onError(caught)
      return null
    }
    return {
      message: fmt(w.stopped, { name: task.title }),
      undo: () => waitAgain(task, was, true),
    }
  }

  return { bringBack, stop }
}

/**
 * "Coming back later" under Checked (APP-987, states 1 to 11): a grocery
 * list's repeating items that wait off the list for their next date,
 * collapsed on every open. A row has a repeat disc rather than a check box;
 * it opens the item, its plus puts it on today's list, and its menu offers
 * the rest. A list Gather may not write to keeps Open only.
 */
export function GroceryWaitingSection({
  tasks,
  today,
  writable,
  canMove,
  selectedId,
  onOpen,
  onMove,
  onDelete,
  onUndoable,
  onError,
}: {
  /** The list's waiting items, soonest first (`waitingItems`). */
  tasks: readonly WaitingTask[]
  today: string
  writable: boolean
  /** Whether another list takes the item. */
  canMove: boolean
  selectedId?: string
  onOpen: (task: WaitingTask) => void
  onMove: (task: WaitingTask) => void
  onDelete: (task: WaitingTask) => void
  onUndoable: (message: string, undo: () => void) => void
  onError: (caught: unknown) => void
}) {
  const { locale, messages } = useI18n()
  const g = messages.tasks.grocery
  const w = g.waiting
  const writes = useWaitingWrites(onError)

  const tell = (news: WaitingNews | null) => {
    if (news) onUndoable(news.message, news.undo)
  }

  return (
    <CompletedSection
      count={tasks.length}
      label={w.title}
      icon={<Repeat className="size-3.5" strokeWidth={2.6} />}
      testId="grocery-waiting"
    >
      <InsetList label={w.title}>
        {tasks.map((task) => {
          const when = task.dueDate
            ? waitingWhen(task.dueDate, today, locale, w)
            : ''
          const repeat = task.repeat
            ? repeatInSentence(task.repeat, messages.tasks.repeat.summary, locale)
            : ''
          const amount = formatGroceryAmount(
            task.quantity,
            task.unit,
            locale,
            g.units,
          )
          const open: RowMenuAction = {
            id: 'open',
            label: w.open,
            icon: <PanelRightOpen className="size-4" aria-hidden="true" />,
            onSelect: () => onOpen(task),
          }
          const actions: RowMenuAction[] = writable
            ? [
                open,
                {
                  id: 'bring-back',
                  label: w.bringBack,
                  icon: <Plus className="size-4" aria-hidden="true" />,
                  onSelect: () => void writes.bringBack(task).then(tell),
                },
                {
                  id: 'stop',
                  label: w.stop,
                  icon: <X className="size-4" aria-hidden="true" />,
                  onSelect: () => void writes.stop(task).then(tell),
                },
                ...(canMove
                  ? [
                      {
                        id: 'move',
                        label: g.web.moveToList,
                        icon: (
                          <ArrowRightLeft className="size-4" aria-hidden="true" />
                        ),
                        onSelect: () => onMove(task),
                      },
                    ]
                  : []),
                {
                  id: 'delete',
                  label: messages.common.actions.delete,
                  danger: true,
                  icon: <Trash2 className="size-4" aria-hidden="true" />,
                  onSelect: () => onDelete(task),
                },
              ]
            : [open]
          return (
            <InsetRow
              key={task._id}
              title={
                <span className="font-semibold text-[var(--ink)]">
                  {task.title}
                </span>
              }
              footnote={
                <span data-testid={`waiting-meta-${task._id}`}>
                  {fmt(w.meta, { when, repeat })}
                </span>
              }
              selected={selectedId === task._id}
              chevron={false}
              onClick={() => onOpen(task)}
              accessibleName={fmt(w.row, { name: task.title, when, repeat })}
              leading={
                <span
                  aria-hidden="true"
                  className="grid size-6 place-items-center rounded-[var(--radius-pill)] bg-[var(--surface-2)] text-[var(--muted)]"
                >
                  <Repeat className="size-3.5" strokeWidth={2.4} />
                </span>
              }
              trailing={
                amount || writable ? (
                  <span className="flex items-center gap-2">
                    {amount ? (
                      <span className="font-bold text-[var(--ink)] tabular-nums">
                        {amount}
                      </span>
                    ) : null}
                    {writable ? (
                      <button
                        type="button"
                        aria-label={fmt(w.bringBackItem, { name: task.title })}
                        title={w.bringBack}
                        onClick={() => void writes.bringBack(task).then(tell)}
                        className="relative z-[1] grid size-9 place-items-center rounded-[var(--radius-pill)] bg-[var(--kitchen-wash)] text-[var(--kitchen-text)] hover:brightness-95 pointer-coarse:size-[var(--size-control-min)]"
                        data-testid={`waiting-bring-back-${task._id}`}
                      >
                        <Plus className="size-4" strokeWidth={2.6} />
                      </button>
                    ) : null}
                  </span>
                ) : undefined
              }
              menu={<RowMenu item={task.title} alwaysVisible actions={actions} />}
            />
          )
        })}
      </InsetList>
      <SectionFooter>{w.footnote}</SectionFooter>
    </CompletedSection>
  )
}

/**
 * A waiting grocery item's card at the top of its editor (APP-987, state 6):
 * when it comes back, how it repeats and who checked it last, and the two
 * actions. The web has no repeat field, so this is where it stops repeating.
 * After either one the card gives way to a status line with Undo.
 */
export function GroceryWaitingCard({
  task,
  groupSlug,
  writable,
}: {
  task: WaitingTask
  groupSlug: string
  writable: boolean
}) {
  const group = useRequiredCurrentGroup()
  const { locale, messages } = useI18n()
  const w = messages.tasks.grocery.waiting
  const today = useDayIn(group.timeZone)
  const errorText = useErrorMessage()
  const [error, setError] = useState<string | null>(null)
  const [news, setNews] = useState<WaitingNews | null>(null)
  const writes = useWaitingWrites((caught) =>
    setError(errorText(caught, messages.common.errors.didNotWork)),
  )
  const waits = waitsToRepeat(task, today)
  const completions = useQuery(
    api.tasks.completions,
    waits ? { taskId: task._id, groupSlug } : 'skip',
  )

  useEffect(() => {
    if (!news) return
    const timer = setTimeout(() => setNews(null), 8000)
    return () => clearTimeout(timer)
  }, [news])

  if (news)
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] bg-[var(--surface-2)] px-4 py-2.5 text-subhead text-[var(--ink)]"
      >
        <span>{news.message}</span>
        <button
          type="button"
          onClick={() => {
            setNews(null)
            news.undo()
          }}
          className={buttonClass.small}
        >
          {messages.tasks.grocery.undo}
        </button>
      </div>
    )
  if (!waits || !task.dueDate) return null

  const repeat = task.repeat
    ? fmt(w.repeats, {
        repeat: repeatInSentence(
          task.repeat,
          messages.tasks.repeat.summary,
          locale,
        ),
      })
    : ''
  // Left out when nobody is known: a Member who left reads as null.
  const last = completions?.[0]
  const checked = last?.byName
    ? fmt(w.checkedBy, {
        name: last.byName,
        date: new Date(last.completedAt).toLocaleDateString(locale, {
          weekday: 'short',
          day: 'numeric',
          month: 'long',
          timeZone: group.timeZone,
        }),
      })
    : ''
  const act = (run: (task: WaitingTask) => Promise<WaitingNews | null>) => {
    setError(null)
    void run(task).then((next) => {
      if (next) setNews(next)
    })
  }

  return (
    <section
      data-testid="grocery-item-waiting"
      aria-labelledby={`waiting-${task._id}`}
      className="grid gap-2 rounded-[var(--radius-card)] bg-[var(--kitchen-wash)] p-4"
    >
      <h3
        id={`waiting-${task._id}`}
        className="m-0 flex items-center gap-2 text-body font-semibold text-[var(--ink)]"
      >
        <Repeat
          className="size-[18px] shrink-0 text-[var(--kitchen-text)]"
          strokeWidth={2.2}
          aria-hidden="true"
        />
        {waitingWhen(task.dueDate, today, locale, w, true)}
      </h3>
      {repeat || checked ? (
        <p className="m-0 text-footnote text-[var(--muted)]">
          {[repeat, checked].filter(Boolean).join(' ')}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="m-0 text-footnote font-semibold text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
      {writable ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => act(writes.bringBack)}
            className={buttonClass.onWash}
          >
            {w.bringBack}
          </button>
          <button
            type="button"
            onClick={() => act(writes.stop)}
            className={buttonClass.onWash}
          >
            {w.stop}
          </button>
        </div>
      ) : null}
    </section>
  )
}
