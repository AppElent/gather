import { describe, expect, test } from 'vitest'
import { resolveMealPreferences } from './mealPreferences'
import { en, nl } from './messages'
import type { PlannedMeal, WeekData } from './weekMenu'
import {
  choicesFor,
  type Draft,
  defaultPlanSlots,
  draftReason,
  emptyTargets,
  openEvenings,
  planDates,
  planDays,
  planSlotChoices,
  planUses,
  slotChipLabel,
  storedWishes,
  swapReason,
  toggledChoice,
  weekEntries,
} from './weekMenuPlan'

const members = [
  { userId: 'daan', name: 'Daan' },
  { userId: 'noor', name: 'Noor' },
] as WeekData['members']
const preferences = resolveMealPreferences(null, members)
const dinner = (date: string) =>
  ({ _id: date, date, slot: 'dinner', title: 'Snert', imageUrl: null }) as PlannedMeal
const data = {
  meals: [dinner('2026-11-23'), dinner('2026-11-24')],
  members,
  events: [
    {
      _id: 'e',
      date: '2026-11-25',
      title: 'Zwemles',
      startMinutes: 18 * 60,
      endMinutes: 19 * 60,
      assigneeIds: ['daan'],
    },
  ],
  preferences,
} as unknown as WeekData

describe('the start sheet', () => {
  const choices = planSlotChoices(preferences)

  test('offers the planned slots, dinner on by default, lunch with its days', () => {
    expect(choices.map((c) => c.slot)).toEqual(['lunch', 'dinner'])
    expect(defaultPlanSlots(choices)).toEqual(['dinner'])
    expect(slotChipLabel(choices[0], nl.mealPlanner, nl.mealPreferences)).toBe(
      'Lunch (za, zo)',
    )
    expect(slotChipLabel(choices[1], nl.mealPlanner, nl.mealPreferences)).toBe(
      'Avondeten',
    )
  })

  test('planned days are locked, past days start skipped, a tap flips a day', () => {
    const days = planDays('2026-11-23', data, choices, ['dinner'], new Map([['2026-11-29', false]]), '2026-11-24')
    expect(days.map((d) => d.state)).toEqual([
      'planned',
      'planned',
      'fill',
      'fill',
      'fill',
      'fill',
      'skip',
    ])
    // With lunch chosen too, the weekend still has an empty slot.
    const withLunch = planDays('2026-11-23', data, choices, ['lunch', 'dinner'], new Map(), '2026-11-20')
    expect(withLunch[0].state).toBe('planned')
  })

  test('a dinner-off day starts skipped unless it holds a dinner, and turned on plans dinner (APP-2174)', () => {
    // Dinner off on Wednesday (2) and Sunday (6); Sunday still holds one.
    const offPrefs = {
      ...preferences,
      slots: {
        ...preferences.slots,
        dinner: { enabled: true, days: preferences.slots.dinner.days.filter((day) => day !== 2 && day !== 6) },
      },
    }
    const offData = { ...data, meals: [...data.meals, dinner('2026-11-29')], preferences: offPrefs } as WeekData
    const offChoices = planSlotChoices(offPrefs)
    const days = planDays('2026-11-23', offData, offChoices, ['dinner'], new Map(), '2026-11-23')
    expect(days.map((d) => d.state)).toEqual(['planned', 'planned', 'skip', 'fill', 'fill', 'fill', 'planned'])
    expect(days.map((d) => d.off)).toEqual([false, false, true, false, false, false, false])
    expect(planDates(days)).toEqual({
      dates: ['2026-11-26', '2026-11-27', '2026-11-28'],
      offDates: [],
    })

    const turnedOnChoice = toggledChoice(new Map(), days, '2026-11-25')
    expect(turnedOnChoice).toEqual(new Map([['2026-11-25', true]]))
    const turnedOn = planDays('2026-11-23', offData, offChoices, ['dinner'], turnedOnChoice, '2026-11-23')
    expect(turnedOn[2].state).toBe('fill')
    const { dates, offDates } = planDates(turnedOn)
    expect(offDates).toEqual(['2026-11-25'])
    expect(emptyTargets(offData, offChoices, ['dinner'], dates, offDates)).toContainEqual({
      date: '2026-11-25',
      slot: 'dinner',
    })
    // Untold, an off day has nothing to fill.
    expect(emptyTargets(offData, offChoices, ['dinner'], ['2026-11-25'])).toEqual([])

    // "Plan these" on Thursday alone leaves the off Wednesday skipped.
    const only = choicesFor('2026-11-23', ['2026-11-26'])
    const onlyDays = planDays('2026-11-23', offData, offChoices, ['dinner'], only, '2026-11-23')
    expect(planDates(onlyDays)).toEqual({ dates: ['2026-11-26'], offDates: [] })
    // Choosing weekend lunch too adds no day to "Plan these".
    const onlyLunch = planDays('2026-11-23', offData, offChoices, ['lunch', 'dinner'], only, '2026-11-23')
    expect(planDates(onlyLunch).dates).toEqual(['2026-11-26'])
  })

  test('a day the person set keeps its choice when the slots change (APP-2174)', () => {
    // Dinner off on Sunday (6), which holds no meal; lunch on at the weekend.
    const offPrefs = {
      ...preferences,
      slots: {
        ...preferences.slots,
        dinner: { enabled: true, days: preferences.slots.dinner.days.filter((day) => day !== 6) },
      },
    }
    const offData = { ...data, preferences: offPrefs } as WeekData
    const offChoices = planSlotChoices(offPrefs)
    const dinnerOnly = planDays('2026-11-23', offData, offChoices, ['dinner'], new Map(), '2026-11-23')
    expect(dinnerOnly[6]).toMatchObject({ state: 'skip', off: true })
    const sundayOn = toggledChoice(new Map(), dinnerOnly, '2026-11-29')
    const withLunch = planDays('2026-11-23', offData, offChoices, ['lunch', 'dinner'], sundayOn, '2026-11-23')
    expect(withLunch[6]).toMatchObject({ state: 'fill', off: false })
    // A planned day cannot be set.
    expect(toggledChoice(new Map(), dinnerOnly, '2026-11-23')).toEqual(new Map())
  })

  test('with no slot chosen every day is skipped, and the set days come back with a slot (APP-2236)', () => {
    const only = choicesFor('2026-11-23', ['2026-11-25', '2026-11-26'])
    const none = planDays('2026-11-23', data, choices, [], only, '2026-11-23')
    expect(none.map((d) => d.state)).toEqual(Array(7).fill('skip'))
    expect(planDates(none)).toEqual({ dates: [], offDates: [] })
    expect(emptyTargets(data, choices, [], planDates(none).dates)).toEqual([])
    // Untouched days that would start filled are skipped too.
    expect(planDays('2026-11-23', data, choices, [], new Map(), '2026-11-23').map((d) => d.state)).toEqual(
      Array(7).fill('skip'),
    )
    const back = planDays('2026-11-23', data, choices, ['dinner'], only, '2026-11-23')
    expect(planDates(back).dates).toEqual(['2026-11-25', '2026-11-26'])
  })

  test('only empty slots on the chosen days are targets', () => {
    expect(
      emptyTargets(data, choices, ['lunch', 'dinner'], ['2026-11-24', '2026-11-28']),
    ).toEqual([
      { date: '2026-11-28', slot: 'lunch' },
      { date: '2026-11-28', slot: 'dinner' },
    ])
  })

  test('what Gather takes into account, rows without content left out', () => {
    const uses = planUses({
      data,
      dates: ['2026-11-25', '2026-11-26'],
      lowNames: ['Pompoen'],
      stockNames: ['Rijst'],
      words: nl.mealPlanner,
      prefWords: nl.mealPreferences,
      locale: 'nl',
    })
    expect(uses.map((u) => [u.kind, u.sub])).toEqual([
      ['preferences', 'doordeweeks hooguit 30 min'],
      ['calendar', 'Woensdag Zwemles 18:00: iets snels'],
      ['eaters', 'Woensdag zonder Daan: voor 1'],
      ['stock', 'Pompoen bijna op · rijst'],
    ])
    const quiet = planUses({
      data: { ...data, events: [] },
      dates: ['2026-11-26'],
      lowNames: [],
      stockNames: [],
      words: en.mealPlanner,
      prefWords: en.mealPreferences,
      locale: 'en',
    })
    expect(quiet.map((u) => u.kind)).toEqual(['preferences'])
  })
})

describe('draftReason', () => {
  test('the model’s reason with the minutes, else the rules', () => {
    expect(draftReason({ reason: 'Hoog beoordeeld', prepMinutes: 25 }, nl.mealPlanner)).toBe(
      'Hoog beoordeeld · 25 min',
    )
    expect(draftReason({ reason: undefined, prepMinutes: 20 }, nl.mealPlanner)).toBe(
      '20 min · volgens jullie regels',
    )
    expect(draftReason({ reason: undefined, prepMinutes: undefined }, en.mealPlanner)).toBe(
      'following your rules',
    )
  })
})

describe('swapReason', () => {
  test('the model’s reason as it is', () => {
    expect(swapReason({ reason: 'Spinazie in huis', source: 'ai' }, nl.mealPlanner, 'nl')).toBe(
      'Spinazie in huis',
    )
    expect(swapReason({ source: 'ai' }, nl.mealPlanner, 'nl')).toBeNull()
  })

  test('a rules pick says what it uses and the time it fits', () => {
    const rulesReason = { low: ['Kipdij'], inStock: ['Rijst', 'Spinazie'], fitsMinutes: 30 }
    expect(swapReason({ source: 'rules', rulesReason }, nl.mealPlanner, 'nl')).toBe(
      'Kipdij bijna op · Met rijst en spinazie uit huis · Past in 30 min',
    )
    expect(swapReason({ source: 'rules', rulesReason }, en.mealPlanner, 'en')).toBe(
      'Kipdij running low · Uses your rijst and spinazie · Fits in 30 min',
    )
  })

  test('with nothing to say, or from an older server, the rules line', () => {
    const empty = { low: [], inStock: [] }
    expect(swapReason({ source: 'rules', rulesReason: empty }, nl.mealPlanner, 'nl')).toBe(
      'volgens jullie regels',
    )
    expect(swapReason({ source: 'rules' }, en.mealPlanner, 'en')).toBe('following your rules')
  })
})

describe('storedWishes', () => {
  const draft = (extra: object) => ({ _id: 'd', date: '2026-11-24', slot: 'dinner', ...extra }) as Draft
  test('is what the open proposal was planned with', () => {
    expect(
      storedWishes([draft({}), draft({ wishes: ['moreVeg'], wish: 'iets met pompoen' })]),
    ).toEqual({ wishes: ['moreVeg'], wish: 'iets met pompoen' })
    expect(storedWishes([draft({ wish: 'prei' })])).toEqual({ wishes: [], wish: 'prei' })
  })
  test('is nothing for no proposal or one planned without wishes', () => {
    expect(storedWishes([])).toBeUndefined()
    expect(storedWishes([draft({}), draft({ wishes: [] })])).toBeUndefined()
  })
})

describe('open evenings (APP-1260)', () => {
  const lunch = (date: string) =>
    ({ _id: `l${date}`, date, slot: 'lunch', title: 'Soep', imageUrl: null }) as PlannedMeal
  // Monday and Tuesday planned; lunch on Saturday; Thursday has a proposal.
  const week = {
    meals: [dinner('2026-11-23'), dinner('2026-11-24'), lunch('2026-11-28')],
    preferences,
  }
  const drafts = [{ date: '2026-11-26', slot: 'dinner' as const }]

  test('from today on, the dinners with neither a meal nor a proposal', () => {
    expect(openEvenings(week, drafts, '2026-11-23', '2026-11-23')).toEqual([
      '2026-11-25',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ])
    expect(openEvenings(week, drafts, '2026-11-23', '2026-11-28')).toEqual([
      '2026-11-28',
      '2026-11-29',
    ])
  })

  test('two or more open days in a row fold; a planned lunch or an opened day stays a day', () => {
    const entries = weekEntries(week, [], '2026-11-23', '2026-11-23')
    expect(entries).toEqual([
      { kind: 'day', date: '2026-11-23' },
      { kind: 'day', date: '2026-11-24' },
      { kind: 'open', dates: ['2026-11-25', '2026-11-26', '2026-11-27'] },
      { kind: 'day', date: '2026-11-28' },
      { kind: 'day', date: '2026-11-29' },
    ])
    const opened = weekEntries(week, [], '2026-11-23', '2026-11-23', new Set(['2026-11-26']))
    expect(opened.map((entry) => entry.kind)).toEqual(['day', 'day', 'day', 'day', 'day', 'day', 'day'])
    // A proposal on Thursday splits the run.
    expect(weekEntries(week, drafts, '2026-11-23', '2026-11-23').some((e) => e.kind === 'open')).toBe(false)
  })

  test('a proposal for a slot since switched off still keeps its day out of the fold', () => {
    const lunchDraft = [{ date: '2026-11-26', slot: 'lunch' as const }]
    const entries = weekEntries(week, lunchDraft, '2026-11-23', '2026-11-23')
    expect(entries.some((entry) => entry.kind === 'day' && entry.date === '2026-11-26')).toBe(true)
    expect(entries.some((entry) => entry.kind === 'open' && entry.dates.includes('2026-11-26'))).toBe(false)
  })

  test('Plan these opens Plan mijn week on just those days', () => {
    const only = choicesFor('2026-11-23', ['2026-11-25', '2026-11-26'])
    const days = planDays('2026-11-23', data, planSlotChoices(preferences), ['dinner'], only, '2026-11-24')
    expect(planDates(days).dates).toEqual(['2026-11-25', '2026-11-26'])
  })
})
