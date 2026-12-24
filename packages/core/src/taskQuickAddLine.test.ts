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
      assignees: undefined,
    })
    expect(quickAddScope(undefined, people).members).toBe(people)
  })

  it('reads @Member on a linked list only for whom its provider can give it to', () => {
    const scope = quickAddScope(todoist(['u2']), people)
    expect(scope.kinds).toContain('member')
    expect(scope.assignees).toEqual([{ id: 'u2', name: 'Sanne' }])
    const read = (line: string) =>
      parseOnly(line, { ...context, members: scope.members }, scope.kinds, scope.assignees)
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
      expect(scope.assignees).toEqual([])
    }
    expect(quickAddScope({ provider: 'notion', writable: true }, people).members).toEqual([])
  })

  it('never reads a name as another Member who shares the first name', () => {
    const sams = [
      { id: 'lee', name: 'Sam Lee' },
      { id: 'jones', name: 'Sam Jones' },
    ]
    // Only Sam Jones is in the project.
    const scope = quickAddScope(todoist(['jones']), sams)
    const read = (line: string) =>
      parseOnly(line, { ...context, members: scope.members }, scope.kinds, scope.assignees)
    expect(read('Call @Sam Lee')).toMatchObject({ title: 'Call @Sam Lee' })
    expect(read('Call @Sam Lee').assigneeId).toBeUndefined()
    expect(read('Call @Sam Jones')).toMatchObject({ title: 'Call', assigneeId: 'jones' })
    // "@Sam" alone is either of them, so neither.
    expect(read('Call @Sam').assigneeId).toBeUndefined()
  })
  it('reads a longer name whole, never as a shorter Member inside it', () => {
    const sams = [
      { id: 'sam', name: 'Sam' },
      { id: 'dijk', name: 'Sam van Dijk' },
    ]
    // Only Sam is in the project.
    const scope = quickAddScope(todoist(['sam']), sams)
    const read = (line: string) =>
      parseOnly(line, { ...context, members: scope.members }, scope.kinds, scope.assignees)
    expect(read('Call @Sam van Dijk')).toMatchObject({ title: 'Call @Sam van Dijk' })
    expect(read('Call @Sam van Dijk').assigneeId).toBeUndefined()
    expect(read('Call @Sam about tiles')).toMatchObject({
      title: 'Call about tiles',
      assigneeId: 'sam',
    })
    const both = quickAddScope(todoist(['sam', 'dijk']), sams)
    expect(
      parseOnly('Call @Sam van Dijk today', { ...context, members: both.members }, both.kinds, both.assignees),
    ).toMatchObject({ title: 'Call', assigneeId: 'dijk' })
  })

  it('takes no shorter name when a longer one is more than one Member', () => {
    const smits = [
      { id: 'dijk', name: 'Sam van Dijk' },
      { id: 'smit', name: 'Sam van Dijk Smit' },
      { id: 'smit2', name: 'Sám van Dijk Smit' },
    ]
    const scope = quickAddScope(todoist(['dijk']), smits)
    const read = parseOnly(
      'Call @Sam van Dijk Smit',
      { ...context, members: scope.members },
      scope.kinds,
      scope.assignees,
    )
    expect(read).toMatchObject({ title: 'Call @Sam van Dijk Smit' })
    expect(read.assigneeId).toBeUndefined()
  })

  it('reads a stored name whole, with its accents and its stops', () => {
    const names = [
      { id: 'ana', name: 'Ana de Leon' },
      { id: 'garcia', name: 'Ana de Leon García' },
      { id: 'jan', name: 'Jan van Dijk' },
      { id: 'jr', name: 'Jan van Dijk Jr.' },
      { id: 'oneil', name: "Ciara O'Neil" },
    ]
    const read = (line: string) =>
      parseOnly(line, { ...context, members: names }, undefined)
    // A decomposed accent, as some keyboards type it.
    expect(read('Call @Ana de Leon Garci\u0301a')).toMatchObject({
      title: 'Call',
      assigneeId: 'garcia',
    })
    expect(read('Call @Jan van Dijk Jr. today')).toMatchObject({
      title: 'Call',
      assigneeId: 'jr',
    })
    expect(read('Call @Jan van Dijk.')).toMatchObject({ assigneeId: 'jan' })
    expect(read("Call @Ciara O'Neil")).toMatchObject({ title: 'Call', assigneeId: 'oneil' })
    expect(read('Call @Ciara')).toMatchObject({ title: 'Call', assigneeId: 'oneil' })
  })

  it('ends a name only between words, counted by letter, however spaced', () => {
    const names = [
      { id: 'jean', name: 'Jean' },
      { id: 'luc', name: 'Jean-Luc Martin' },
      { id: 'sam', name: 'Sam' },
      { id: 'yoshida', name: 'Sam 𠮷田' },
      { id: 'lee', name: 'Sam Lee' },
    ]
    const read = (line: string) =>
      parseOnly(line, { ...context, members: names }, undefined)
    expect(read('Call @Jean-Luc')).toMatchObject({ title: 'Call', assigneeId: 'luc' })
    expect(read('Call @Jean')).toMatchObject({ title: 'Call', assigneeId: 'jean' })
    expect(read('Call @Sam 𠮷田')).toMatchObject({ title: 'Call', assigneeId: 'yoshida' })
    expect(read(`Call @Sam${' '.repeat(30)}Lee`)).toMatchObject({ assigneeId: 'lee' })
    expect(read('Thanks ❤️@Jean')).toMatchObject({ assigneeId: 'jean' })
  })
})
