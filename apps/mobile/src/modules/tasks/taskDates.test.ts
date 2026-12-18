import { expect, test } from 'vitest'

import { dateOfDueTime, dueTimeOfDate } from './taskDates'

test('a due time crosses the wheel as a wall clock and back (APP-1259)', () => {
  const day = new Date(2026, 10, 19, 22, 30)
  const at = dateOfDueTime('07:05', day)
  expect([at.getFullYear(), at.getMonth(), at.getDate()]).toEqual([2026, 10, 19])
  expect([at.getHours(), at.getMinutes()]).toEqual([7, 5])
  expect(dueTimeOfDate(at)).toBe('07:05')
  expect(dueTimeOfDate(new Date(2026, 10, 19, 23, 59))).toBe('23:59')
})
