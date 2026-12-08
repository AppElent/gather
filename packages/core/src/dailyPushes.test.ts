import { describe, expect, test } from 'vitest'
import {
  briefingBody,
  DAILY_PUSH_DEFAULT_MINUTES,
  dailyPushAboutDay,
  dailyPushKey,
  dailyPushMoment,
  dailyPushOrDefault,
  dailyPushSendDay,
  dailyPushTitle,
  isDailyPushMinutes,
  nudgeBody,
  offersDailyPushes,
  snapToQuarter,
} from './dailyPushes'
import { en, nl } from './messages'

const EN = en.notifications.dailyPush
const NL = nl.notifications.dailyPush

describe('times', () => {
  test('a time is a whole quarter of an hour within the day', () => {
    for (const ok of [0, 15, 960, 1200, 1425]) expect(isDailyPushMinutes(ok)).toBe(true)
    for (const bad of [-15, 7, 1440, 1201, 20.5, Number.NaN])
      expect(isDailyPushMinutes(bad)).toBe(false)
  })

  test('the wheel snaps to the nearest quarter and stays within the day', () => {
    expect(snapToQuarter(1207)).toBe(1200)
    expect(snapToQuarter(1208)).toBe(1215)
    expect(snapToQuarter(1433)).toBe(1425)
    expect(snapToQuarter(-3)).toBe(0)
  })

  test('the defaults are 20:00 and 16:00, off until set', () => {
    expect(DAILY_PUSH_DEFAULT_MINUTES).toEqual({
      eveningBriefing: 1200,
      dinnerNudge: 960,
    })
    expect(dailyPushOrDefault('dinnerNudge', undefined)).toEqual({
      enabled: false,
      minutes: 960,
    })
    const stored = { enabled: true, minutes: 1140 }
    expect(dailyPushOrDefault('eveningBriefing', stored)).toBe(stored)
  })

  test('a send goes out at the wall time in the zone, through daylight saving', () => {
    expect(dailyPushMoment('2026-12-08', 1200, 'Europe/Amsterdam')).toBe(
      Date.parse('2026-12-08T19:00:00Z'),
    )
    expect(dailyPushMoment('2026-07-08', 1200, 'Europe/Amsterdam')).toBe(
      Date.parse('2026-07-08T18:00:00Z'),
    )
    expect(dailyPushMoment('2026-12-08', 1200, undefined)).toBe(
      Date.parse('2026-12-08T19:00:00Z'),
    )
    expect(dailyPushMoment('2026-12-08', 1200, 'America/New_York')).toBe(
      Date.parse('2026-12-09T01:00:00Z'),
    )
  })
})

describe('days and keys', () => {
  test('the briefing is about tomorrow, the nudge about tonight', () => {
    expect(dailyPushAboutDay('eveningBriefing', '2026-12-31')).toBe('2027-01-01')
    expect(dailyPushAboutDay('dinnerNudge', '2026-12-31')).toBe('2026-12-31')
    expect(dailyPushSendDay('eveningBriefing', '2027-01-01')).toBe('2026-12-31')
    expect(dailyPushSendDay('dinnerNudge', '2026-12-31')).toBe('2026-12-31')
  })

  test('one key per kind, Group and day', () => {
    expect(dailyPushKey('dinnerNudge', 'g1', '2026-12-08')).toBe(
      'dinnerNudge:g1:2026-12-08',
    )
    expect(dailyPushKey('eveningBriefing', 'g1', '2026-12-08')).not.toBe(
      dailyPushKey('dinnerNudge', 'g1', '2026-12-08'),
    )
  })

  test('Home offers them until answered or set from Settings', () => {
    expect(offersDailyPushes({})).toBe(true)
    expect(offersDailyPushes({ dailyPushOfferedAt: 1 })).toBe(false)
    expect(
      offersDailyPushes({ dinnerNudge: { enabled: false, minutes: 960 } }),
    ).toBe(false)
  })
})

describe('what they say', () => {
  test('the briefing leaves out what is zero', () => {
    expect(
      briefingBody(
        { events: 2, dinner: 'Lasagne', tasks: 3, groceries: 7 },
        EN.briefing,
        'en',
      ),
    ).toBe('2 events · dinner: Lasagne · 3 tasks due · 7 grocery items')
    expect(
      briefingBody(
        { events: 1, dinner: null, tasks: 0, groceries: 1 },
        NL.briefing,
        'nl',
      ),
    ).toBe('1 afspraak · 1 boodschap')
  })

  test('the briefing says nothing on an empty day, groceries or not', () => {
    expect(
      briefingBody(
        { events: 0, dinner: null, tasks: 0, groceries: 4 },
        EN.briefing,
        'en',
      ),
    ).toBeNull()
  })

  test('the nudge names the dinner and its time, or that nothing is planned', () => {
    expect(nudgeBody({ title: 'Lasagne', prepMinutes: 45 }, EN.nudge)).toBe(
      'On the menu: Lasagne · 45 min',
    )
    expect(nudgeBody({ title: 'Pancakes' }, EN.nudge)).toBe(
      'On the menu: Pancakes',
    )
    expect(nudgeBody(null, NL.nudge)).toBe(NL.nudge.nothing)
  })

  test('the title names the Group', () => {
    expect(dailyPushTitle('eveningBriefing', 'Thuis', NL)).toBe('Morgen · Thuis')
    expect(dailyPushTitle('dinnerNudge', 'Home', EN)).toBe('Tonight · Home')
  })
})
