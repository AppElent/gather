import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  clearLastKnown,
  confirmAccount,
  MAX_DURABLE_LENGTH,
  readDurable,
  setStoreForTests,
  writeDurable,
  writeEntry,
} from '../../../convex/lastKnown'
import {
  type CopiedTaskRow,
  forgetCopiesOutside,
  type GroceryCopy,
  keptRows,
  readCopy,
  readOutbox,
  saveCopy,
  settleInCopy,
  writeOutbox,
} from './grocery-offline-store'
import type { OutboxChange } from './grocery-outbox'

function fakeStore() {
  const map = new Map<string, string>()
  return {
    map,
    api: {
      getItemSync: (key: string) => map.get(key) ?? null,
      setItemSync: (key: string, value: string) => void map.set(key, value),
      removeItemSync: (key: string) => void map.delete(key),
      getAllKeysSync: () => [...map.keys()],
    },
  }
}

let store: ReturnType<typeof fakeStore>
beforeEach(() => {
  store = fakeStore()
  setStoreForTests(store.api as never)
  confirmAccount('user_a')
})
afterEach(() => setStoreForTests(undefined))

const task = (id: string, done: boolean, doneAt?: number) =>
  ({ _id: id, title: id, done, order: 1, ...(doneAt ? { doneAt } : {}) }) as unknown as CopiedTaskRow

const copy = (groupSlug: string, rows: CopiedTaskRow[] = [task('melk', false)]) =>
  ({
    groupId: `g-${groupSlug}`,
    groupSlug,
    groupName: groupSlug,
    savedAt: 1,
    lists: [{ list: { _id: 'l1', name: 'AH', order: 0 }, rows }],
    recent: [],
  }) as unknown as Omit<GroceryCopy, 'v'>

const change: OutboxChange = {
  id: 'c1',
  groupId: 'g-home',
  listId: 'l1',
  title: 'melk',
  today: '2026-12-24',
  at: 1,
  change: { kind: 'check', taskId: 'melk' },
}

describe('durable entries', () => {
  it('answer only the confirmed account', () => {
    expect(writeDurable('user_b', 'x', 1)).toBe(false)
    expect(writeDurable('user_a', 'x', 1)).toBe(true)
    expect(readDurable('user_a', 'x')).toBe(1)
    expect(readDurable('user_b', 'x')).toBeUndefined()
  })

  it('refuse a value over the size limit', () => {
    expect(writeDurable('user_a', 'x', 'a'.repeat(MAX_DURABLE_LENGTH))).toBe(false)
  })

  it('are never evicted by the last-known copy', () => {
    writeDurable('user_a', 'x', 1)
    for (let i = 0; i < 80; i += 1) writeEntry(`qc|filler|${i}`, i)
    expect(readDurable('user_a', 'x')).toBe(1)
  })

  it('survive the same account confirmed again, not another one', () => {
    writeDurable('user_a', 'x', 1)
    confirmAccount('user_a')
    expect(readDurable('user_a', 'x')).toBe(1)
    confirmAccount('user_b')
    confirmAccount('user_a')
    expect(readDurable('user_a', 'x')).toBeUndefined()
  })

  it('go on sign-out, the outbox with them', () => {
    writeOutbox('user_a', [change])
    saveCopy('user_a', copy('home'))
    clearLastKnown()
    confirmAccount('user_a')
    expect(readOutbox('user_a')).toEqual([])
    expect(readCopy('user_a')).toBeUndefined()
  })
})

describe('the grocery copy', () => {
  it('reads back per Group, and the last saved is current', () => {
    saveCopy('user_a', copy('home'))
    saveCopy('user_a', copy('shed'))
    expect(readCopy('user_a')?.groupSlug).toBe('shed')
    expect(readCopy('user_a', 'g-home')?.groupSlug).toBe('home')
    expect(readCopy('user_a', 'nowhere')).toBeUndefined()
  })

  it('is keyed by Group id, so a rename keeps it', () => {
    saveCopy('user_a', copy('home'))
    saveCopy('user_a', { ...copy('home'), groupSlug: 'home-renamed' })
    expect(readCopy('user_a', 'g-home')?.groupSlug).toBe('home-renamed')
  })

  it('forgets the current copy once the account is not in its Group', () => {
    saveCopy('user_a', copy('home'))
    forgetCopiesOutside('user_a', ['g-home', 'g-shed'])
    expect(readCopy('user_a')?.groupSlug).toBe('home')
    forgetCopiesOutside('user_a', ['g-shed'])
    expect(readCopy('user_a')).toBeUndefined()
    expect(readCopy('user_a', 'g-home')).toBeUndefined()
  })

  it('still forgets the current copy when the store cannot be listed', () => {
    saveCopy('user_a', copy('home'))
    store.api.getAllKeysSync = () => {
      throw new Error('disk')
    }
    forgetCopiesOutside('user_a', ['g-shed'])
    expect(readCopy('user_a', 'g-home')).toBeUndefined()
    expect(readCopy('user_a')).toBeUndefined()
  })

  it('forgets an earlier Group’s copy too, not only the current one', () => {
    saveCopy('user_a', copy('home'))
    saveCopy('user_a', copy('shed'))
    forgetCopiesOutside('user_a', ['g-shed'])
    expect(readCopy('user_a', 'g-home')).toBeUndefined()
    expect(readCopy('user_a')?.groupSlug).toBe('shed')
  })

  it('keeps every open row and the newest checked ones', () => {
    const rows = [task('a', false), task('old', true, 1), task('new', true, 9)]
    expect(keptRows(rows, 1).map((row) => row._id)).toEqual(['a', 'new'])
  })

  it('falls back to open rows only when the full copy is too large', () => {
    const big = 'x'.repeat(MAX_DURABLE_LENGTH / 2)
    const rows = [task('melk', false), { ...task(big, true, 1) }, { ...task(`${big}2`, true, 2) }]
    expect(saveCopy('user_a', copy('home', rows))).toBe(true)
    expect(readCopy('user_a')?.lists[0].rows.map((row) => row._id)).toEqual(['melk'])
  })
})

describe('the outbox', () => {
  it('survives a restart, and empty removes it', () => {
    writeOutbox('user_a', [change])
    expect(readOutbox('user_a')).toEqual([change])
    writeOutbox('user_a', [])
    expect([...store.map.keys()].some((key) => key.includes('grocery-outbox'))).toBe(false)
  })

  it('drops entries that are not changes', () => {
    writeDurable('user_a', 'grocery-outbox', { v: 2, changes: [change, { id: 3 }] })
    expect(readOutbox('user_a')).toEqual([change])
  })
})

describe('settleInCopy', () => {
  it('writes an applied add into its Group\'s copy under the item it became', () => {
    saveCopy('user_a', copy('home'))
    saveCopy('user_a', copy('club'))
    const add: OutboxChange = {
      ...change,
      id: 'c2',
      title: 'brood',
      change: { kind: 'add', listId: 'l1', text: 'brood' },
    }
    expect(settleInCopy('user_a', add, { applied: true, taskId: 'task-brood' })).toBe(true)
    expect(readCopy('user_a', 'g-home')?.lists[0]?.rows.map((row) => row._id)).toEqual([
      'melk',
      'task-brood',
    ])
    expect(readCopy('user_a', 'g-home')?.savedAt).toBe(1)
    // The other Group's copy, and which one is current, stay.
    expect(readCopy('user_a', 'g-club')?.lists[0]?.rows.map((row) => row._id)).toEqual(['melk'])
    expect(readCopy('user_a')?.groupId).toBe('g-club')
  })

  it('writes an applied check, and nothing without a copy or for a refusal', () => {
    expect(settleInCopy('user_a', change, { applied: true })).toBe(true)
    expect(readCopy('user_a', 'g-home')).toBeUndefined()
    saveCopy('user_a', copy('home'))
    settleInCopy('user_a', change, { applied: false })
    expect(readCopy('user_a', 'g-home')?.lists[0]?.rows[0]?.done).toBe(false)
    settleInCopy('user_a', change, { applied: true })
    expect(readCopy('user_a', 'g-home')?.lists[0]?.rows[0]).toMatchObject({
      _id: 'melk',
      done: true,
    })
  })

  it('keeps open rows only when the settled row makes the copy too large', () => {
    const long = (id: string) =>
      ({ ...task(id, true, 2), title: 'x'.repeat(MAX_DURABLE_LENGTH / 4) }) as CopiedTaskRow
    saveCopy('user_a', copy('home', [task('melk', false), long('a'), long('b'), long('c')]))
    expect(readCopy('user_a', 'g-home')?.lists[0]?.rows).toHaveLength(4)
    const add: OutboxChange = {
      ...change,
      id: 'c3',
      change: { kind: 'add', listId: 'l1', text: 'y'.repeat(MAX_DURABLE_LENGTH / 4) },
    }
    expect(settleInCopy('user_a', add, { applied: true, taskId: 'task-y' })).toBe(true)
    expect(readCopy('user_a', 'g-home')?.lists[0]?.rows.map((row) => row._id)).toEqual([
      'melk',
      'task-y',
    ])
  })

  it('goes with the rest of the copy on sign-out', () => {
    saveCopy('user_a', copy('home'))
    settleInCopy('user_a', change, { applied: true })
    clearLastKnown()
    expect(readCopy('user_a', 'g-home')).toBeUndefined()
  })
})
