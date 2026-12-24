import { ConvexError } from 'convex/values'
import { describe, expect, it, vi } from 'vitest'

import type { OutboxChange } from './grocery-outbox'
import { type ApplyAnswer, replayOutbox } from './grocery-replay'

const change = (id: string): OutboxChange => ({
  id,
  groupId: 'g-home',
  listId: 'list',
  title: id,
  today: '2026-12-24',
  at: 1,
  change: { kind: 'check', taskId: id },
})

function queue(ids: string[], answer: (change: OutboxChange) => Promise<ApplyAnswer>) {
  let changes = ids.map(change)
  const sent: string[] = []
  const state = { alive: true, failSending: false, failRemove: false, failDropped: false }
  const dropped = vi.fn(() => !state.failDropped)
  const run = () =>
    replayOutbox({
      alive: () => state.alive,
      read: () => changes,
      sending: (id) => {
        if (state.failSending) return false
        changes = changes.map((each) => (each.id === id ? { ...each, sent: true } : each))
        return true
      },
      remove: (id) => {
        if (state.failRemove) return false
        changes = changes.filter((each) => each.id !== id)
        return true
      },
      apply: (each) => {
        sent.push(each.id)
        return answer(each)
      },
      dropped,
    })
  return {
    run,
    sent,
    dropped,
    state,
    left: () => changes.map((each) => each.id),
    marked: () => changes.filter((each) => each.sent).map((each) => each.id),
  }
}

describe('replayOutbox', () => {
  it('sends every change once, oldest first', async () => {
    const q = queue(['a', 'b', 'c'], async () => ({ ok: true }))
    expect(await q.run()).toBe('done')
    expect(q.sent).toEqual(['a', 'b', 'c'])
    expect(q.left()).toEqual([])
  })

  it('reports a dropped change and still applies the rest', async () => {
    const q = queue(['a', 'b'], async (each) =>
      each.id === 'a' ? { ok: false, dropped: 'removed' } : { ok: true },
    )
    expect(await q.run()).toBe('done')
    expect(q.dropped).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'removed')
    expect(q.sent).toEqual(['a', 'b'])
  })

  it('stops on a lost connection with the change still first', async () => {
    const q = queue(['a', 'b'], async (each) => {
      if (each.id === 'b') throw new Error('connection lost')
      return { ok: true }
    })
    expect(await q.run()).toBe('retry')
    expect(q.left()).toEqual(['b'])
    expect(q.dropped).not.toHaveBeenCalled()
  })

  it('keeps everything while the server does not know the account', async () => {
    const q = queue(['a'], async () => {
      throw new ConvexError('Not signed in')
    })
    expect(await q.run()).toBe('retry')
    expect(q.left()).toEqual(['a'])
  })

  it('reports any other refusal as failed and moves on', async () => {
    const q = queue(['a', 'b'], async (each) => {
      if (each.id === 'a') throw new ConvexError('Change id too long')
      return { ok: true }
    })
    expect(await q.run()).toBe('done')
    expect(q.dropped).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'failed')
    expect(q.left()).toEqual([])
  })

  it('marks a change sent before it goes, and keeps the mark on a retry', async () => {
    const q = queue(['a'], async () => {
      throw new Error('socket closed')
    })
    expect(await q.run()).toBe('retry')
    expect(q.marked()).toEqual(['a'])
  })

  it('keeps everything when the server says it is another account', async () => {
    const q = queue(['a', 'b'], async () => {
      throw new ConvexError('Wrong account')
    })
    expect(await q.run()).toBe('retry')
    expect(q.left()).toEqual(['a', 'b'])
    expect(q.dropped).not.toHaveBeenCalled()
  })

  it('sends nothing more once its account or session is gone', async () => {
    const q = queue(['a', 'b', 'c'], async () => {
      q.state.alive = false
      return { ok: true }
    })
    expect(await q.run()).toBe('done')
    expect(q.sent).toEqual(['a'])
    // Not even the answer still out is written: the next run sends `a` again.
    expect(q.left()).toEqual(['a', 'b', 'c'])
  })

  it('sends nothing when the sent mark could not be kept', async () => {
    const q = queue(['a'], async () => ({ ok: true }))
    q.state.failSending = true
    expect(await q.run()).toBe('retry')
    expect(q.sent).toEqual([])
    expect(q.left()).toEqual(['a'])
  })

  it('stops, rather than sending again, when a removal could not be kept', async () => {
    const q = queue(['a', 'b'], async () => ({ ok: true }))
    q.state.failRemove = true
    expect(await q.run()).toBe('retry')
    expect(q.sent).toEqual(['a'])
    expect(q.left()).toEqual(['a', 'b'])
  })

  it('keeps a refused change until its refusal is recorded', async () => {
    const q = queue(['a'], async () => ({ ok: false, dropped: 'removed' }))
    q.state.failDropped = true
    expect(await q.run()).toBe('retry')
    expect(q.left()).toEqual(['a'])
  })

  it('takes an applied change off with the item it became (APP-2128)', async () => {
    let changes = [change('a1'), change('a2')]
    const removed: [string, unknown][] = []
    await replayOutbox({
      alive: () => true,
      read: () => changes,
      sending: () => true,
      remove: (id, settlement) => {
        removed.push([id, settlement])
        changes = changes.filter((each) => each.id !== id)
        return true
      },
      apply: async (each) =>
        each.id === 'a1' ? { ok: true, taskId: 'task-1' } : { ok: false, dropped: 'removed' },
      dropped: () => true,
    })
    expect(removed).toEqual([
      ['a1', { applied: true, taskId: 'task-1' }],
      ['a2', { applied: false }],
    ])
  })
})
