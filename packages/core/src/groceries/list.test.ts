import { describe, expect, test } from 'vitest'
import { repeatInSentence, waitingItems, waitingWhen } from './list'

const weekly = { mode: 'fixed', unit: 'week', every: 1, weekdays: [6] }

const item = (
  title: string,
  dueDate: string,
  extra: Partial<{
    done: boolean
    everChecked: boolean
    repeat: unknown
  }> = {},
) => ({
  title,
  done: false,
  everChecked: true,
  repeat: weekly,
  dueDate,
  ...extra,
})

describe('waitingItems (APP-987)', () => {
  const today = '2026-12-09'

  test('only items that wait for their next date, soonest first, then by name', () => {
    const rows = [
      item('Melk', '2026-12-12'),
      item('Koffie', '2026-12-10'),
      item('Brood', '2026-12-12'),
      // Due today: back on the list.
      item('Eieren', today),
      // Never checked: stays on the list (APP-988).
      item('Kaas', '2026-12-11', { everChecked: false }),
      // No repeat: a plain item.
      item('Thee', '2026-12-11', { repeat: undefined }),
      // Checked: in Checked, not waiting.
      item('Rijst', '2026-12-11', { done: true }),
    ]
    expect(waitingItems(rows, today).map((row) => row.title)).toEqual([
      'Koffie',
      'Brood',
      'Melk',
    ])
  })

  test('nothing waits on an empty list', () => {
    expect(waitingItems([], today)).toEqual([])
  })
})

describe('waitingWhen (APP-987)', () => {
  const words = {
    tomorrow: 'Komt morgen terug',
    on: 'Komt terug op {date}',
    tomorrowOn: 'Komt morgen terug, {date}',
  }

  test("the Group's tomorrow is tomorrow", () => {
    expect(waitingWhen('2026-12-10', '2026-12-09', 'nl-NL', words)).toBe(
      'Komt morgen terug',
    )
  })

  test('a later day is written short, without the year', () => {
    const when = waitingWhen('2026-12-17', '2026-12-09', 'en-GB', {
      tomorrow: 'Back tomorrow',
      on: 'Back on {date}',
      tomorrowOn: 'Back tomorrow, {date}',
    })
    expect(when).toBe('Back on Thu 17 Dec')
  })

  test('a date next year shows the year', () => {
    const when = waitingWhen('2027-01-05', '2026-12-30', 'en-GB', {
      tomorrow: 'Back tomorrow',
      on: 'Back on {date}',
      tomorrowOn: 'Back tomorrow, {date}',
    })
    expect(when).toContain('2027')
  })

  test("the card writes tomorrow's day out", () => {
    expect(waitingWhen('2026-12-12', '2026-12-11', 'nl-NL', words, true)).toBe(
      'Komt morgen terug, zaterdag 12 december',
    )
    expect(waitingWhen('2026-12-19', '2026-12-11', 'nl-NL', words, true)).toBe(
      'Komt terug op zaterdag 19 december',
    )
  })
})

describe('repeatInSentence (APP-987)', () => {
  test('the repeat label, lower-cased to sit mid-sentence', () => {
    const words = {
      never: 'Never',
      every: {
        day: { one: 'Every day', other: 'Every {count} days' },
        week: { one: 'Every week', other: 'Every {count} weeks' },
        month: { one: 'Every month', other: 'Every {count} months' },
        year: { one: 'Every year', other: 'Every {count} years' },
      },
      afterDone: {
        day: { one: '1 day after done', other: '{count} days after done' },
        week: { one: '1 week after done', other: '{count} weeks after done' },
        month: { one: '1 month after done', other: '{count} months after done' },
      },
      onDays: '{every}, {days}',
      onMonthDay: '{every} on day {day}',
      onDate: '{every} on {date}',
    }
    expect(
      repeatInSentence(
        { mode: 'fixed', unit: 'week', every: 1, weekdays: [6] },
        words,
        'en-GB',
      ),
    ).toBe('every week, Sat')
    expect(
      repeatInSentence({ mode: 'afterDone', unit: 'week', every: 2 }, words, 'en-GB'),
    ).toBe('2 weeks after done')
  })
})
