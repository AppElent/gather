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

  it('reads @Sam van Dijk whole on a Gather list, and the date beside it (APP-2231)', () => {
    const sams = [
      { id: 'sam', name: 'Sam' },
      { id: 'dijk', name: 'Sam van Dijk' },
    ]
    const read = (line: string) =>
      parseOnly(line, { ...context, members: sams }, undefined)
    expect(read('Call @Sam van Dijk tomorrow')).toMatchObject({
      title: 'Call',
      assigneeId: 'dijk',
      dueDate: '2026-12-25',
    })
    expect(read('Call @sam  VAN   dijk tomorrow')).toMatchObject({
      title: 'Call',
      assigneeId: 'dijk',
    })
    expect(read('Call @Sam tomorrow')).toMatchObject({
      title: 'Call',
      assigneeId: 'sam',
      dueDate: '2026-12-25',
    })
    // "@Sam van" is Sam, with "van" left in the title.
    expect(read('Call @Sam van tomorrow')).toMatchObject({
      title: 'Call van',
      assigneeId: 'sam',
    })
  })

  it('keeps the words and emoji around a name', () => {
    const read = (line: string) =>
      parseOnly(line, { ...context, members: people }, undefined)
    expect(read('🎉 Cake for @Sanne 🎂 tomorrow')).toMatchObject({
      title: '🎉 Cake for 🎂',
      assigneeId: 'u2',
    })
    expect(read('Thanks 👍@Daan, really')).toMatchObject({
      title: 'Thanks 👍 , really',
      assigneeId: 'u1',
    })
    // Inside a word or an address, @ is no mention.
    expect(read('Mail daan@Daan.nl').assigneeId).toBeUndefined()
    expect(read('Call @Daans dad').assigneeId).toBeUndefined()
  })

  it('reads a decomposed accent typed after a name as part of it', () => {
    const names = [{ id: 'zoe', name: 'Zoë' }]
    const read = parseOnly('Ask @Zoe\u0308 today', { ...context, members: names }, undefined)
    expect(read).toMatchObject({ title: 'Ask', assigneeId: 'zoe' })
    expect(read.parts.find((part) => part.kind === 'member')?.text).toBe('@Zoe\u0308')
  })
  it('folds a capital final sigma as the stored name has it', () => {
    const names = [
      { id: 'sam', name: 'Sam' },
      { id: 'pappas', name: 'Sam Παππάς' },
    ]
    expect(
      parseOnly('Call @Sam ΠΑΠΠΑΣ tomorrow', { ...context, members: names }, undefined),
    ).toMatchObject({ title: 'Call', assigneeId: 'pappas' })
    const read = parseOnly(
      'Call @Sam ΠΑΠΠΑΣ tomorrow',
      { ...context, members: names },
      undefined,
      [{ id: 'sam' }],
    )
    expect(read).toMatchObject({ title: 'Call @Sam ΠΑΠΠΑΣ' })
    expect(read.assigneeId).toBeUndefined()
  })

  it('keeps a name nobody gets whole: no date, time or label read inside it', () => {
    const names = [
      { id: 'sam', name: 'Sam' },
      { id: 'zondag', name: 'Sam van Zondag' },
      { id: 'zondag2', name: 'Sam van Zondag' },
    ]
    // Sam van Zondag cannot be given the task: the name stays, Sunday unread.
    const ineligible = parseOnly(
      'Call @Sam van Zondag tomorrow',
      { ...context, members: names.slice(0, 2) },
      undefined,
      [{ id: 'sam' }],
    )
    expect(ineligible).toMatchObject({
      title: 'Call @Sam van Zondag',
      dueDate: '2026-12-25',
    })
    expect(ineligible.assigneeId).toBeUndefined()
    // Two of them: nobody, and the same.
    const ambiguous = parseOnly(
      'Call @Sam van Zondag tomorrow',
      { ...context, members: names },
      undefined,
    )
    expect(ambiguous).toMatchObject({
      title: 'Call @Sam van Zondag',
      dueDate: '2026-12-25',
    })
    expect(ambiguous.assigneeId).toBeUndefined()
    // A chip the person dismissed leaves its words as text too.
    const dismissed = parseOnly(
      'Call @Sam van Zondag',
      {
        ...context,
        members: names.slice(0, 2),
        dismissed: ['member:@sam van zondag'],
      },
      undefined,
    )
    expect(dismissed).toMatchObject({ title: 'Call @Sam van Zondag' })
    expect(dismissed.dueDate).toBeUndefined()
  })

  it('reads a mention after a keycap emoji', () => {
    expect(
      parseOnly('Thanks 1️⃣@Daan', { ...context, members: people }, undefined),
    ).toMatchObject({ title: 'Thanks 1️⃣', assigneeId: 'u1' })
  })

  it('reads a long line of mentions quickly', () => {
    const members = [
      { id: 'a', name: 'A 9am' },
      { id: 'b', name: 'A 9am' },
      ...people,
    ]
    // Folding the line per @, or checking each part against every name, takes
    // seconds at this length; once, tens of milliseconds. The bound leaves
    // room for a slow CI.
    for (const line of ['@x '.repeat(16000), '@A 9am '.repeat(16000)]) {
      const started = performance.now()
      parseOnly(line, { ...context, members }, undefined)
      expect(performance.now() - started).toBeLessThan(500)
    }
  })

  it('ends a name before an emoji typed against it', () => {
    const sams = [
      { id: 'sam', name: 'Sam' },
      { id: 'dijk', name: 'Sam van Dijk' },
    ]
    for (const emoji of ['1️⃣', 'ℹ️']) {
      const line = `Call @Sam van Dijk${emoji} tomorrow`
      // Only Sam can be given it: nobody, never Sam.
      const read = parseOnly(line, { ...context, members: sams }, undefined, [
        { id: 'sam' },
      ])
      expect(read).toMatchObject({ title: `Call @Sam van Dijk${emoji}` })
      expect(read.assigneeId).toBeUndefined()
      expect(
        parseOnly(line, { ...context, members: sams }, undefined),
      ).toMatchObject({ title: `Call ${emoji}`, assigneeId: 'dijk' })
    }
    expect(
      parseOnly('Call ℹ️@Daan', { ...context, members: people }, undefined),
    ).toMatchObject({ title: 'Call ℹ️', assigneeId: 'u1' })
  })

  it('reads no label glued to a name', () => {
    const glued = parseOnly(
      'Call @Daan#urgent tomorrow',
      { ...context, members: people },
      undefined,
    )
    expect(glued).toMatchObject({ title: 'Call #urgent', assigneeId: 'u1', labels: [] })
    const nobody = parseOnly(
      'Call @Daan#urgent tomorrow',
      { ...context, members: people },
      undefined,
      [],
    )
    expect(nobody).toMatchObject({ title: 'Call @Daan#urgent', labels: [] })
    expect(
      parseOnly('Call @Daan #urgent', { ...context, members: people }, undefined),
    ).toMatchObject({ title: 'Call', labels: ['urgent'] })
  })

  it('reads no @name inside a name nobody gets', () => {
    const names = [
      { id: 'sam', name: 'Sam' },
      { id: 'jeanSam', name: 'Sam (@Jean)' },
      { id: 'jean', name: 'Jean' },
    ]
    const read = parseOnly(
      'Call @Sam (@Jean) tomorrow',
      { ...context, members: names },
      undefined,
      [{ id: 'sam' }, { id: 'jean' }],
    )
    expect(read).toMatchObject({ title: 'Call @Sam (@Jean)', dueDate: '2026-12-25' })
    expect(read.assigneeId).toBeUndefined()
  })

  it('reads an address with a decomposed accent as no mention', () => {
    const read = parseOnly(
      'Mail jose\u0301@Daan.nl',
      { ...context, members: people },
      undefined,
    )
    expect(read.title).toBe('Mail jose\u0301@Daan.nl')
    expect(read.assigneeId).toBeUndefined()
  })

  it('reads the date and time beside a name nobody gets', () => {
    const on = parseOnly(
      'Call @Sam On Monday',
      { ...context, members: [{ id: 'on', name: 'Sam On' }] },
      undefined,
      [],
    )
    expect(on).toMatchObject({ title: 'Call @Sam On', dueDate: '2026-12-28' })
    expect(on.assigneeId).toBeUndefined()
    const om = parseOnly(
      'Call @Sam Om 9:30',
      {
        ...context,
        members: [
          { id: 'om1', name: 'Sam Om' },
          { id: 'om2', name: 'Sam Om' },
        ],
      },
      undefined,
    )
    expect(om).toMatchObject({ title: 'Call @Sam Om', time: '09:30' })
    expect(om.assigneeId).toBeUndefined()
  })
})
