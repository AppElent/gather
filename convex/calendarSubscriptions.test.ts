import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  GOOGLE_EXPORT,
  SCHOOL_HOLIDAYS,
} from '../packages/core/src/__fixtures__/ics/feeds'
import { seedGroup, seedMember, testConvex } from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

const alice = { subject: 'sub_alice', name: 'Alice', email: 'a@example.com' }
const bob = { subject: 'sub_bob', name: 'Bob', email: 'b@example.com' }
const mallory = { subject: 'sub_mallory', name: 'Mallory', email: 'm@example.com' }

const SECRET = 'private-abc123def456ghi789'
const GOOGLE_URL = `https://calendar.google.com/calendar/ical/family%40gmail.com/${SECRET}/basic.ics`
const SCHOOL_URL = 'webcal://www.schoolvakanties.nl/regio-midden.ics'

/** Today in these tests: the feeds' events are all ahead of it. */
const NOW = Date.UTC(2026, 10, 29, 9, 0)

let feeds: Record<string, () => Response>
const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input)
  const reply = feeds[url]
  if (!reply) throw new TypeError('fetch failed')
  return reply()
})

const ics = (text: string, headers: Record<string, string> = {}) => () =>
  new Response(text, {
    status: 200,
    headers: { 'content-type': 'text/calendar', ...headers },
  })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  feeds = {
    [GOOGLE_URL]: ics(GOOGLE_EXPORT, { etag: '"v1"' }),
    'https://www.schoolvakanties.nl/regio-midden.ics': ics(SCHOOL_HOLIDAYS),
  }
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', { clerkId: alice.subject, name: alice.name, email: alice.email })
    const bobId = await ctx.db.insert('users', { clerkId: bob.subject, name: bob.name, email: bob.email })
    await ctx.db.insert('users', { clerkId: mallory.subject, name: mallory.name, email: mallory.email })
    const group = await seedGroup(ctx, {
      name: 'Home',
      slug: 'sub-home',
      timeZone: 'Europe/Amsterdam',
    })
    await seedMember(ctx, group, aliceId, 'admin')
    await seedMember(ctx, group, bobId, 'member')
    const local = await ctx.db.insert('calendars', {
      groupId: group,
      name: 'Family',
      source: 'local',
      createdBy: aliceId,
    })
    return { aliceId, bobId, group, local }
  })
  return { t, ...ids }
}

const refusalOf = async (work: Promise<unknown>) => {
  try {
    await work
  } catch (caught) {
    return (caught as { data?: { kind?: string } }).data?.kind
  }
  throw new Error('expected a refusal')
}

/** Run the reminder job a refresh schedules, and nothing queued later. */
async function settle(t: Awaited<ReturnType<typeof seed>>['t']) {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await t.finishInProgressScheduledFunctions()
}

async function subscribeGoogle(t: Awaited<ReturnType<typeof seed>>['t']) {
  return await t.withIdentity(alice).action(api.calendarSubscriptions.subscribe, {
    groupSlug: 'sub-home',
    name: 'Werk',
    url: GOOGLE_URL,
  })
}

describe('subscribing', () => {
  test('a preview says what the link holds and stores nothing', async () => {
    const { t } = await seed()
    const preview = await t
      .withIdentity(alice)
      .action(api.calendarSubscriptions.preview, { groupSlug: 'sub-home', url: SCHOOL_URL })
    expect(preview).toEqual({ eventCount: 4, firstDate: '2026-12-19', lastDate: '2027-08-30' })
    const calendars = await t.run((ctx) => ctx.db.query('calendars').collect())
    expect(calendars).toHaveLength(1)
  })

  test('a webcal link becomes a subscription calendar with its events', async () => {
    const { t, group } = await seed()
    const calendarId = await t.withIdentity(alice).action(api.calendarSubscriptions.subscribe, {
      groupSlug: 'sub-home',
      name: 'School',
      url: SCHOOL_URL,
      color: 'tasting',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://www.schoolvakanties.nl/regio-midden.ics',
      expect.objectContaining({ redirect: 'manual' }),
    )
    const calendar = await t.run((ctx) => ctx.db.get(calendarId))
    expect(calendar).toMatchObject({
      groupId: group,
      name: 'School',
      source: 'subscription',
      color: 'tasting',
      subscription: { lastSyncedAt: NOW, eventCount: 4 },
    })
    const events = await t.withIdentity(bob).query(api.calendar.listOccurrences, {
      groupSlug: 'sub-home',
      calendarId,
      from: '2026-12-01',
      toExclusive: '2027-01-31',
    })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      title: 'Kerstvakantie',
      date: '2026-12-19',
      endDate: '2027-01-03',
      allDay: true,
      readOnly: true,
    })
  })

  test('a repeating Google series, with its skipped and moved occurrences', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const week = await t.withIdentity(alice).query(api.calendar.listOccurrences, {
      groupSlug: 'sub-home',
      calendarId,
      from: '2026-12-07',
      toExclusive: '2026-12-14',
    })
    const standups = week.filter(({ title }) => title.startsWith('Stand-up'))
    expect(standups.map(({ date, startMinutes, title }) => ({ date, startMinutes, title }))).toEqual([
      { date: '2026-12-07', startMinutes: 555, title: 'Stand-up' },
      { date: '2026-12-09', startMinutes: 660, title: 'Stand-up (later)' },
    ])
    const later = await t.withIdentity(alice).query(api.calendar.listOccurrences, {
      groupSlug: 'sub-home',
      calendarId,
      from: '2026-12-28',
      toExclusive: '2026-12-31',
    })
    // 28 December was skipped (EXDATE); the Wednesday after is there.
    expect(later.filter(({ title }) => title === 'Stand-up').map(({ date }) => date)).toEqual([
      '2026-12-30',
    ])
  })

  test('the link never leaves the server: Members see only its end', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const page = await t.withIdentity(bob).query(api.calendar.listCalendars, {
      groupSlug: 'sub-home',
      paginationOpts: { numItems: 10, cursor: null },
    })
    const subscription = page.page.find(({ _id }) => _id === calendarId)!
    expect(subscription.subscription).toEqual({
      eventCount: 4,
      lastSyncedAt: NOW,
      lastError: undefined,
      feedHint: 'calendar.google.com/…/basic.ics',
    })
    expect(JSON.stringify(page)).not.toContain(SECRET)
    const event = await t.withIdentity(bob).query(api.calendar.listOccurrences, {
      groupSlug: 'sub-home',
      calendarId,
      from: '2026-12-01',
      toExclusive: '2026-12-31',
    })
    expect(JSON.stringify(event)).not.toContain(SECRET)
  })

  test('nobody outside the Group can subscribe, preview or refresh', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    fetchMock.mockClear()
    await expect(
      t.withIdentity(mallory).action(api.calendarSubscriptions.preview, { groupSlug: 'sub-home', url: GOOGLE_URL }),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(mallory).action(api.calendarSubscriptions.subscribe, {
        groupSlug: 'sub-home',
        name: 'X',
        url: GOOGLE_URL,
      }),
    ).rejects.toThrow()
    await expect(
      t.withIdentity(mallory).action(api.calendarSubscriptions.refresh, { groupSlug: 'sub-home', calendarId }),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a Group keeps at most ten subscriptions', async () => {
    const { t, group, aliceId } = await seed()
    await t.run(async (ctx) => {
      for (let i = 0; i < 10; i++)
        await ctx.db.insert('calendars', {
          groupId: group,
          name: `Feed ${i}`,
          source: 'subscription',
          createdBy: aliceId,
        })
    })
    expect(await refusalOf(subscribeGoogle(t))).toBe('calendar:too-many-subscriptions')
  })
})

describe('fetching refuses private and local addresses', () => {
  test.each([
    'http://www.schoolvakanties.nl/feed.ics',
    'https://127.0.0.1/feed.ics',
    'https://localhost/feed.ics',
    'https://localhost./feed.ics',
    'https://metadata.google.internal./computeMetadata/v1/',
    'webcal://10.0.0.8/feed.ics',
    'https://192.168.1.10/feed.ics',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/feed.ics',
    'https://[::ffff:127.0.0.1]/feed.ics',
    'https://2130706433/feed.ics',
    'https://0x7f.0.0.1/feed.ics',
    'https://100.64.0.1/feed.ics',
    'https://nas/feed.ics',
    'https://printer.local/feed.ics',
    'https://user:pass@calendar.example.com/feed.ics',
    'file:///etc/passwd',
    'not a link',
  ])('%s is not fetched', async (url) => {
    const { t } = await seed()
    expect(
      await refusalOf(
        t.withIdentity(alice).action(api.calendarSubscriptions.preview, { groupSlug: 'sub-home', url }),
      ),
    ).toBe('calendar:feed-invalid-url')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a redirect to a private address is not followed', async () => {
    const { t } = await seed()
    feeds['https://feeds.example.com/club.ics'] = () =>
      new Response(null, { status: 302, headers: { location: 'https://192.168.0.1/admin' } })
    expect(
      await refusalOf(
        t.withIdentity(alice).action(api.calendarSubscriptions.preview, {
          groupSlug: 'sub-home',
          url: 'https://feeds.example.com/club.ics',
        }),
      ),
    ).toBe('calendar:feed-unreachable')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('a feed over the size limit is refused', async () => {
    const { t } = await seed()
    feeds['https://feeds.example.com/huge.ics'] = ics('BEGIN:VCALENDAR\r\n'.padEnd(6 * 1024 * 1024, 'x'))
    expect(
      await refusalOf(
        t.withIdentity(alice).action(api.calendarSubscriptions.preview, {
          groupSlug: 'sub-home',
          url: 'https://feeds.example.com/huge.ics',
        }),
      ),
    ).toBe('calendar:feed-too-large')
  })

  test('a page that is not a calendar is refused', async () => {
    const { t } = await seed()
    feeds['https://feeds.example.com/page'] = ics('<html>Hello</html>')
    expect(
      await refusalOf(
        t.withIdentity(alice).action(api.calendarSubscriptions.subscribe, {
          groupSlug: 'sub-home',
          name: 'Club',
          url: 'https://feeds.example.com/page',
        }),
      ),
    ).toBe('calendar:feed-not-calendar')
  })
})

describe('imported events are read-only', () => {
  async function withEvent() {
    const seeded = await seed()
    const calendarId = await subscribeGoogle(seeded.t)
    const [event] = await seeded.t.run((ctx) =>
      ctx.db
        .query('calendarEvents')
        .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
        .collect(),
    )
    return { ...seeded, calendarId, event: event! }
  }

  test('no event is added to a subscription', async () => {
    const { t, calendarId } = await withEvent()
    expect(
      await refusalOf(
        t.withIdentity(alice).mutation(api.calendar.addCalendarEvent, {
          groupSlug: 'sub-home',
          calendarId,
          title: 'Mine',
          date: '2026-12-01',
          idempotencyKey: '00000000-0000-4000-8000-000000000001',
        }),
      ),
    ).toBe('calendar:read-only')
  })

  test('an imported event is not edited, moved out or deleted', async () => {
    const { t, event, local } = await withEvent()
    const edit = {
      groupSlug: 'sub-home',
      id: event._id,
      expectedRevision: event.revision ?? 0,
      title: 'Changed',
      calendarId: event.calendarId,
      date: event.date,
      allDay: true,
      startMinutes: null,
      endMinutes: null,
      assigneeIds: [],
      location: null,
      notes: null,
    }
    expect(await refusalOf(t.withIdentity(alice).mutation(api.calendar.updateEvent, edit))).toBe(
      'calendar:read-only',
    )
    expect(
      await refusalOf(t.withIdentity(alice).mutation(api.calendar.updateEvent, { ...edit, calendarId: local })),
    ).toBe('calendar:read-only')
    expect(
      await refusalOf(
        t.withIdentity(alice).mutation(api.calendar.removeCalendarEvent, { groupSlug: 'sub-home', id: event._id }),
      ),
    ).toBe('calendar:read-only')
  })

  test('nor is a local event moved into a subscription', async () => {
    const { t, calendarId, local } = await withEvent()
    const id = await t.withIdentity(alice).mutation(api.calendar.addCalendarEvent, {
      groupSlug: 'sub-home',
      calendarId: local,
      title: 'Dentist',
      date: '2026-12-02',
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
    })
    expect(
      await refusalOf(
        t.withIdentity(alice).mutation(api.calendar.updateEvent, {
          groupSlug: 'sub-home',
          id: id as Id<'calendarEvents'>,
          expectedRevision: 0,
          title: 'Dentist',
          calendarId,
          date: '2026-12-02',
          allDay: true,
          startMinutes: null,
          endMinutes: null,
          assigneeIds: [],
          location: null,
          notes: null,
        }),
      ),
    ).toBe('calendar:read-only')
  })

  test('its colour can still be changed, and hiding it is a private choice', async () => {
    const { t, calendarId } = await withEvent()
    await t.withIdentity(bob).mutation(api.calendar.updateCalendar, { groupSlug: 'sub-home', id: calendarId, color: 'money' })
    await t.withIdentity(bob).mutation(api.calendar.setCalendarVisibility, {
      groupSlug: 'sub-home',
      calendarId,
      visible: false,
    })
    expect((await t.withIdentity(bob).query(api.calendar.preferences, { groupSlug: 'sub-home' })).hiddenCalendarIds).toEqual([calendarId])
    expect((await t.withIdentity(alice).query(api.calendar.preferences, { groupSlug: 'sub-home' })).hiddenCalendarIds).toEqual([])
  })
})

describe('refreshing', () => {
  const titles = async (t: Awaited<ReturnType<typeof seed>>['t'], calendarId: Id<'calendars'>) =>
    (
      await t.run((ctx) =>
        ctx.db
          .query('calendarEvents')
          .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
          .collect(),
      )
    )
      .map(({ title }) => title)
      .sort()

  test('updates events by their UID, adds new ones and drops the ones gone', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const before = await t.run((ctx) =>
      ctx.db
        .query('calendarEvents')
        .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
        .filter((q) => q.eq(q.field('externalUid'), 'call-5678@google.com'))
        .unique(),
    )
    vi.setSystemTime(NOW + 3_600_000)
    feeds[GOOGLE_URL] = ics(
      GOOGLE_EXPORT.replace('SUMMARY:Call with the New York office', 'SUMMARY:Call (moved)')
        .replace(/BEGIN:VEVENT\r\nDTSTART;TZID=Europe\/Amsterdam:20261208T190000[\s\S]*?END:VEVENT\r\n/, '')
        .replace(
          'END:VCALENDAR',
          'BEGIN:VEVENT\r\nUID:new-1@google.com\r\nDTSTART;VALUE=DATE:20261224\r\nSUMMARY:Kerstavond\r\nEND:VEVENT\r\nEND:VCALENDAR',
        ),
      { etag: '"v2"' },
    )
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    expect(await titles(t, calendarId)).toEqual(['Call (moved)', 'Kerstavond', 'NY sync', 'Stand-up'])
    const after = await t.run((ctx) => ctx.db.get(before!._id))
    expect(after).toMatchObject({ title: 'Call (moved)', revision: 1 })
    const calendar = await t.run((ctx) => ctx.db.get(calendarId))
    expect(calendar?.subscription).toEqual({ lastSyncedAt: NOW + 3_600_000, eventCount: 4 })
    // It asked whether the feed had changed since the last one.
    expect(fetchMock).toHaveBeenLastCalledWith(
      GOOGLE_URL,
      expect.objectContaining({ headers: expect.objectContaining({ 'If-None-Match': '"v1"' }) }),
    )
  })

  test('an event the feed drops takes its personal reminders with it (APP-333)', async () => {
    const { t, bobId } = await seed()
    const calendarId = await subscribeGoogle(t)
    const board = await t.run((ctx) =>
      ctx.db
        .query('calendarEvents')
        .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
        .filter((q) => q.eq(q.field('externalUid'), 'board-9@google.com'))
        .unique(),
    )
    await t.withIdentity(bob).mutation(api.calendar.setReminder, {
      groupSlug: 'sub-home',
      eventId: board!._id,
      minutes: 30,
    })
    const reminders = () =>
      t.run(async (ctx) => ({
        rows: await ctx.db
          .query('calendarEventReminders')
          .withIndex('by_user', (q) => q.eq('userId', bobId))
          .collect(),
        sends: (await ctx.db.query('scheduledNotifications').collect()).filter(
          (row) => row.payload.kind === 'eventReminder',
        ),
      }))
    expect((await reminders()).sends).toHaveLength(1)
    vi.setSystemTime(NOW + 3_600_000)
    feeds[GOOGLE_URL] = ics(
      GOOGLE_EXPORT.replace(
        /BEGIN:VEVENT\r\nDTSTART;TZID=Europe\/Amsterdam:20261208T190000[\s\S]*?END:VEVENT\r\n/,
        '',
      ),
      { etag: '"v2"' },
    )
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    await settle(t)
    expect(await reminders()).toEqual({ rows: [], sends: [] })
  })

  test('the reminder job pages through what is left (APP-333)', async () => {
    const { t, bobId } = await seed()
    const calendarId = await subscribeGoogle(t)
    const events = await t.run((ctx) =>
      ctx.db
        .query('calendarEvents')
        .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
        .take(2),
    )
    for (const event of events)
      await t.withIdentity(bob).mutation(api.calendar.setReminder, {
        groupSlug: 'sub-home',
        eventId: event._id,
        minutes: 30,
      })
    const rows = () =>
      t.run(
        async (ctx) =>
          (
            await ctx.db
              .query('calendarEventReminders')
              .withIndex('by_user', (q) => q.eq('userId', bobId))
              .collect()
          ).length,
      )
    await t.mutation(internal.calendarSubscriptions.syncFeedReminders, {
      changed: [],
      dropped: events.map((event) => event._id),
      batch: 1,
    })
    expect(await rows()).toBe(1)
    await settle(t)
    expect(await rows()).toBe(0)
  })

  test('an event the feed moves moves its personal reminders (APP-333)', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const board = await t.run((ctx) =>
      ctx.db
        .query('calendarEvents')
        .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
        .filter((q) => q.eq(q.field('externalUid'), 'board-9@google.com'))
        .unique(),
    )
    await t.withIdentity(bob).mutation(api.calendar.setReminder, {
      groupSlug: 'sub-home',
      eventId: board!._id,
      minutes: 30,
    })
    const sends = async () =>
      (await t.run((ctx) => ctx.db.query('scheduledNotifications').collect()))
        .filter((row) => row.payload.kind === 'eventReminder')
        .map((row) => row.at)
    expect(await sends()).toEqual([Date.parse('2026-12-08T17:30:00Z')])
    vi.setSystemTime(NOW + 3_600_000)
    feeds[GOOGLE_URL] = ics(
      GOOGLE_EXPORT.replace(
        'DTSTART;TZID=Europe/Amsterdam:20261208T190000',
        'DTSTART;TZID=Europe/Amsterdam:20261208T200000',
      ).replace(
        'DTEND;TZID=Europe/Amsterdam:20261208T200000',
        'DTEND;TZID=Europe/Amsterdam:20261208T210000',
      ),
      { etag: '"v2"' },
    )
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    await settle(t)
    expect(await sends()).toEqual([Date.parse('2026-12-08T18:30:00Z')])
  })

  test('an unchanged feed writes no event again', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const before = await t.run((ctx) => ctx.db.query('calendarEvents').collect())
    vi.setSystemTime(NOW + 3_600_000)
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    const after = await t.run((ctx) => ctx.db.query('calendarEvents').collect())
    expect(after).toEqual(before)
    const exceptions = await t.run((ctx) => ctx.db.query('calendarEventExceptions').collect())
    expect(exceptions).toHaveLength(2)
  })

  test('a failed refresh keeps the last events and says when they are from', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    const before = await titles(t, calendarId)
    vi.setSystemTime(NOW + 3_600_000)
    feeds[GOOGLE_URL] = () => new Response('Server error', { status: 500 })
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    expect(await titles(t, calendarId)).toEqual(before)
    const page = await t.withIdentity(alice).query(api.calendar.listCalendars, {
      groupSlug: 'sub-home',
      paginationOpts: { numItems: 10, cursor: null },
    })
    expect(page.page.find(({ _id }) => _id === calendarId)?.subscription).toMatchObject({
      lastSyncedAt: NOW,
      lastError: 'unreachable',
    })
    // The next good one clears it.
    vi.setSystemTime(NOW + 7_200_000)
    feeds[GOOGLE_URL] = ics(GOOGLE_EXPORT)
    await t.withIdentity(bob).action(api.calendarSubscriptions.refresh, { groupSlug: 'sub-home', calendarId })
    const calendar = await t.run((ctx) => ctx.db.get(calendarId))
    expect(calendar?.subscription).toEqual({ lastSyncedAt: NOW + 7_200_000, eventCount: 4 })
  })

  test('a Retry right after another does not fetch again', async () => {
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    fetchMock.mockClear()
    await t.withIdentity(alice).action(api.calendarSubscriptions.refresh, { groupSlug: 'sub-home', calendarId })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('the hourly run refreshes every subscription', async () => {
    vi.useRealTimers()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const { t } = await seed()
    const google = await subscribeGoogle(t)
    const school = await t.withIdentity(alice).action(api.calendarSubscriptions.subscribe, {
      groupSlug: 'sub-home',
      name: 'School',
      url: SCHOOL_URL,
    })
    vi.setSystemTime(NOW + 3_600_000)
    fetchMock.mockClear()
    await t.mutation(internal.calendarSubscriptions.refreshAll, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const calendars = await t.run((ctx) => Promise.all([ctx.db.get(google), ctx.db.get(school)]))
    for (const calendar of calendars)
      expect(calendar?.subscription?.lastSyncedAt).toBeGreaterThanOrEqual(NOW + 3_600_000)
  })
})

describe('removing a subscription', () => {
  test('deletes its link, its events and their exceptions', async () => {
    vi.useRealTimers()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const { t } = await seed()
    const calendarId = await subscribeGoogle(t)
    await t.withIdentity(bob).mutation(api.calendar.removeCalendar, { groupSlug: 'sub-home', id: calendarId })
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const left = await t.run(async (ctx) => ({
      feeds: await ctx.db.query('calendarFeeds').collect(),
      events: await ctx.db.query('calendarEvents').collect(),
      exceptions: await ctx.db.query('calendarEventExceptions').collect(),
    }))
    expect(left).toEqual({ feeds: [], events: [], exceptions: [] })
    // A refresh that was under way finds nothing to write to.
    await t.action(internal.calendarSubscriptions.refreshFeed, { calendarId })
    expect(await t.run((ctx) => ctx.db.query('calendarEvents').collect())).toEqual([])
  })
})
