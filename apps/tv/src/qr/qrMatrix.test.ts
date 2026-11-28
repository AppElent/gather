import { expect, test } from 'vitest'
import { qrMatrix } from './qrMatrix'

test('a sign-in link becomes square rows of dark runs', () => {
  const matrix = qrMatrix(
    'https://calm-cricket-82.accounts.dev/oauth/device?user_code=KDWX-4F7Q',
  )
  if (!matrix) throw new Error('no QR code')
  expect(matrix.rows).toHaveLength(matrix.size)
  // Version 4 or so: 33 modules a side, at most version 10 for this length.
  expect(matrix.size).toBeGreaterThanOrEqual(21)
  expect(matrix.size).toBeLessThanOrEqual(57)
  for (const runs of matrix.rows)
    for (const [x, length] of runs) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(length).toBeGreaterThan(0)
      expect(x + length).toBeLessThanOrEqual(matrix.size)
    }
  // The finder pattern: the top row starts with seven dark modules.
  expect(matrix.rows[0][0]).toEqual([0, 7])
})
