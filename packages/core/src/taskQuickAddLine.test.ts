import { describe, expect, it } from 'vitest'
import { parseOnly, quickAddScope } from './taskQuickAddLine'

const people = [
  { id: 'u1', name: 'Daan' },
  { id: 'u2', name: 'Sanne' },
]
const context = { today: '2026-12-24', clockDay: '2026-12-24', now: '09:00' }
const todoist = (memberIds: string[] | undefined, shared = true) => ({
  provider: 'todoist' as const,
  writable: true,
  ...(memberIds ? { assignable: { shared, memberIds } } : {}),
})

describe('quickAddScope (APP-875)', () => {
  it('reads everything, every Member, for a Gather list', () => {
    expect(quickAddScope({ provider: 'local', writable: true }, people)).toEqual({
      kinds: undefined,
      members: people,
    })
    expect(quickAddScope(undefined, people).members).toBe(people)
  })

  it('reads @Member on a linked list only for whom its provider can give it to', () => {
    const scope = quickAddScope(todoist(['u2']), people)
    expect(scope.kinds).toContain('member')
    expect(scope.members).toEqual([{ id: 'u2', name: 'Sanne' }])
    const read = (line: string) =>
      parseOnly(line, { ...context, members: scope.members }, scope.kinds)
    expect(read('Call plumber @Sanne')).toMatchObject({
      title: 'Call plumber',
      assigneeId: 'u2',
    })
    // Daan is a Member, but not in the project: his name stays in the title.
    expect(read('Call plumber @Daan').title).toBe('Call plumber @Daan')
  })

  it('reads no @Member on a linked list that cannot give it to anyone', () => {
    for (const list of [todoist(undefined), todoist([]), todoist(['u1'], false)]) {
      const scope = quickAddScope(list, people)
      expect(scope.kinds).not.toContain('member')
      expect(scope.members).toEqual([])
    }
    expect(quickAddScope({ provider: 'notion', writable: true }, people).members).toEqual([])
  })
})
