import { describe, expect, test } from 'vitest'
import {
  overlayDates,
  overlayDays,
  resolveCalendarOverlays,
} from '../calendarOverlay'

describe('calendar overlay (APP-343)', () => {
  test('is off until chosen', () => {
    expect(resolveCalendarOverlays(undefined)).toEqual({
      meals: false,
      tasks: false,
    })
    expect(resolveCalendarOverlays({ meals: true })).toEqual({
      meals: true,
      tasks: false,
    })
  })

  test('groups one dinner and the due tasks per day, open tasks first', () => {
    const days = overlayDays(
      [
        { id: 'm1', date: '2026-11-28', title: 'Pizza' },
        { id: 'm2', date: '2026-11-28', title: 'Second dinner' },
      ],
      [
        { id: 't1', listId: 'l', title: 'B', dueDate: '2026-11-27', done: true },
        { id: 't2', listId: 'l', title: 'C', dueDate: '2026-11-27', done: false },
        { id: 't3', listId: 'l', title: 'A', dueDate: '2026-11-27', done: false },
      ],
    )
    expect(days.get('2026-11-28')).toEqual({
      meal: { id: 'm1', date: '2026-11-28', title: 'Pizza' },
      tasks: [],
    })
    expect(days.get('2026-11-27')?.meal).toBeNull()
    expect(days.get('2026-11-27')?.tasks.map((task) => task.id)).toEqual([
      't3',
      't2',
      't1',
    ])
    expect(overlayDates(days)).toEqual(['2026-11-27', '2026-11-28'])
  })
})
