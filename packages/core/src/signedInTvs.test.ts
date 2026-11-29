import { describe, expect, test } from 'vitest'
import { tvDetail } from './signedInTvs'

const words = {
  detail: 'Ingelogd {signedIn} · Laatst gebruikt {lastUsed}',
  today: 'vandaag',
}
const at = (iso: string) => new Date(iso).getTime()

describe('tvDetail', () => {
  test('a last use today reads today', () => {
    expect(
      tvDetail(
        { createdAt: at('2026-11-24T10:00:00'), lastSeenAt: at('2026-11-28T08:00:00') },
        { now: at('2026-11-28T20:00:00'), locale: 'nl', words },
      ),
    ).toBe('Ingelogd 24 nov · Laatst gebruikt vandaag')
  })

  test('an earlier one reads its date', () => {
    expect(
      tvDetail(
        { createdAt: at('2026-11-24T10:00:00'), lastSeenAt: at('2026-11-27T23:00:00') },
        {
          now: at('2026-11-28T09:00:00'),
          locale: 'en',
          words: { detail: 'Signed in {signedIn} · Last used {lastUsed}', today: 'today' },
        },
      ),
    ).toBe('Signed in Nov 24 · Last used Nov 27')
  })
})
