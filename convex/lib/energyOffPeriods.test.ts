import { describe, expect, test } from 'vitest'
import {
  channelOffAt,
  channelOffPeriods,
  channelOnWithin,
  switchOnPatch,
} from './energyOffPeriods'

/** When a channel was off (APP-1009). */
describe('energyOffPeriods', () => {
  const channel = { offPeriods: [{ from: 10, to: 20 }], retiredAt: 30 }

  test('a channel without the field is off from where it retired', () => {
    expect(channelOffPeriods({ retiredAt: 5 })).toEqual([
      { from: 5, to: Number.POSITIVE_INFINITY },
    ])
    expect(channelOffPeriods({})).toEqual([])
  })

  test('is off inside each stretch only', () => {
    expect([0, 10, 19, 20, 29, 30, 99].map((at) => channelOffAt(channel, at)))
      .toEqual([false, true, true, false, false, true, true])
  })

  test('leaves the stretches off out of a span', () => {
    expect(channelOnWithin(channel, { from: 0, to: 100 })).toEqual([
      { from: 0, to: 10 },
      { from: 20, to: 30 },
    ])
    expect(channelOnWithin(channel, { from: 15, to: 25 })).toEqual([
      { from: 20, to: 25 },
    ])
    expect(channelOnWithin(channel, { from: 12, to: 18 })).toEqual([])
  })

  test('switching on keeps the stretch it was off', () => {
    expect(switchOnPatch(channel, 40)).toEqual({
      retiredAt: undefined,
      offPeriods: [
        { from: 10, to: 20 },
        { from: 30, to: 40 },
      ],
    })
    expect(switchOnPatch({}, 40)).toBeNull()
  })
})
