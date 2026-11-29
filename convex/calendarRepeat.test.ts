import { describe, expect, test } from 'vitest'
import { seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

const alice = {
  subject: 'repeat_alice',
  name: 'Alice',
  email: 'alice@example.com',
}
const slug = 'repeat-home'

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const group = await seedGroup(ctx, { name: 'Home', slug, inviteCode: slug })
    await seedMember(ctx, group, aliceId, 'admin')
    const calendar = await ctx.db.insert('calendars', {
      groupId: group,
      name: 'Home',
      source: 'local',
      createdBy: aliceId,
    })
    const second = await ctx.db.insert('calendars', {
      groupId: group,
      name: 'Work',
      source: 'local',
      createdBy: aliceId,
    })
    return { aliceId, group, calendar, second }
  })
  return { t, as: t.withIdentity(alice), ...ids }
}

const weekly = {
  unit: 'week' as const,
  every: 1,
  weekdays: [2],
  ends: { never: true as const },
}

/** A weekly swimming lesson on Tuesdays from 3 Nov 2026, 17:00–18:00. */
async function swim(s: Awaited<ReturnType<typeof seed>>) {
  return (await s.as.mutation(api.calendar.addCalendarEvent, {
    groupSlug: slug,
    calendarId: s.calendar,
    title: 'Swim',
    date: '2026-11-03',
    startMinutes: 1020,
    endMinutes: 1080,
    repeat: weekly,
    idempotencyKey: crypto.randomUUID(),
  })) as Id<'calendarEvents'>
}

async function november(
  s: Awaited<ReturnType<typeof seed>>,
  calendarId: Id<'calendars'> = s.calendar,
) {
  return await s.as.query(api.calendar.listOccurrences, {
    groupSlug: slug,
    calendarId,
    from: '2026-11-01',
    toExclusive: '2026-12-01',
  })
}

function editOf(
  event: Awaited<ReturnType<typeof november>>[number],
  changes: Record<string, unknown>,
) {
  return {
    groupSlug: slug,
    id: event._id,
    expectedRevision: event.revision,
    title: event.title,
    calendarId: event.calendarId,
    date: event.date,
    endDate: event.endDate ?? null,
    allDay: event.allDay,
    startMinutes: event.startMinutes ?? null,
    endMinutes: event.endMinutes ?? null,
    assigneeIds: event.assigneeIds,
    location: event.location || null,
    notes: event.notes || null,
    repeat: event.repeat ?? null,
    occurrenceDate: event.occurrenceDate,
    ...changes,
  }
}

describe('repeating events (APP-330)', () => {
  test('expands server-side in the window, storing one row', async () => {
    const s = await seed()
    await swim(s)
    const list = await november(s)
    expect(list.map((e) => e.date)).toEqual([
      '2026-11-03',
      '2026-11-10',
      '2026-11-17',
      '2026-11-24',
    ])
    expect(list[1].id).toBe(`${list[1]._id}:2026-11-10`)
    const rows = await s.t.run((ctx) => ctx.db.query('calendarEvents').collect())
    expect(rows).toHaveLength(1)
  })

  test('this event only edits one occurrence, and the edit survives a series edit', async () => {
    const s = await seed()
    await swim(s)
    const [, second] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(second, { scope: 'this', title: 'Swim gala', date: '2026-11-11' }),
    )
    let list = await november(s)
    expect(list.map((e) => [e.date, e.title])).toEqual([
      ['2026-11-03', 'Swim'],
      ['2026-11-11', 'Swim gala'],
      ['2026-11-17', 'Swim'],
      ['2026-11-24', 'Swim'],
    ])
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(list[2], { scope: 'series', title: 'Swimming' }),
    )
    list = await november(s)
    expect(list.map((e) => e.title)).toEqual([
      'Swimming',
      'Swim gala',
      'Swimming',
      'Swimming',
    ])
    const one = await s.as.query(api.calendar.getCalendarEvent, {
      groupSlug: slug,
      id: list[1]._id,
      occurrenceDate: '2026-11-10',
    })
    expect(one).toMatchObject({ title: 'Swim gala', date: '2026-11-11' })
  })

  test('this and following splits the series where it was edited', async () => {
    const s = await seed()
    await swim(s)
    const [, , third] = await november(s)
    const { id } = await s.as.mutation(
      api.calendar.updateEvent,
      editOf(third, { scope: 'following', startMinutes: 1080, endMinutes: 1140 }),
    )
    const list = await november(s)
    expect(list.map((e) => [e.date, e.startMinutes])).toEqual([
      ['2026-11-03', 1020],
      ['2026-11-10', 1020],
      ['2026-11-17', 1080],
      ['2026-11-24', 1080],
    ])
    const rows = await s.t.run((ctx) => ctx.db.query('calendarEvents').collect())
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r._id !== id)?.repeat?.ends).toEqual({
      until: '2026-11-16',
    })
  })

  test('a series edit from an occurrence moves the series by that much', async () => {
    const s = await seed()
    await swim(s)
    const [, second] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(second, { scope: 'series', date: '2026-11-11' }),
    )
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-04',
      '2026-11-11',
      '2026-11-18',
      '2026-11-25',
    ])
  })

  test('cancelling one occurrence leaves the series', async () => {
    const s = await seed()
    const id = await swim(s)
    await s.as.mutation(api.calendar.removeCalendarEvent, {
      groupSlug: slug,
      id,
      occurrenceDate: '2026-11-10',
      scope: 'this',
    })
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-03',
      '2026-11-17',
      '2026-11-24',
    ])
    expect(
      await s.as.query(api.calendar.getCalendarEvent, {
        groupSlug: slug,
        id,
        occurrenceDate: '2026-11-10',
      }),
    ).toBeNull()
  })

  test('deleting this and following ends the series the day before', async () => {
    const s = await seed()
    const id = await swim(s)
    await s.as.mutation(api.calendar.removeCalendarEvent, {
      groupSlug: slug,
      id,
      occurrenceDate: '2026-11-17',
      scope: 'following',
    })
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-03',
      '2026-11-10',
    ])
  })

  test('deleting the whole series takes its exceptions with it', async () => {
    const s = await seed()
    const id = await swim(s)
    await s.as.mutation(api.calendar.removeCalendarEvent, {
      groupSlug: slug,
      id,
      occurrenceDate: '2026-11-10',
      scope: 'this',
    })
    await s.as.mutation(api.calendar.removeCalendarEvent, {
      groupSlug: slug,
      id,
      occurrenceDate: '2026-11-17',
      scope: 'series',
    })
    expect(await november(s)).toEqual([])
    const left = await s.t.run((ctx) =>
      ctx.db.query('calendarEventExceptions').collect(),
    )
    expect(left).toEqual([])
  })

  test('refuses a date the series does not fall on, and a calendar move for one', async () => {
    const s = await seed()
    await swim(s)
    const [first] = await november(s)
    await expect(
      s.as.mutation(
        api.calendar.updateEvent,
        editOf(first, { scope: 'this', occurrenceDate: '2026-11-04' }),
      ),
    ).rejects.toThrow('calendar:not-an-occurrence')
    await expect(
      s.as.mutation(
        api.calendar.updateEvent,
        editOf(first, { scope: 'this', calendarId: s.second }),
      ),
    ).rejects.toThrow('calendar:scope-not-allowed')
  })

  test('this event only moves one occurrence to another day, whatever order the rule’s keys came in', async () => {
    const s = await seed()
    await swim(s)
    const [, second] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(second, {
        scope: 'this',
        date: '2026-11-12',
        repeat: { ends: { never: true }, weekdays: [2], every: 1, unit: 'week' },
      }),
    )
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-03',
      '2026-11-12',
      '2026-11-17',
      '2026-11-24',
    ])
  })

  test('a series edit from a moved occurrence leaves the series where it was', async () => {
    const s = await seed()
    await swim(s)
    const [, second] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(second, { scope: 'this', date: '2026-11-11' }),
    )
    const [, moved] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(moved, { scope: 'series', title: 'Swimming' }),
    )
    expect((await november(s)).map((e) => [e.date, e.title])).toEqual([
      ['2026-11-03', 'Swimming'],
      ['2026-11-11', 'Swim'],
      ['2026-11-17', 'Swimming'],
      ['2026-11-24', 'Swimming'],
    ])
  })

  test('a moved series takes its exceptions along', async () => {
    const s = await seed()
    const id = await swim(s)
    await s.as.mutation(api.calendar.removeCalendarEvent, {
      groupSlug: slug,
      id,
      occurrenceDate: '2026-11-17',
      scope: 'this',
    })
    const [first] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(first, { scope: 'series', date: '2026-11-04' }),
    )
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-04',
      '2026-11-11',
      '2026-11-25',
    ])
  })

  test('this and following moved to another day keeps the series on that day', async () => {
    const s = await seed()
    await swim(s)
    const [, , third] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(third, { scope: 'following', date: '2026-11-18' }),
    )
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-03',
      '2026-11-10',
      '2026-11-18',
      '2026-11-25',
    ])
  })

  test('a series ending on a date keeps its last occurrence when it moves', async () => {
    const s = await seed()
    const id = await swim(s)
    await s.t.run((ctx) =>
      ctx.db.patch(id, { repeat: { ...weekly, ends: { until: '2026-11-17' } } }),
    )
    const [, , third] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(third, { scope: 'series', date: '2026-11-18' }),
    )
    expect((await november(s)).map((e) => e.date)).toEqual([
      '2026-11-04',
      '2026-11-11',
      '2026-11-18',
    ])
  })

  test('one day of a multi-day series can be made a single day', async () => {
    const s = await seed()
    await s.as.mutation(api.calendar.addCalendarEvent, {
      groupSlug: slug,
      calendarId: s.calendar,
      title: 'Camp',
      date: '2026-11-03',
      endDate: '2026-11-04',
      repeat: weekly,
      idempotencyKey: crypto.randomUUID(),
    })
    const [, second] = await november(s)
    await s.as.mutation(
      api.calendar.updateEvent,
      editOf(second, { scope: 'this', endDate: null }),
    )
    const list = await november(s)
    expect(list.map((e) => e.endDate ?? e.date)).toEqual([
      '2026-11-04',
      '2026-11-10',
      '2026-11-18',
      '2026-11-25',
    ])
  })

  test('an installed phone’s edit, without the new fields, keeps the rule', async () => {
    const s = await seed()
    const id = await swim(s)
    const [first] = await november(s)
    const { endDate, repeat, occurrenceDate, ...old } = editOf(first, {
      title: 'Swim lessons',
    })
    void endDate
    void repeat
    void occurrenceDate
    await s.as.mutation(api.calendar.updateEvent, old)
    const row = await s.t.run((ctx) => ctx.db.get(id))
    expect(row?.repeat).toEqual(weekly)
    expect(row?.title).toBe('Swim lessons')
  })
})

describe('multi-day and overnight events (APP-331)', () => {
  test('a 5-day holiday and a night shift show on every day they run', async () => {
    const s = await seed()
    await s.as.mutation(api.calendar.addCalendarEvent, {
      groupSlug: slug,
      calendarId: s.calendar,
      title: 'Holiday',
      date: '2026-10-29',
      endDate: '2026-11-02',
      allDay: true,
      idempotencyKey: crypto.randomUUID(),
    })
    await s.as.mutation(api.calendar.addCalendarEvent, {
      groupSlug: slug,
      calendarId: s.calendar,
      title: 'Night shift',
      date: '2026-11-05',
      endDate: '2026-11-06',
      startMinutes: 1320,
      endMinutes: 360,
      idempotencyKey: crypto.randomUUID(),
    })
    // The holiday started in October and still shows in November's window.
    expect((await november(s)).map((e) => [e.title, e.date, e.endDate])).toEqual(
      expect.arrayContaining([
        ['Holiday', '2026-10-29', '2026-11-02'],
        ['Night shift', '2026-11-05', '2026-11-06'],
      ]),
    )
  })

  test('refuses an end before the start', async () => {
    const s = await seed()
    await expect(
      s.as.mutation(api.calendar.addCalendarEvent, {
        groupSlug: slug,
        calendarId: s.calendar,
        title: 'Backwards',
        date: '2026-11-05',
        endDate: '2026-11-04',
        allDay: true,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toThrow('calendar:endBeforeStart')
  })

  test('an installed phone moving the start keeps the length', async () => {
    const s = await seed()
    const id = (await s.as.mutation(api.calendar.addCalendarEvent, {
      groupSlug: slug,
      calendarId: s.calendar,
      title: 'Holiday',
      date: '2026-12-21',
      endDate: '2026-12-25',
      allDay: true,
      idempotencyKey: crypto.randomUUID(),
    })) as Id<'calendarEvents'>
    await s.as.mutation(api.calendar.updateEvent, {
      groupSlug: slug,
      id,
      expectedRevision: 0,
      title: 'Holiday',
      calendarId: s.calendar,
      date: '2026-12-22',
      allDay: true,
      startMinutes: null,
      endMinutes: null,
      assigneeIds: [],
      location: null,
      notes: null,
    })
    const row = await s.t.run((ctx) => ctx.db.get(id))
    expect([row?.date, row?.endDate]).toEqual(['2026-12-22', '2026-12-26'])
  })
})
