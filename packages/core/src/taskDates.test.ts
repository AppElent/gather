import { describe, expect, it } from 'vitest'
import { clockIn } from './civilDate'
import { byDue, dueLabelWithTime, isDueTime, isOverdue, nowIn, taskOverdue } from './taskDates'
import { dueClock, isAtDue } from './taskReminders'

describe('isOverdue (APP-1259)', () => {
  it('keeps an all-day task on time all of its day', () => {
    expect(isOverdue('2026-12-18', '2026-12-18')).toBe(false)
    expect(isOverdue('2026-12-18', '2026-12-18', undefined, '23:59')).toBe(false)
    expect(isOverdue('2026-12-17', '2026-12-18')).toBe(true)
  })

  it('makes a timed task late once its minute has gone', () => {
    expect(isOverdue('2026-12-18', '2026-12-18', '14:00', '13:59')).toBe(false)
    expect(isOverdue('2026-12-18', '2026-12-18', '14:00', '14:00')).toBe(false)
    expect(isOverdue('2026-12-18', '2026-12-18', '14:00', '14:01')).toBe(true)
    expect(isOverdue('2026-12-19', '2026-12-18', '00:00', '23:59')).toBe(false)
    expect(isOverdue('2026-12-17', '2026-12-18', '23:59', '00:00')).toBe(true)
  })

  it('reads a timed task as all-day without the clock', () => {
    expect(isOverdue('2026-12-18', '2026-12-18', '09:00')).toBe(false)
  })

  it('reads the Group clock for a task', () => {
    const now = { today: '2026-12-18', time: '14:30' }
    expect(taskOverdue({ dueDate: '2026-12-18', dueTime: '14:00' }, now)).toBe(true)
    expect(taskOverdue({ dueDate: '2026-12-18' }, now)).toBe(false)
    expect(taskOverdue({}, now)).toBe(false)
  })
})

describe('the Group clock', () => {
  // 13:30 UTC on 18 December 2026 is 14:30 in Amsterdam and 08:30 in New York.
  const at = Date.UTC(2026, 11, 18, 13, 30)

  it('reads the minute in a zone', () => {
    expect(clockIn('Europe/Amsterdam', at)).toBe('14:30')
    expect(clockIn('America/New_York', at)).toBe('08:30')
    expect(nowIn('Europe/Amsterdam', at)).toEqual({
      today: '2026-12-18',
      time: '14:30',
    })
  })

  it('checks a due time', () => {
    expect(isDueTime('09:05')).toBe(true)
    expect(isDueTime('23:59')).toBe(true)
    expect(isDueTime('24:00')).toBe(false)
    expect(isDueTime('9:05')).toBe(false)
    expect(isDueTime('')).toBe(false)
  })
})

describe('byDue', () => {
  it('puts the timed tasks of a day first, by time, then the all-day ones', () => {
    const tasks = [
      { id: 'all-day', dueDate: '2026-12-18' },
      { id: 'tomorrow', dueDate: '2026-12-19', dueTime: '08:00' },
      { id: 'late', dueDate: '2026-12-18', dueTime: '18:00' },
      { id: 'undated' },
      { id: 'early', dueDate: '2026-12-18', dueTime: '09:30' },
    ]
    expect([...tasks].sort(byDue).map((task) => task.id)).toEqual([
      'early',
      'late',
      'all-day',
      'tomorrow',
      'undated',
    ])
  })
})

describe('At due time', () => {
  const due = { dueDate: '2026-12-18', dueTime: '14:00' }

  it('is the due minute on the Group clock', () => {
    const clock = dueClock(due.dueDate, due.dueTime, 'Europe/Amsterdam')
    expect(isAtDue(clock, due, 'Europe/Amsterdam')).toBe(true)
  })

  it('is the same moment written in another zone', () => {
    const london = { date: '2026-12-18', time: '13:00', timeZone: 'Europe/London' }
    expect(isAtDue(london, due, 'Europe/Amsterdam')).toBe(true)
  })

  it('is not a chosen moment, nor anything on an all-day task', () => {
    const nine = { date: '2026-12-18', time: '09:00', timeZone: 'Europe/Amsterdam' }
    expect(isAtDue(nine, due, 'Europe/Amsterdam')).toBe(false)
    expect(isAtDue(nine, { dueDate: '2026-12-18' }, 'Europe/Amsterdam')).toBe(false)
  })
})

describe('dueLabelWithTime', () => {
  const words = { today: 'Today', tomorrow: 'Tomorrow' }
  it('adds the time after the day, and nothing for an all-day task', () => {
    expect(dueLabelWithTime('2026-12-18', '14:00', '2026-12-18', 'en', words)).toBe(
      'Today 14:00',
    )
    expect(dueLabelWithTime('2026-12-19', undefined, '2026-12-18', 'en', words)).toBe(
      'Tomorrow',
    )
  })
})
