import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice as asAlice,
  bob as asBob,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Event reminders and "you were added" (APP-333), asserted at Expo's door:
 * what counts is what `sendPush` posts and when. The clock is fixed at
 * Thursday 19 November 2026, 10:00 UTC, and the Group's zone is UTC unless a
 * test says otherwise, so a reminder's moment reads straight off its event.
 */

type Harness = ReturnType<typeof testConvex>

const NOW = Date.parse('2026-11-19T10:00:00Z')

interface Sent {
  to: string
  title: string
  body: string
  data: { url: string }
}

function stubExpo() {
  const sent: (Sent & { at: number })[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/push/send')) {
        const body = JSON.parse(String(init.body)) as Sent[]
        const data = body.map((message, index) => {
          sent.push({ ...message, at: Date.now() })
          return { status: 'ok', id: `t-${sent.length}-${index}` }
        })
        return Response.json({ data })
      }
      return Response.json({ data: {} })
    }),
  )
  return sent
}

const token = (name: string) => `ExponentPushToken[${name}]`

interface World {
  alice: Id<'users'>
  bob: Id<'users'>
  groupId: Id<'groups'>
  calendarId: Id<'calendars'>
}

async function world(t: Harness, timeZone = 'UTC'): Promise<World> {
  for (const who of [asAlice, asBob])
    await t.withIdentity(who).mutation(api.users.ensureUser, {})
  const w = await t.run(async (ctx) => {
    const ids = await Promise.all(
      [asAlice, asBob].map(async (who) => {
        const row = await ctx.db
          .query('users')
          .withIndex('by_clerkId', (q) => q.eq('clerkId', who.subject))
          .unique()
        if (!row) throw new Error('no user')
        return row._id
      }),
    )
    const [alice, bob] = ids as [Id<'users'>, Id<'users'>]
    const groupId = await seedGroup(ctx, { name: 'Household', slug: 'house' })
    await ctx.db.patch(groupId, { timeZone })
    await seedMember(ctx, groupId, alice, 'admin')
    await seedMember(ctx, groupId, bob)
    const calendarId = await ctx.db.insert('calendars', {
      groupId,
      name: 'Family',
      source: 'local',
      createdBy: alice,
    })
    return { alice, bob, groupId, calendarId }
  })
  for (const [who, name] of [
    [asAlice, 'a'],
    [asBob, 'b'],
  ] as const)
    await t.withIdentity(who).mutation(api.notifications.registerDevice, {
      token: token(name),
      platform: 'ios',
      locale: 'en',
    })
  return w
}

let keys = 0

async function addEvent(
  t: Harness,
  w: World,
  fields: {
    title?: string
    date?: string
    startMinutes?: number
    endMinutes?: number
    allDay?: boolean
    assigneeIds?: Id<'users'>[]
    location?: string
    repeat?: {
      unit: 'day' | 'week' | 'month' | 'year'
      every: number
      weekdays?: number[]
      ends: { never: true }
    }
  } = {},
  who = asAlice,
) {
  return (await t.withIdentity(who).mutation(api.calendar.addCalendarEvent, {
    groupSlug: 'house',
    calendarId: w.calendarId,
    title: fields.title ?? 'Swimming lesson',
    date: fields.date ?? '2026-11-21',
    ...(fields.allDay
      ? { allDay: true }
      : {
          startMinutes: fields.startMinutes ?? 9 * 60 + 30,
          endMinutes: fields.endMinutes ?? 10 * 60 + 15,
        }),
    assigneeIds: fields.assigneeIds ?? [w.bob],
    location: fields.location ?? 'Sports centre pool',
    repeat: fields.repeat,
    idempotencyKey: `00000000-0000-4000-8000-${String(++keys).padStart(12, '0')}`,
  })) as Id<'calendarEvents'>
}

async function queued(t: Harness) {
  return (
    await t.run(async (ctx) => ctx.db.query('scheduledNotifications').collect())
  ).filter((row) => row.payload.kind === 'eventReminder')
}

async function drain(t: Harness) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

async function update(
  t: Harness,
  id: Id<'calendarEvents'>,
  change: Partial<{
    date: string
    startMinutes: number
    assigneeIds: Id<'users'>[]
  }>,
  who = asAlice,
) {
  const event = await t.run(async (ctx) => ctx.db.get(id))
  if (!event) throw new Error('no event')
  return await t.withIdentity(who).mutation(api.calendar.updateEvent, {
    groupSlug: 'house',
    id,
    expectedRevision: event.revision ?? 0,
    title: event.title,
    calendarId: event.calendarId,
    date: change.date ?? event.date,
    allDay: event.allDay ?? false,
    startMinutes: change.startMinutes ?? event.startMinutes ?? null,
    endMinutes:
      change.startMinutes !== undefined
        ? change.startMinutes + 45
        : (event.endMinutes ?? null),
    assigneeIds: change.assigneeIds ?? event.assigneeIds ?? [],
    location: event.location ?? null,
    notes: event.notes ?? null,
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('who gets a reminder', () => {
  test('the person on the event gets one 15 minutes before, and the creator none', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w)

    const rows = await queued(t)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.userId).toBe(w.bob)
    expect(rows[0]?.at).toBe(Date.parse('2026-11-21T09:15:00Z'))
    expect(rows[0]?.dedupeKey).toBe(`event:${id}:reminder`)

    await drain(t)
    expect(sent.filter((m) => m.to === token('b')).at(-1)).toMatchObject({
      title: 'Swimming lesson · in 15 min',
      body: '09:30 · Sports centre pool',
      data: { url: `/g/house/calendar/${id}` },
    })
    expect(sent.some((m) => m.to === token('a'))).toBe(false)
  })

  test('the creator gets one when they set it for themselves', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await t.withIdentity(asAlice).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 60,
    })
    const alices = (await queued(t)).filter((row) => row.userId === w.alice)
    expect(alices.map((row) => row.at)).toEqual([
      Date.parse('2026-11-21T08:30:00Z'),
    ])
    expect(
      await t.withIdentity(asAlice).query(api.calendar.reminder, {
        groupSlug: 'house',
        eventId: id,
      }),
    ).toEqual({ setting: 60, personDefault: 15, assigned: false })
    // Bob's own reminder is untouched.
    expect(
      (await queued(t)).find((row) => row.userId === w.bob)?.at,
    ).toBe(Date.parse('2026-11-21T09:15:00Z'))
  })

  test('a person on the event can turn theirs off, and back to the default', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    const set = (minutes: number | 'off' | null) =>
      t.withIdentity(asBob).mutation(api.calendar.setReminder, {
        groupSlug: 'house',
        eventId: id,
        minutes,
      })
    await set('off')
    expect(await queued(t)).toEqual([])
    await set(null)
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-21T09:15:00Z'),
    ])
  })

  test('the personal default applies, in every event, and can be off', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w)
    await t
      .withIdentity(asBob)
      .mutation(api.notifications.setEventReminderDefault, { minutes: 30 })
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-21T09:00:00Z'),
    ])
    await t
      .withIdentity(asBob)
      .mutation(api.notifications.setEventReminderDefault, { minutes: 'off' })
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
    expect(await queued(t)).toEqual([])
    expect(
      (await t.withIdentity(asBob).query(api.notifications.settings, {}))
        ?.eventReminderDefault,
    ).toBe('off')
  })

  test('an all-day event has none unless set, then counts back from 08:00', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w, { allDay: true })
    expect(await queued(t)).toEqual([])
    await t.withIdentity(asBob).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 1440,
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-20T08:00:00Z'),
    ])
  })

  test('the event’s time is the Group’s wall clock', async () => {
    const t = testConvex()
    const w = await world(t, 'Europe/Amsterdam')
    stubExpo()
    await addEvent(t, w)
    // 09:15 in Amsterdam in November is 08:15 UTC.
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-21T08:15:00Z'),
    ])
  })

  test('a reminder one minute ahead arrives a minute later and opens the event', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w, {
      date: '2026-11-19',
      startMinutes: 10 * 60 + 16,
      endMinutes: 11 * 60,
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([NOW + 60_000])
    await drain(t)
    const reminder = sent.find((m) => m.title.endsWith('in 15 min'))
    expect(reminder).toMatchObject({
      to: token('b'),
      data: { url: `/g/house/calendar/${id}` },
    })
  })

  test('a reminder whose moment has gone is not queued', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w, { date: '2026-11-19', startMinutes: 10 * 60 + 5 })
    expect(await queued(t)).toEqual([])
  })

  test('only a Member of the event’s Group may set one', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await t.run(async (ctx) => {
      const membership = await ctx.db
        .query('memberships')
        .withIndex('by_user', (q) => q.eq('userId', w.bob))
        .unique()
      if (membership) await ctx.db.delete(membership._id)
    })
    await expect(
      t.withIdentity(asBob).mutation(api.calendar.setReminder, {
        groupSlug: 'house',
        eventId: id,
        minutes: 5,
      }),
    ).rejects.toThrow()
  })

  test('a reminder must be minutes from 0 to a week', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    for (const minutes of [-1, 2.5, 7 * 1440 + 1])
      await expect(
        t.withIdentity(asBob).mutation(api.calendar.setReminder, {
          groupSlug: 'house',
          eventId: id,
          minutes,
        }),
      ).rejects.toThrow('That is not a reminder')
  })
})

describe('you were added', () => {
  test('somebody put on an event by someone else is told who and what', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w, { title: 'Parents’ evening' })
    await drain(t)
    expect(sent.find((m) => m.title === 'Alice added you')).toMatchObject({
      to: token('b'),
      body: 'Parents’ evening · Sat 21 Nov 09:30',
      data: { url: `/g/house/calendar/${id}` },
    })
  })

  test('nobody is told about putting themselves on it, or being on it already', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w, { assigneeIds: [w.alice] })
    await update(t, id, { assigneeIds: [w.alice] })
    await drain(t)
    expect(sent.filter((m) => m.title.endsWith('added you'))).toEqual([])
    await update(t, id, { assigneeIds: [w.alice, w.bob] })
    await update(t, id, { startMinutes: 11 * 60 })
    await drain(t)
    expect(sent.filter((m) => m.title.endsWith('added you'))).toHaveLength(1)
  })

  test('the switch silences it', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    await t.withIdentity(asBob).mutation(api.notifications.setSwitch, {
      name: 'eventAssignments',
      enabled: false,
    })
    await addEvent(t, w)
    await drain(t)
    expect(sent.filter((m) => m.title.endsWith('added you'))).toEqual([])
  })
})

describe('changes to the event', () => {
  test('moving it moves the reminder', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await update(t, id, { date: '2026-11-22', startMinutes: 14 * 60 })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-22T13:45:00Z'),
    ])
  })

  test('taking somebody off it cancels theirs', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await update(t, id, { assigneeIds: [] })
    expect(await queued(t)).toEqual([])
  })

  test('deleting it cancels every reminder and forgets the choices', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w)
    await t.withIdentity(asAlice).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 5,
    })
    await t.withIdentity(asAlice).mutation(api.calendar.removeCalendarEvent, {
      groupSlug: 'house',
      id,
    })
    expect(await queued(t)).toEqual([])
    expect(
      await t.run(async (ctx) =>
        ctx.db.query('calendarEventReminders').collect(),
      ),
    ).toEqual([])
    // The open screen shows it gone, not an error.
    expect(
      await t.withIdentity(asAlice).query(api.calendar.reminder, {
        groupSlug: 'house',
        eventId: id,
      }),
    ).toBeNull()
    await drain(t)
    expect(sent.filter((m) => m.title.includes('Swimming lesson'))).toEqual([])
  })

  test('removing its calendar cancels them too', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w)
    await t.withIdentity(asAlice).mutation(api.calendar.removeCalendar, {
      groupSlug: 'house',
      id: w.calendarId,
    })
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
    expect(await queued(t)).toEqual([])
  })
})

describe('repeating events', () => {
  test('only the next occurrence is queued, and the one after follows it', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w, {
      repeat: { unit: 'week', every: 1, weekdays: [6], ends: { never: true } },
    })
    const first = await queued(t)
    expect(first).toHaveLength(1)
    expect(first[0]?.at).toBe(Date.parse('2026-11-21T09:15:00Z'))
    expect(first[0]?.payload.target).toEqual({
      type: 'event',
      id,
      occurrenceDate: '2026-11-21',
    })

    // Run up to and past Saturday's reminder only.
    await vi.advanceTimersByTimeAsync(
      Date.parse('2026-11-21T09:16:00Z') - NOW,
    )
    await t.finishInProgressScheduledFunctions()
    expect(sent.filter((m) => m.title.endsWith('in 15 min'))).toHaveLength(1)
    const next = await queued(t)
    expect(next.map((row) => row.at)).toEqual([
      Date.parse('2026-11-28T09:15:00Z'),
    ])
  })

  test('being added to one occurrence names that day; to the series, no day', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w, {
      assigneeIds: [],
      repeat: { unit: 'week', every: 1, weekdays: [6], ends: { never: true } },
    })
    const event = await t.run(async (ctx) => ctx.db.get(id))
    await t.withIdentity(asAlice).mutation(api.calendar.updateEvent, {
      groupSlug: 'house',
      id,
      expectedRevision: event?.revision ?? 0,
      occurrenceDate: '2026-12-12',
      scope: 'this',
      title: 'Swimming lesson',
      calendarId: w.calendarId,
      date: '2026-12-12',
      allDay: false,
      startMinutes: 9 * 60 + 30,
      endMinutes: 10 * 60 + 15,
      assigneeIds: [w.bob],
      location: null,
      notes: null,
    })
    expect(
      await t.withIdentity(asBob).query(api.calendar.reminder, {
        groupSlug: 'house',
        eventId: id,
      }),
    ).toMatchObject({ assigned: true })
    await update(t, id, { assigneeIds: [w.alice] })
    // Only the notices: a repeat's reminders would run on forever.
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
    expect(
      sent.filter((m) => m.title === 'Alice added you').map((m) => m.body),
    ).toEqual(['Swimming lesson · Sat 12 Dec 09:30'])
    const series = await addEvent(t, w, {
      title: 'Choir',
      repeat: { unit: 'week', every: 1, weekdays: [6], ends: { never: true } },
    })
    // Only the notices: a repeat's reminders would run on forever.
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
    expect(
      sent.find((m) => m.title === 'Alice added you' && m.body.startsWith('Choir')),
    ).toMatchObject({ body: 'Choir', data: { url: `/g/house/calendar/${series}` } })
  })

  test('a repeat every three years still finds its next one', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w, {
      date: '2025-12-25',
      repeat: { unit: 'year', every: 3, ends: { never: true } },
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2028-12-25T09:15:00Z'),
    ])
  })

  test('a repeat every 18 months still finds its next one', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w, {
      date: '2026-11-01',
      repeat: { unit: 'month', every: 18, ends: { never: true } },
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2028-05-01T09:15:00Z'),
    ])
  })

  test('a daily repeat that starts in two years finds its first one', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w, {
      date: '2028-12-01',
      repeat: { unit: 'day', every: 1, ends: { never: true } },
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2028-12-01T09:15:00Z'),
    ])
  })

  /** Edit one occurrence on its own: its day and who is on it. */
  async function editOne(
    t: Harness,
    w: World,
    id: Id<'calendarEvents'>,
    occurrenceDate: string,
    date: string,
    assigneeIds: Id<'users'>[],
  ) {
    const event = await t.run(async (ctx) => ctx.db.get(id))
    await t.withIdentity(asAlice).mutation(api.calendar.updateEvent, {
      groupSlug: 'house',
      id,
      expectedRevision: event?.revision ?? 0,
      occurrenceDate,
      scope: 'this',
      title: 'Swimming lesson',
      calendarId: w.calendarId,
      date,
      allDay: false,
      startMinutes: 9 * 60 + 30,
      endMinutes: 10 * 60 + 15,
      assigneeIds,
      location: null,
      notes: null,
    })
  }

  test('a future series whose first one moved earlier finds that one', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w, {
      date: '2028-12-01',
      repeat: { unit: 'day', every: 1, ends: { never: true } },
    })
    await editOne(t, w, id, '2028-12-01', '2028-11-28', [w.bob])
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2028-11-28T09:15:00Z'),
    ])
  })

  test('somebody on one far occurrence only is reminded of it', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w, {
      assigneeIds: [],
      repeat: { unit: 'week', every: 1, weekdays: [6], ends: { never: true } },
    })
    await editOne(t, w, id, '2028-06-03', '2028-06-03', [w.bob])
    // One moved too, past the horizon: its new day is the one reminded.
    await editOne(t, w, id, '2028-03-04', '2028-03-06', [w.bob])
    const bobs = (await queued(t)).filter((row) => row.userId === w.bob)
    expect(bobs.map((row) => row.at)).toEqual([
      Date.parse('2028-03-06T09:15:00Z'),
    ])
  })

  test('a default send for somebody taken off it since is not delivered', async () => {
    const t = testConvex()
    const w = await world(t)
    const sent = stubExpo()
    const id = await addEvent(t, w)
    await t.withIdentity(asAlice).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 15,
    })
    expect((await queued(t)).map((row) => row.userId).sort()).toEqual(
      [w.alice, w.bob].sort(),
    )
    // Taken off without a resync, the way leaving the Group does. A time
    // chosen for oneself still arrives: Alice is not on it either.
    await t.run(async (ctx) => ctx.db.patch(id, { assigneeIds: [] }))
    await drain(t)
    const reminders = sent.filter((m) => m.title.includes('in 15 min'))
    expect(reminders.map((m) => m.to)).toEqual([token('a')])
  })

  test('an occurrence deleted on its own is skipped', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w, {
      repeat: { unit: 'week', every: 1, weekdays: [6], ends: { never: true } },
    })
    await t.withIdentity(asAlice).mutation(api.calendar.removeCalendarEvent, {
      groupSlug: 'house',
      id,
      occurrenceDate: '2026-11-21',
      scope: 'this',
    })
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-28T09:15:00Z'),
    ])
  })
})

describe('leaving and deleting', () => {
  test('account deletion and the export know the table', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await t.withIdentity(asBob).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 30,
    })
    const rows = await t.run(async (ctx) =>
      ctx.db
        .query('calendarEventReminders')
        .withIndex('by_user', (q) => q.eq('userId', w.bob))
        .collect(),
    )
    expect(rows.map((row) => row.minutes)).toEqual([30])
  })

  test('leaving the Group takes their choices and sends with them', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    const id = await addEvent(t, w)
    await t.withIdentity(asBob).mutation(api.calendar.setReminder, {
      groupSlug: 'house',
      eventId: id,
      minutes: 30,
    })
    expect((await queued(t)).map((row) => row.userId)).toEqual([w.bob])
    await t.withIdentity(asBob).mutation(api.groups.leaveGroup, {
      groupId: w.groupId,
    })
    const rows = await t.run(async (ctx) =>
      ctx.db
        .query('calendarEventReminders')
        .withIndex('by_user', (q) => q.eq('userId', w.bob))
        .collect(),
    )
    expect(rows).toEqual([])
    expect(await queued(t)).toEqual([])
  })
})

describe('backfillEventReminders', () => {
  test('queues what events stored before reminders lack, once', async () => {
    const t = testConvex()
    const w = await world(t)
    stubExpo()
    await addEvent(t, w)
    await addEvent(t, w, { date: '2026-11-01' })
    // Stored before APP-333: no send queued.
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query('scheduledNotifications').collect())
        await ctx.db.delete(row._id)
    })
    const run = (args: { apply?: boolean; cursor?: string | null }) =>
      t.mutation(internal.maintenance.backfillEventReminders, {
        ...args,
        batch: 1,
      })
    const dry = await run({})
    expect(dry).toMatchObject({ apply: false, scanned: 1, more: true })
    const dryNext = await run({ cursor: dry.cursor })
    expect(dry.missing + dryNext.missing).toBe(1)
    expect(await queued(t)).toHaveLength(0)

    let cursor: string | null = null
    let total = 0
    for (;;) {
      const page = await run({ apply: true, cursor })
      total += page.queued
      if (!page.more) break
      cursor = page.cursor
    }
    expect(total).toBe(1)
    expect((await queued(t)).map((row) => row.at)).toEqual([
      Date.parse('2026-11-21T09:15:00Z'),
    ])
    const again = await run({})
    const againNext = await run({ cursor: again.cursor })
    expect(again.missing + againNext.missing).toBe(0)
  })
})
