import { describe, expect, test } from 'vitest'
import { GOOGLE_EXPORT, SCHOOL_HOLIDAYS } from './__fixtures__/ics/feeds'
import { importIcs, parseDuration, parseIcs, parseTime, zoneOf } from './ics'

const options: {
  timeZone: string
  from: string
  limit: number
  untitled: string
  today?: string
} = {
  timeZone: 'Europe/Amsterdam',
  from: '2026-06-01',
  limit: 1000,
  untitled: 'School',
}

function imported(text: string, overrides: Partial<typeof options> = {}) {
  const parsed = parseIcs(text)
  if (!parsed) throw new Error('not a calendar')
  return importIcs(parsed, { ...options, ...overrides })
}

describe('parseIcs', () => {
  test('is null for text that is not a calendar', () => {
    expect(parseIcs('<html><body>Not found</body></html>')).toBeNull()
  })

  test('reads times as the feed wrote them', () => {
    expect(parseTime('20261219')).toEqual({ kind: 'date', date: '2026-12-19' })
    expect(parseTime('20261203T150000Z')).toEqual({
      kind: 'utc',
      at: Date.UTC(2026, 11, 3, 15, 0, 0),
    })
    expect(parseTime('20261130T091500', { TZID: 'Europe/Amsterdam' })).toEqual({
      kind: 'local',
      date: '2026-11-30',
      minutes: 555,
      tzid: 'Europe/Amsterdam',
    })
    expect(parseTime('20261332')).toBeNull()
  })

  test('reads durations', () => {
    expect(parseDuration('PT1H30M')).toBe(90 * 60_000)
    expect(parseDuration('P1D')).toBe(86_400_000)
    expect(parseDuration('P1W')).toBe(7 * 86_400_000)
    expect(parseDuration('nonsense')).toBeNull()
  })

  test('unfolds lines, unescapes text and skips an alarm’s lines', () => {
    const parsed = parseIcs(GOOGLE_EXPORT)!
    const call = parsed.events.find(({ uid }) => uid === 'call-5678@google.com')!
    expect(call.description).toBe(
      'Agenda:\n1. Budget\n2. Planning; and a very long line that Google folds onto the next one',
    )
    const standup = parsed.events.find(
      ({ uid, recurrenceId }) => uid === 'standup-1234@google.com' && !recurrenceId,
    )!
    expect(standup.location).toBe('Kantoor, 3e verdieping')
    // The VALARM's DESCRIPTION is not the event's.
    expect(standup.description).toBe('')
    expect(parsed.calendarTimeZone).toBe('Europe/Amsterdam')
  })

  test('names zones the way feeds write them', () => {
    expect(zoneOf('Europe/Amsterdam')).toBe('Europe/Amsterdam')
    expect(zoneOf('/mozilla.org/20050126_1/Europe/Amsterdam')).toBe('Europe/Amsterdam')
    expect(zoneOf('W. Europe Standard Time')).toBe('Europe/Amsterdam')
    expect(zoneOf('Somewhere/Else')).toBeNull()
  })
})

describe('importIcs: Dutch school holidays', () => {
  test('all-day holidays run to the day before DTEND', () => {
    const { events } = imported(SCHOOL_HOLIDAYS)
    expect(events.map(({ title, date, endDate, allDay }) => ({ title, date, endDate, allDay }))).toEqual([
      { title: 'Kerstvakantie', date: '2026-12-19', endDate: '2027-01-03', allDay: true },
      { title: 'Voorjaarsvakantie', date: '2027-02-20', endDate: '2027-02-28', allDay: true },
      // No DTEND: one day.
      { title: 'Koningsdag', date: '2027-04-27', endDate: undefined, allDay: true },
      { title: 'Zomervakantie', date: '2027-07-17', endDate: '2027-08-30', allDay: true },
    ])
  })

  test('leaves out what ended before the window, and counts it', () => {
    const result = imported(SCHOOL_HOLIDAYS)
    expect(result.events.some(({ title }) => title === 'Zomervakantie 2024')).toBe(false)
    expect(result.skipped).toBe(1)
  })

  test('keeps at most the limit, the earliest first', () => {
    const result = imported(SCHOOL_HOLIDAYS, { limit: 2 })
    expect(result.events.map(({ title }) => title)).toEqual([
      'Kerstvakantie',
      'Voorjaarsvakantie',
    ])
    expect(result.skipped).toBe(3)
  })

  test('over the limit, what is still ahead is kept before what is past', () => {
    const result = imported(SCHOOL_HOLIDAYS, { limit: 2, today: '2027-03-15' })
    expect(result.events.map(({ title }) => title)).toEqual([
      'Koningsdag',
      'Zomervakantie',
    ])
    const room = imported(SCHOOL_HOLIDAYS, { limit: 3, today: '2027-05-01' })
    // The most recent past event fills the room left.
    expect(room.events.map(({ title }) => title)).toEqual([
      'Voorjaarsvakantie',
      'Koningsdag',
      'Zomervakantie',
    ])
  })

  test('the date of an all-day event does not move with the zone', () => {
    const { events } = imported(SCHOOL_HOLIDAYS, { timeZone: 'America/Los_Angeles' })
    expect(events[0]!.date).toBe('2026-12-19')
  })
})

describe('importIcs: a Google export', () => {
  const result = imported(GOOGLE_EXPORT)
  const byUid = (uid: string) => result.events.find((event) => event.externalUid === uid)

  test('a weekly TZID series keeps its clock, its rule and its exceptions', () => {
    const standup = byUid('standup-1234@google.com')!
    expect(standup).toMatchObject({
      title: 'Stand-up',
      date: '2026-11-30',
      allDay: false,
      startMinutes: 555,
      endMinutes: 570,
      sourceTimeZone: 'Europe/Amsterdam',
      repeat: {
        unit: 'week',
        every: 1,
        weekdays: [1, 3],
        // 22:59:59 UTC on 31 March is 00:59 on 1 April in Amsterdam, before
        // the 09:15 stand-up, so 31 March is the last day.
        ends: { until: '2027-03-31' },
      },
    })
    expect(standup.exceptions).toEqual([
      {
        occurrenceDate: '2026-12-09',
        override: {
          title: 'Stand-up (later)',
          date: '2026-12-09',
          endDate: '2026-12-09',
          allDay: false,
          startMinutes: 660,
          endMinutes: 690,
          location: '',
          notes: '',
        },
      },
      { occurrenceDate: '2026-12-28', cancelled: true },
    ])
  })

  test('a UTC time shows on the Group’s clock', () => {
    expect(byUid('call-5678@google.com')).toMatchObject({
      date: '2026-12-03',
      startMinutes: 16 * 60,
      endMinutes: 17 * 60,
      sourceTimeZone: 'UTC',
    })
  })

  test('another zone’s Monday evening is a Tuesday here, and so are its weekdays', () => {
    expect(byUid('ny-weekly@google.com')).toMatchObject({
      date: '2026-12-08',
      startMinutes: 2 * 60,
      endMinutes: 3 * 60,
      sourceTimeZone: 'America/New_York',
      repeat: { unit: 'week', weekdays: [2], ends: { count: 4 } },
    })
  })

  test('a UTC Monday night is a Tuesday here, and so are its weekdays', () => {
    const result = imported(
      [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        'UID:utc-weekly',
        'DTSTART:20261207T233000Z',
        'DTEND:20261208T000000Z',
        'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3',
        'SUMMARY:Late call',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
    )
    expect(result.events[0]).toMatchObject({
      date: '2026-12-08',
      startMinutes: 30,
      repeat: { unit: 'week', weekdays: [2], ends: { count: 3 } },
    })
  })

  test('a rule Gather cannot repeat keeps its first occurrence', () => {
    const board = byUid('board-9@google.com')!
    expect(board.repeat).toBeUndefined()
    expect(board.date).toBe('2026-12-08')
    expect(result.unsupportedRules).toBe(1)
  })

  test('a cancelled event is left out', () => {
    expect(byUid('cancelled-1@google.com')).toBeUndefined()
  })
})

describe('importIcs: edge cases', () => {
  const feed = (...event: string[]) =>
    ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', ...event, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')

  test('an event with no title takes the subscription’s name', () => {
    expect(imported(feed('DTSTART;VALUE=DATE:20261201')).events[0]!.title).toBe('School')
  })

  test('an evening ending at midnight ends on its own day', () => {
    expect(
      imported(
        feed(
          'DTSTART;TZID=Europe/Amsterdam:20261201T220000',
          'DTEND;TZID=Europe/Amsterdam:20261202T000000',
        ),
      ).events[0],
    ).toMatchObject({ date: '2026-12-01', endDate: undefined, startMinutes: 1320, endMinutes: 1439 })
  })

  test('a night shift runs into the next day', () => {
    expect(
      imported(
        feed(
          'DTSTART;TZID=Europe/Amsterdam:20261203T220000',
          'DTEND;TZID=Europe/Amsterdam:20261204T060000',
        ),
      ).events[0],
    ).toMatchObject({ date: '2026-12-03', endDate: '2026-12-04', startMinutes: 1320, endMinutes: 360 })
  })

  test('a timed event without an end lasts half an hour, or its DURATION', () => {
    expect(imported(feed('DTSTART:20261201T090000')).events[0]).toMatchObject({
      startMinutes: 540,
      endMinutes: 570,
    })
    expect(
      imported(feed('DTSTART:20261201T090000', 'DURATION:PT2H')).events[0],
    ).toMatchObject({ startMinutes: 540, endMinutes: 660 })
  })

  test('monthly on the last day, and on the 2nd Tuesday', () => {
    expect(
      imported(feed('DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1'))
        .events[0]!.repeat,
    ).toEqual({ unit: 'month', every: 1, monthRule: { last: true }, ends: { never: true } })
    expect(
      imported(feed('DTSTART;VALUE=DATE:20261208', 'RRULE:FREQ=MONTHLY;BYDAY=2TU'))
        .events[0]!.repeat,
    ).toEqual({
      unit: 'month',
      every: 1,
      monthRule: { nth: 2, weekday: 2 },
      ends: { never: true },
    })
  })

  test('rules Gather would repeat wrongly keep their first occurrence', () => {
    for (const rule of [
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;WKST=SU;COUNT=4',
      'RRULE:FREQ=MONTHLY;BYMONTHDAY=13;BYDAY=FR',
    ]) {
      const result = imported(feed('DTSTART;VALUE=DATE:20261129', rule))
      expect(result.events[0]!.repeat).toBeUndefined()
      expect(result.unsupportedRules).toBe(1)
    }
    // Every other week on days the zone moved across Monday.
    const moved = imported(
      feed('DTSTART:20261130T233000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;COUNT=4'),
    )
    expect(moved.events[0]!.repeat).toBeUndefined()
    // Monthly on the 31st, moved to the 1st.
    const monthEnd = imported(feed('DTSTART:20270131T233000Z', 'RRULE:FREQ=MONTHLY;COUNT=3'))
    expect(monthEnd.events[0]!.date).toBe('2027-02-01')
    expect(monthEnd.events[0]!.repeat).toBeUndefined()
    // Yearly on 28 February at 23:30 UTC: 1 March here, 29 February in leap years.
    const leap = imported(feed('DTSTART:20270228T233000Z', 'RRULE:FREQ=YEARLY;COUNT=3'))
    expect(leap.events[0]!.date).toBe('2027-03-01')
    expect(leap.events[0]!.repeat).toBeUndefined()
  })

  test('a calendar cut off before its end is not a calendar', () => {
    expect(
      parseIcs(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', 'DTSTART;VALUE=DATE:20261201'].join('\r\n')),
    ).toBeNull()
  })

  test('a timed series ends the day before when its cutoff is earlier in the day', () => {
    expect(
      imported(feed('DTSTART:20261130T090000Z', 'RRULE:FREQ=WEEKLY;UNTIL=20261207T080000Z'))
        .events[0]!.repeat,
    ).toMatchObject({ ends: { until: '2026-12-06' } })
  })

  test('daily on weekdays is weekly on those days', () => {
    expect(
      imported(feed('DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR'))
        .events[0]!.repeat,
    ).toEqual({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5], ends: { never: true } })
  })

  test('a yearly birthday repeats every year', () => {
    expect(
      imported(feed('DTSTART;VALUE=DATE:20270312', 'RRULE:FREQ=YEARLY')).events[0]!.repeat,
    ).toEqual({ unit: 'year', every: 1, ends: { never: true } })
  })

  test('an event with no start or no UID is not an event', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:no-start',
      'SUMMARY:Nothing',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261201',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n')
    expect(imported(text).events).toEqual([])
  })
})
