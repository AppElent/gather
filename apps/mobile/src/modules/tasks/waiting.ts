/**
 * What a waiting grocery item's two actions do (APP-987;
 * `designs/groceries/waiting-repeats_final.md`, states 4 and 5): the write,
 * and the words and undo of the bar that follows. The list's rows, their
 * menu and the item's own card all use these.
 */

import { todayIn } from '@gather/core/civil-date'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { waitsToRepeat } from './groceryList'
import { useTaskActions } from './store'
import type { Task } from './types'
import { useWriteFailed } from './writeFailed'

/** The undo bar's words and what its Undo does. */
export interface WaitingNews {
  message: string
  undo: () => void
}

export function useWaitingActions() {
  const actions = useTaskActions()
  const { t } = useI18n()
  const { group } = useGroup()
  const writeFailed = useWriteFailed()
  const w = t.tasks.grocery.waiting

  /**
   * The item as it waits now, to wait the same way again on Undo; null when
   * it does not wait (any more), and nothing is to be done.
   */
  const waiting = (task: Task) => {
    if (!task.repeat || !task.dueDate) return null
    if (!waitsToRepeat(task, todayIn(group.timeZone))) return null
    return { dueDate: task.dueDate, repeat: task.repeat }
  }

  /** "Put on the list now": back on today's list, through `bringForward`. */
  const bringBack = async (task: Task): Promise<WaitingNews | null> => {
    const was = waiting(task)
    if (!was) return null
    try {
      if (!(await actions.bringForward(task.id))) return null
    } catch (error) {
      writeFailed(error)
      return null
    }
    haptics.itemSaved()
    return {
      message: fmt(w.broughtBack, { name: task.title }),
      undo: () => {
        actions.waitAgain(task.id, was).catch(writeFailed)
      },
    }
  }

  /** "Stop repeating": a plain checked item, in Checked and Recent. */
  const stop = async (task: Task): Promise<WaitingNews | null> => {
    const was = waiting(task)
    if (!was) return null
    try {
      await actions.stopRepeating(task.id)
    } catch (error) {
      writeFailed(error)
      return null
    }
    haptics.itemSaved()
    return {
      message: fmt(w.stopped, { name: task.title }),
      undo: () => {
        actions.waitAgain(task.id, { ...was, reopen: true }).catch(writeFailed)
      },
    }
  }

  return { bringBack, stop, waits: (task: Task) => waiting(task) !== null }
}
