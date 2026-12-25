import { describe, expect, it } from 'vitest'

import {
  changesOf,
  type GroceryChangeBody,
  isOfflineId,
  markedSent,
  type OutboxChange,
  type OverlayRow,
  overlayRows,
  refusedOffline,
  renamedChange,
  settledRows,
  withChange,
  withoutChange,
  withSettled,
} from './grocery-outbox'

let next = 0
function change(body: GroceryChangeBody, extra: Partial<OutboxChange> = {}): OutboxChange {
  next += 1
  return {
    id: `c${next}`,
    groupId: 'g-home',
    listId: 'list',
    title: 'melk',
    today: '2026-12-24',
    at: 1000 + next,
    change: body,
    ...extra,
  }
}

const row = (id: string, title: string, done = false, order = 1) => ({
  _id: id,
  listId: 'list',
  title,
  done,
  order,
})

describe('withChange', () => {
  it('keeps changes in the order they were made', () => {
    const a = change({ kind: 'check', taskId: 't1' })
    const b = change({ kind: 'add', listId: 'list', text: 'kaas' })
    expect(withChange(withChange([], a), b)).toEqual([a, b])
  })

  it('cancels a check by the uncheck of the same item still waiting', () => {
    const check = change({ kind: 'check', taskId: 't1' })
    const other = change({ kind: 'check', taskId: 't2' })
    const queue = withChange(withChange([], check), other)
    expect(withChange(queue, change({ kind: 'uncheck', taskId: 't1' }))).toEqual([other])
  })

  it('takes the same check twice as one change', () => {
    const check = change({ kind: 'check', taskId: 't1' })
    expect(withChange([check], change({ kind: 'check', taskId: 't1' }))).toEqual([check])
  })

  it('puts an item back again once its waiting copy was checked off', () => {
    const back = change({ kind: 'putBack', taskId: 't9', listId: 'list' })
    const bought = change({ kind: 'check', taskId: `offline:${back.id}` })
    const again = change({ kind: 'putBack', taskId: 't9', listId: 'list' })
    expect(withChange([back, bought], again)).toEqual([back, bought, again])
  })

  it('takes the same put back twice as one change', () => {
    const back = change({ kind: 'putBack', taskId: 't9', listId: 'list' })
    const again = change({ kind: 'putBack', taskId: 't9', listId: 'list' })
    expect(withChange([back], again)).toEqual([back])
  })

  it('never folds into a change already sent: an Undo goes after it', () => {
    const check = change({ kind: 'check', taskId: 't1' })
    const sent = markedSent([check], check.id)
    expect(sent[0].sent).toBe(true)
    const undo = change({ kind: 'uncheck', taskId: 't1' })
    expect(withChange(sent, undo)).toEqual([...sent, undo])
    // The same check again still adds nothing.
    expect(withChange(sent, change({ kind: 'check', taskId: 't1' }))).toEqual(sent)
  })
})

describe('withoutChange', () => {
  it('takes back a change not yet sent, and keeps one that was', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'kaas' })
    expect(withoutChange([add], add.id)).toEqual([])
    const sent = markedSent([add], add.id)
    expect(withoutChange(sent, add.id)).toEqual(sent)
  })

  it('takes the checks of the waiting row with its add (APP-2128)', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'kaas' })
    const other = change({ kind: 'check', taskId: 't1' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    expect(withoutChange([add, other, check], add.id)).toEqual([other])
  })
})

describe('withSettled (APP-2128)', () => {
  it("puts the item an add became in place of its row's id", () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    const other = change({ kind: 'check', taskId: 't2' })
    expect(withSettled([add, check, other], add.id, { applied: true, taskId: 'task-brood' })).toEqual([
      { ...check, change: { kind: 'check', taskId: 'task-brood' } },
      other,
    ])
  })

  it('drops the checks of a refused add with it', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    const other = change({ kind: 'check', taskId: 't2' })
    expect(withSettled([add, check, other], add.id, { applied: false })).toEqual([other])
  })

  it('keeps the checks as they are when the server names no item', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    expect(withSettled([add, check], add.id, { applied: true })).toEqual([check])
  })

  it('shows the check on the live row once the add is answered', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    // A second loss of signal after the add was taken: still checked.
    const left = withSettled([add, check], add.id, { applied: true, taskId: 'task-brood' })
    const live = [row('task-brood', 'brood')]
    expect(overlayRows(live, 'list', left).map((each) => each.done)).toEqual([true])
  })
})

describe('renamedChange (APP-2128)', () => {
  it("names the item a settled row became, as Undo after a sync does", () => {
    const undo = change({ kind: 'uncheck', taskId: 'offline:k1' })
    const settled = new Map([['offline:k1', 'task-brood']])
    expect(renamedChange([], settled, undo)).toEqual({
      ...undo,
      change: { kind: 'uncheck', taskId: 'task-brood' },
    })
  })

  it('leaves a row whose add still waits as it is', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const check = change({ kind: 'check', taskId: `offline:${add.id}` })
    expect(renamedChange([add], new Map(), check)).toBe(check)
  })

  it('takes nothing for a row whose add was refused', () => {
    const check = change({ kind: 'check', taskId: 'offline:gone' })
    expect(renamedChange([], new Map(), check)).toBeNull()
  })

  it('leaves other changes alone', () => {
    const check = change({ kind: 'check', taskId: 't1' })
    expect(renamedChange([], new Map(), check)).toBe(check)
  })
})

describe('changesOf', () => {
  it('keeps only one Group’s changes', () => {
    const home = change({ kind: 'check', taskId: 't1' })
    const shed = change({ kind: 'check', taskId: 't2' }, { groupId: 'g-shed' })
    expect(changesOf([home, shed], 'g-shed')).toEqual([shed])
  })
})

describe('overlayRows', () => {
  it('applies checks and unchecks, leaving the rows untouched', () => {
    const rows: OverlayRow[] = [row('t1', 'melk'), { ...row('t2', 'kaas', true), doneAt: 5 }]
    const result = overlayRows(rows, 'list', [
      change({ kind: 'check', taskId: 't1' }),
      change({ kind: 'uncheck', taskId: 't2' }),
    ])
    expect(result[0]).toMatchObject({ _id: 't1', done: true })
    expect(result[0].doneAt).toBeGreaterThan(0)
    expect(result[1]).toEqual(row('t2', 'kaas', false))
    expect(rows[0].done).toBe(false)
  })

  it('draws an add as a waiting row at the end, unparsed', () => {
    const add = change({ kind: 'add', listId: 'list', text: '2 pak melk' })
    const result = overlayRows([row('t1', 'brood', false, 4)], 'list', [add])
    expect(result.at(-1)).toEqual({
      _id: `offline:${add.id}`,
      listId: 'list',
      title: '2 pak melk',
      done: false,
      order: 5,
    })
    expect(isOfflineId(result.at(-1)?._id ?? '')).toBe(true)
  })

  it('checks off a waiting add by its row id, and unchecks it again (APP-2128)', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'kaas' })
    const rowId = `offline:${add.id}`
    const checked = overlayRows([row('t1', 'brood')], 'list', [
      add,
      change({ kind: 'check', taskId: rowId }),
    ])
    expect(checked.at(-1)).toMatchObject({ _id: rowId, done: true })
    const queue = withChange(
      [add, change({ kind: 'check', taskId: rowId })],
      change({ kind: 'uncheck', taskId: rowId }),
    )
    expect(queue).toEqual([add])
  })

  it('draws a put back with its amount and aisle, unless the name is open', () => {
    const back = change(
      { kind: 'putBack', taskId: 'old', listId: 'list' },
      { title: 'kaas', quantity: 1, unit: 'stuk', category: 'dairy' },
    )
    expect(overlayRows([row('t1', 'melk')], 'list', [back]).at(-1)).toMatchObject({
      title: 'kaas',
      quantity: 1,
      unit: 'stuk',
      category: 'dairy',
    })
    expect(overlayRows([row('t1', 'Kaas')], 'list', [back])).toHaveLength(1)
  })

  it('checks open subtasks with their parent for "Complete all"', () => {
    const rows: OverlayRow[] = [
      row('t1', 'pasta'),
      { ...row('s1', 'penne'), parentTaskId: 't1' },
      row('t2', 'kaas'),
    ]
    const result = overlayRows(rows, 'list', [
      change({ kind: 'check', taskId: 't1', withSubtasks: true }),
    ])
    expect(result.map((each) => each.done)).toEqual([true, true, false])
  })

  it('ignores changes of another list', () => {
    const add = change({ kind: 'add', listId: 'other', text: 'kaas' }, { listId: 'other' })
    expect(overlayRows([row('t1', 'melk')], 'list', [add])).toEqual([row('t1', 'melk')])
  })
})

describe('refusedOffline', () => {
  const uncheck = () => change({ kind: 'uncheck', taskId: 't1' })

  it('refuses unchecking a repeating item whose check was sent', () => {
    const sent = change({ kind: 'check', taskId: 't1' }, { sent: true, repeats: true })
    expect(refusedOffline([sent], uncheck())).toBe(true)
  })

  it('takes it while that check is unsent, or the item does not repeat', () => {
    const unsent = change({ kind: 'check', taskId: 't1' }, { repeats: true })
    const plain = change({ kind: 'check', taskId: 't1' }, { sent: true })
    expect(refusedOffline([unsent], uncheck())).toBe(false)
    expect(refusedOffline([plain], uncheck())).toBe(false)
    expect(refusedOffline([], uncheck())).toBe(false)
  })
})

describe('settledRows', () => {
  const rows = [row('t1', 'melk'), row('t2', 'kaas', false, 2)]

  it('draws an applied add under the item it became', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    const next = settledRows(rows, add, { applied: true, taskId: 'task-brood' })
    expect(next.map((each) => [each._id, each.title, each.done])).toEqual([
      ['t1', 'melk', false],
      ['t2', 'kaas', false],
      ['task-brood', 'brood', false],
    ])
    expect(next.some((each) => isOfflineId(each._id))).toBe(false)
  })

  it('adds no second row when the copy already has the item', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'kaas' })
    expect(settledRows(rows, add, { applied: true, taskId: 't2' })).toBe(rows)
  })

  it('opens the item a put back answers with when the copy has it checked', () => {
    const checked = [row('t1', 'melk'), { ...row('t3', 'eieren', true, 3), doneAt: 5 }]
    const putBack = change(
      { kind: 'putBack', taskId: 't3', listId: 'list' },
      { title: 'eieren' },
    )
    const next = settledRows(checked, putBack, { applied: true, taskId: 't3' })
    expect(next.map((each) => [each._id, each.done])).toEqual([
      ['t1', false],
      ['t3', false],
    ])
    expect(next[1]).not.toHaveProperty('doneAt')
  })

  it('draws the new item a put back answers with, though the copy has that name open', () => {
    const putBack = change(
      { kind: 'putBack', taskId: 't0', listId: 'list' },
      { title: 'melk', quantity: 2 },
    )
    const next = settledRows(rows, putBack, { applied: true, taskId: 'task-melk' })
    expect(next.map((each) => [each._id, each.title, each.done])).toEqual([
      ['t1', 'melk', false],
      ['t2', 'kaas', false],
      ['task-melk', 'melk', false],
    ])
    expect(next[2]).toMatchObject({ quantity: 2 })
  })

  it('applies a check and an uncheck', () => {
    const checked = settledRows(rows, change({ kind: 'check', taskId: 't1' }), { applied: true })
    expect(checked[0]).toMatchObject({ _id: 't1', done: true })
    const back = settledRows(checked, change({ kind: 'uncheck', taskId: 't1' }), {
      applied: true,
    })
    expect(back[0]).toMatchObject({ _id: 't1', done: false })
    expect(back[0]).not.toHaveProperty('doneAt')
  })

  it('leaves the rows for a refusal, an answer naming no item, and a repeating check', () => {
    const add = change({ kind: 'add', listId: 'list', text: 'brood' })
    expect(settledRows(rows, add, { applied: false })).toBe(rows)
    expect(settledRows(rows, add, { applied: true })).toBe(rows)
    const repeating = change({ kind: 'check', taskId: 't1' }, { repeats: true })
    expect(settledRows(rows, repeating, { applied: true })).toBe(rows)
    const waiting = change({ kind: 'check', taskId: 'offline:c0' })
    expect(settledRows(rows, waiting, { applied: true })).toBe(rows)
  })
})
