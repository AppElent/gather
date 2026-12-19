import { describe, expect, it } from 'vitest'
import {
  COOK_STATE_HOURS,
  cookFactor,
  EMPTY_COOK_STATE,
  findDurations,
  isEmptyCookState,
  multipliedServings,
  readCookState,
  scaleIngredient,
  timerClock,
  timersBySoonest,
  toggleDone,
  withNotificationId,
  withStoredNotificationIds,
  writeCookState,
} from './recipeCooking'

const format = (value: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(value)
const dutch = (value: number) =>
  new Intl.NumberFormat('nl', { maximumFractionDigits: 2 }).format(value)

describe('scaleIngredient', () => {
  it('scales a leading number, decimal, fraction and mixed number', () => {
    expect(scaleIngredient('2 eggs', 2, 'en', format)).toBe('4 eggs')
    expect(scaleIngredient('1,5 dl melk', 2, 'en', format)).toBe('3 dl melk')
    expect(scaleIngredient('1.5 tsp cumin', 2, 'en', format)).toBe('3 tsp cumin')
    expect(scaleIngredient('1/2 cup sugar', 3, 'en', format)).toBe('1.5 cup sugar')
    expect(scaleIngredient('2 1/2 cups flour', 2, 'en', format)).toBe('5 cups flour')
    expect(scaleIngredient('½ lemon', 2, 'en', format)).toBe('1 lemon')
    expect(scaleIngredient('1½ ui', 2, 'en', format)).toBe('3 ui')
  })

  it('scales both ends of a range', () => {
    expect(scaleIngredient('2-3 cloves garlic', 2, 'en', format)).toBe(
      '4–6 cloves garlic',
    )
    expect(scaleIngredient('2 tot 3 teentjes', 2, 'en', format)).toBe(
      '4 tot 6 teentjes',
    )
  })

  it('leaves a line without a leading quantity alone', () => {
    expect(scaleIngredient('Salt and pepper', 2, 'en', format)).toBe(
      'Salt and pepper',
    )
    expect(scaleIngredient('Juice of 1 lemon', 2, 'en', format)).toBe(
      'Juice of 1 lemon',
    )
  })

  it('reads thousands as the UI language groups them (APP-1848)', () => {
    expect(scaleIngredient('1.000 g bloem', 1.5, 'nl', dutch)).toBe(
      '1.500 g bloem',
    )
    expect(scaleIngredient('1.000,5 g bloem', 2, 'nl', dutch)).toBe(
      '2.001 g bloem',
    )
    expect(scaleIngredient('1.250-1.500 g', 2, 'nl', dutch)).toBe(
      '2.500–3.000 g',
    )
    expect(scaleIngredient('1,5 dl melk', 2, 'nl', dutch)).toBe('3 dl melk')
    expect(scaleIngredient('0.125 l room', 2, 'nl', dutch)).toBe('0,25 l room')
    expect(scaleIngredient('1.2345 kg', 2, 'en', format)).toBe('2.47 kg')
    expect(scaleIngredient('1,2345 kg', 2, 'nl', dutch)).toBe('2,47 kg')
    expect(scaleIngredient('1,000 g flour', 2, 'en', format)).toBe(
      '2,000 g flour',
    )
    expect(scaleIngredient('1,000.5 g flour', 2, 'en', format)).toBe(
      '2,001 g flour',
    )
    expect(scaleIngredient('1.5 cups milk', 2, 'en', format)).toBe(
      '3 cups milk',
    )
    expect(scaleIngredient('1.500 cups milk', 2, 'en', format)).toBe(
      '3 cups milk',
    )
  })

  it('changes nothing at factor 1, and halves at ½', () => {
    expect(scaleIngredient('1,5 dl melk', 1, 'en', format)).toBe('1,5 dl melk')
    expect(scaleIngredient('400 g tomaten', 0.5, 'en', format)).toBe('200 g tomaten')
  })
})

describe('withStoredNotificationIds', () => {
  const timer = { step: 2, label: '10 min', endsAt: 1000 }

  it('takes the id another screen stored for the same timer', () => {
    const state = { done: ['i0'], timers: [timer] }
    const stored = {
      done: [],
      timers: [{ ...timer, notificationId: 'n-1' }],
    }
    expect(withStoredNotificationIds(state, stored)).toEqual({
      done: ['i0'],
      timers: [{ ...timer, notificationId: 'n-1' }],
    })
  })

  it("keeps a timer's own id, and ignores a different or missing timer", () => {
    const own = { done: [], timers: [{ ...timer, notificationId: 'n-2' }] }
    const stored = { done: [], timers: [{ ...timer, notificationId: 'n-1' }] }
    expect(withStoredNotificationIds(own, stored)).toBe(own)
    const restarted = { done: [], timers: [{ ...timer, endsAt: 2000 }] }
    expect(withStoredNotificationIds(restarted, stored)).toBe(restarted)
    const stopped = { done: [], timers: [] }
    expect(withStoredNotificationIds(stopped, stored)).toBe(stopped)
  })
})

describe('findDurations', () => {
  const seconds = (step: string) => findDurations(step).map((d) => d.seconds)

  it('reads Dutch and English minutes, hours and seconds', () => {
    expect(seconds('Bak 20 min op middelhoog vuur.')).toEqual([1200])
    expect(seconds('Laat 1 uur rijzen.')).toEqual([3600])
    expect(seconds('Simmer for 1½ h.')).toEqual([5400])
    expect(seconds('Bake for 25 minutes')).toEqual([1500])
    expect(seconds('Kook 30 seconden')).toEqual([30])
    expect(seconds('Rest 2 hours, then 10 mins more')).toEqual([7200, 600])
    expect(seconds('Garen in 1,5 uur')).toEqual([5400])
  })

  it('runs a range for its low end and keeps the words as written', () => {
    expect(findDurations('Laat 10–15 minuten inkoken.')).toEqual([
      { label: '10–15 minuten', seconds: 600, index: 5 },
    ])
    expect(seconds('Bake 20 to 25 minutes')).toEqual([1200])
    expect(seconds('Bak 5 à 6 min')).toEqual([300])
  })

  it('ignores numbers that are not durations', () => {
    expect(seconds('Verwarm de oven op 200 graden.')).toEqual([])
    expect(seconds('Add 2 eggs and 1 tsp salt')).toEqual([])
    expect(seconds('Use 3 hmm')).toEqual([])
    expect(seconds('Bewaar 3 dagen in de koelkast')).toEqual([])
    expect(seconds('Een step zonder tijd')).toEqual([])
  })

  it('refuses a duration of nothing or longer than cook state is kept', () => {
    expect(seconds('0 min')).toEqual([])
    expect(seconds('Marinate 48 hours')).toEqual([])
    expect(seconds('Laat 24 uur marineren')).toEqual([])
    expect(seconds('Laat 12 uur trekken')).toEqual([12 * 3600])
  })

  it('reads hours and minutes written together as one timer', () => {
    expect(findDurations('Laat 1 uur en 30 minuten rijzen.')).toEqual([
      { label: '1 uur en 30 minuten', seconds: 5400, index: 5 },
    ])
    expect(seconds('Bake 1 h 30 min')).toEqual([5400])
    expect(seconds('Roast 2 hours and 15 minutes')).toEqual([8100])
    expect(seconds('Kook 5 minuten en 30 seconden')).toEqual([330])
    // Not one duration: a connector other than "and", a range, or a larger unit second.
    expect(seconds('Rest 2 hours, then 10 mins more')).toEqual([7200, 600])
    expect(seconds('Bak 10–15 minuten en 30 seconden')).toEqual([600, 30])
    expect(seconds('Kook 5 min en 1 uur')).toEqual([300, 3600])
  })
})

describe('timerClock', () => {
  it('counts down in minutes and seconds, with hours when needed', () => {
    expect(timerClock(65_000)).toBe('1:05')
    expect(timerClock(400)).toBe('0:01')
    expect(timerClock(-5)).toBe('0:00')
    expect(timerClock(3_725_000)).toBe('1:02:05')
  })
})

describe('cook state', () => {
  const now = Date.UTC(2026, 11, 18, 12)

  it('reads back what was written', () => {
    const state = {
      servings: 6,
      done: ['i0', 's2'],
      timers: [{ step: 3, label: '10 min', endsAt: now + 600_000 }],
    }
    expect(readCookState(writeCookState(state, now), now)).toEqual(state)
  })

  it('forgets a state last changed more than 12 hours ago', () => {
    const raw = writeCookState({ ...EMPTY_COOK_STATE, done: ['i1'] }, now)
    const hour = 3600_000
    expect(readCookState(raw, now + COOK_STATE_HOURS * hour).done).toEqual([
      'i1',
    ])
    expect(readCookState(raw, now + COOK_STATE_HOURS * hour + 1)).toEqual(
      EMPTY_COOK_STATE,
    )
  })

  it('drops what it cannot read', () => {
    expect(readCookState(null, now)).toEqual(EMPTY_COOK_STATE)
    expect(readCookState('not json', now)).toEqual(EMPTY_COOK_STATE)
    expect(readCookState('{"done":["i0"]}', now)).toEqual(EMPTY_COOK_STATE)
    expect(
      readCookState(
        JSON.stringify({
          savedAt: now,
          servings: 99,
          multiplier: 3,
          done: ['i0', 4],
          timers: [{ step: 'x' }],
        }),
        now,
      ),
    ).toEqual({ done: ['i0'], timers: [] })
  })

  it('toggles a check-off and knows when nothing is kept', () => {
    const ticked = toggleDone(EMPTY_COOK_STATE, 's1')
    expect(ticked.done).toEqual(['s1'])
    expect(isEmptyCookState(ticked)).toBe(false)
    expect(isEmptyCookState(toggleDone(ticked, 's1'))).toBe(true)
  })

  it('scales by servings, or by the multiplier when the recipe has none', () => {
    expect(cookFactor(4, EMPTY_COOK_STATE)).toBe(1)
    expect(cookFactor(4, { ...EMPTY_COOK_STATE, servings: 8 })).toBe(2)
    expect(cookFactor(undefined, { ...EMPTY_COOK_STATE, multiplier: 0.5 })).toBe(
      0.5,
    )
    expect(cookFactor(undefined, EMPTY_COOK_STATE)).toBe(1)
  })

  it('gives groceries a stand-in for 2 when a multiplier scales', () => {
    expect(multipliedServings(undefined)).toBeUndefined()
    expect(multipliedServings(1)).toBeUndefined()
    expect(multipliedServings(0.5)).toEqual({ written: 2, wanted: 1 })
    expect(multipliedServings(2)).toEqual({ written: 2, wanted: 4 })
  })

  it('orders timers soonest first', () => {
    const timers = [
      { step: 1, label: 'a', endsAt: 30 },
      { step: 2, label: 'b', endsAt: 10 },
    ]
    expect(timersBySoonest(timers).map((t) => t.step)).toEqual([2, 1])
  })
})

describe('withNotificationId', () => {
  const state = {
    done: [],
    timers: [{ step: 2, label: '10 min', endsAt: 1000 }],
  }

  it('puts the id on the matching timer', () => {
    expect(
      withNotificationId(state, { step: 2, endsAt: 1000 }, 'n1')?.timers,
    ).toEqual([{ step: 2, label: '10 min', endsAt: 1000, notificationId: 'n1' }])
  })

  it('finds nothing for a stopped or restarted timer', () => {
    expect(withNotificationId(state, { step: 2, endsAt: 2000 }, 'n1')).toBe(
      undefined,
    )
    expect(withNotificationId(state, { step: 3, endsAt: 1000 }, 'n1')).toBe(
      undefined,
    )
  })
})
