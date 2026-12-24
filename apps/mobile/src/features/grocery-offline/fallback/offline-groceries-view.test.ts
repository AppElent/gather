import { describe, expect, it } from 'vitest'

import type { GroceryCopy } from '../sync/grocery-offline-store'
import type { OutboxChange } from '../sync/grocery-outbox'
import { offlineLists, offlineListView } from './offline-groceries-view'

const row = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  listId: 'ah',
  title,
  done: false,
  order: 1,
  ...extra,
})

const copy = {
  v: 2,
  groupId: 'g-home',
  groupSlug: 'home',
  groupName: 'Home',
  savedAt: 1,
  lists: [
    {
      list: { _id: 'jumbo', name: 'Jumbo', order: 2, aisleOrder: null },
      rows: [],
    },
    {
      list: { _id: 'ah', name: 'AH', order: 1, aisleOrder: null },
      rows: [
        row('t1', 'melk', { category: 'dairy', order: 2 }),
        row('t2', 'appels', { category: 'produce', order: 1 }),
        row('t3', 'kaas', { done: true, doneAt: 5, category: 'dairy' }),
        row('sub', 'halfvol', { parentTaskId: 't1' }),
      ],
    },
  ],
  recent: [
    { _id: 'r1', listId: 'ah', title: 'Melk', doneAt: 3 },
    { _id: 'r2', listId: 'ah', title: 'brood', doneAt: 2 },
    { _id: 'r3', listId: 'ah', title: 'brood', doneAt: 1 },
  ],
} as unknown as GroceryCopy

const TODAY = '2026-12-24'

const check: OutboxChange = {
  id: 'c1',
  groupId: 'g-home',
  listId: 'ah',
  title: 'melk',
  today: '2026-12-24',
  at: 9,
  change: { kind: 'check', taskId: 't1' },
}

describe('offlineListView', () => {
  it('lists the copy’s lists in the order Tasks draws them', () => {
    expect(offlineLists(copy).map((list) => list._id)).toEqual(['ah', 'jumbo'])
  })

  it('groups open items by aisle, without subtasks', () => {
    const view = offlineListView(copy, 'ah', [], TODAY)
    expect(view?.sections.map((section) => section.aisle)).toEqual(['produce', 'dairy'])
    expect(view?.open).toBe(2)
    expect(view?.checked.map((each) => each._id)).toEqual(['t3'])
  })

  it('lays the outbox over the rows, the newest check first', () => {
    const view = offlineListView(copy, 'ah', [check], TODAY)
    expect(view?.open).toBe(1)
    expect(view?.checked.map((each) => each._id)).toEqual(['t1', 't3'])
  })

  it('ignores another Group’s changes', () => {
    expect(offlineListView(copy, 'ah', [{ ...check, groupId: 'g-shed' }], TODAY)?.open).toBe(2)
  })

  it('leaves out of Recent what is open, once per name', () => {
    const view = offlineListView(copy, 'ah', [], TODAY)
    expect(view?.recent.map((each) => each._id)).toEqual(['r2'])
  })

  it('has nothing for a list not in the copy', () => {
    expect(offlineListView(copy, 'gone', [], TODAY)).toBeUndefined()
  })

  it('keeps a repeating item off the open items until its next date', () => {
    const waiting = row('t4', 'koffie', {
      category: 'breakfast',
      repeat: { every: 1, unit: 'week' },
      dueDate: '2026-12-31',
      everChecked: true,
    })
    const withRepeat = {
      ...copy,
      lists: [{ ...copy.lists[1], rows: [...copy.lists[1].rows, waiting] }],
    } as unknown as GroceryCopy
    expect(offlineListView(withRepeat, 'ah', [], TODAY)?.open).toBe(2)
    expect(offlineListView(withRepeat, 'ah', [], '2026-12-31')?.open).toBe(3)
  })

  it('counts an item’s subtasks, with the outbox laid over them', () => {
    expect(offlineListView(copy, 'ah', [], TODAY)?.subtasks.t1).toEqual({ done: 0, total: 1 })
    const all = { ...check, change: { kind: 'check' as const, taskId: 't1', withSubtasks: true as const } }
    expect(offlineListView(copy, 'ah', [all], TODAY)?.subtasks.t1).toEqual({ done: 1, total: 1 })
  })

  it('leaves out what Clear checked cleared', () => {
    const cleared = {
      ...copy,
      lists: [{ ...copy.lists[1], list: { ...copy.lists[1].list, checkedClearedAt: 5 } }],
    } as unknown as GroceryCopy
    expect(offlineListView(cleared, 'ah', [], TODAY)?.checked).toEqual([])
    // Checked after the clear: shown.
    expect(offlineListView(cleared, 'ah', [check], TODAY)?.checked.map((row) => row._id)).toEqual(['t1'])
  })
})
