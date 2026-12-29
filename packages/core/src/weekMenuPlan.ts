/**
 * Plan mijn week's arithmetic, without React (APP-319, designs/meal-planner
 * §3): which days the start sheet may fill, which slots it offers, the
 * "Gather houdt rekening met" rows, and a draft's reason line. The server
 * decides what is actually empty again when it plans; this is what the sheet
 * shows before asking.
 */
import { addDays } from './civilDate'
import { fmt, type Locale, plural } from './i18n'
import { MEAL_SLOTS, type MealSlot, weekdayIndex } from './mealPlanner'
import type { Messages } from './messages'
import {
  awayAt,
  busyEvent,
  clock,
  daySlots,
  eatersOf,
  joinNames,
  mealIn,
  type WeekData,
  weekdayName,
} from './weekMenu'
import type { WeekPlanWish } from './weekPlan'

/** A proposed meal, as `mealPlanDrafts.list` returns it (the fields read here). */
export interface Draft {
  date: string
  slot: MealSlot
  reason?: string
  prepMinutes?: number
  wishes?: WeekPlanWish[]
  wish?: string
}

type Words = Messages['mealPlanner']
type PrefWords = Messages['mealPreferences']

export type PlanDayState = 'planned' | 'fill' | 'skip'

export interface PlanSlotChoice {
  slot: MealSlot
  /** The weekdays the Group plans this slot, Monday first. */
  days: number[]
}

/** The slots the Group plans at all, with their weekdays, breakfast first. */
export function planSlotChoices(
  preferences: WeekData['preferences'],
): PlanSlotChoice[] {
  return MEAL_SLOTS.filter((slot) => preferences.slots[slot].enabled)
    .map((slot) => ({ slot, days: [...preferences.slots[slot].days].sort() }))
    .filter((choice) => choice.days.length > 0)
}

/** The slots on by default: dinner when the Group plans it, else the first. */
export function defaultPlanSlots(choices: readonly PlanSlotChoice[]): MealSlot[] {
  if (choices.some((choice) => choice.slot === 'dinner')) return ['dinner']
  return choices.slice(0, 1).map((choice) => choice.slot)
}

/** A slot chip's label: "Lunch (za, zo)", or the slot alone on every day. */
export function slotChipLabel(
  choice: PlanSlotChoice,
  words: Words,
  prefWords: PrefWords,
) {
  const name = words.slots[choice.slot]
  if (choice.days.length === 7) return name
  return fmt(words.plan.slotDays, {
    slot: name,
    days: choice.days.map((day) => prefWords.dayShort[day]).join(', '),
  })
}

/** The chosen slots a day has, by the Group's plan for that weekday. */
function slotsOn(
  choices: readonly PlanSlotChoice[],
  slots: readonly MealSlot[],
  date: string,
): MealSlot[] {
  const weekday = weekdayIndex(date)
  return choices
    .filter((choice) => slots.includes(choice.slot) && choice.days.includes(weekday))
    .map((choice) => choice.slot)
}

/**
 * Whether a day is off for these slots (APP-2174): the Group plans none of
 * them that weekday and none holds a meal. Such a day starts skipped; turned
 * on, every chosen slot counts there.
 */
export function dayIsOff(
  data: Pick<WeekData, 'meals'>,
  choices: readonly PlanSlotChoice[],
  slots: readonly MealSlot[],
  date: string,
) {
  return (
    slotsOn(choices, slots, date).length === 0 &&
    !slots.some((slot) => mealIn(data.meals, date, slot))
  )
}

/**
 * Whether a day has nothing left to fill for these slots: every chosen slot
 * the Group plans that day holds a meal, or a chosen slot holds one on a day
 * the Group no longer plans it. A meal that exists stays planned; removing it
 * is the week's job.
 */
export function dayIsPlanned(
  data: Pick<WeekData, 'meals'>,
  choices: readonly PlanSlotChoice[],
  slots: readonly MealSlot[],
  date: string,
) {
  return (
    !dayIsOff(data, choices, slots, date) &&
    slotsOn(choices, slots, date).every((slot) => mealIn(data.meals, date, slot))
  )
}

/**
 * The empty slots the plan would fill on these days. On `offDates`, days off
 * for these slots that the person turned on, every chosen slot counts.
 */
export function emptyTargets(
  data: Pick<WeekData, 'meals'>,
  choices: readonly PlanSlotChoice[],
  slots: readonly MealSlot[],
  dates: readonly string[],
  offDates: readonly string[] = [],
) {
  return dates.flatMap((date) =>
    (offDates.includes(date) ? MEAL_SLOTS.filter((slot) => slots.includes(slot)) : slotsOn(choices, slots, date))
      .filter((slot) => !mealIn(data.meals, date, slot))
      .map((slot) => ({ date, slot })),
  )
}

/** A day starts as fill from today on, unless it is off for these slots. */
function startsFilled(date: string, today: string, off: boolean) {
  return date >= today && !off
}

/**
 * The days the person set in Plan mijn week (APP-2174): `true` fills the day,
 * `false` skips it. A day not in it keeps its default, which follows the
 * chosen slots; a set day keeps its choice when the slots change.
 */
export type PlanDayChoices = ReadonlyMap<string, boolean>

/**
 * Plan mijn week opening on just `dates` ("Plan these", APP-1260): every day
 * of the week is set, so choosing other slots adds no day.
 */
export function choicesFor(weekStart: string, dates: readonly string[]): Map<string, boolean> {
  const wanted = new Set(dates)
  return new Map(
    Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index)
      return [date, wanted.has(date)] as const
    }),
  )
}

/** The choices with one day turned the other way from how it shows now. */
export function toggledChoice(
  choices: PlanDayChoices,
  days: readonly { date: string; state: PlanDayState }[],
  date: string,
): Map<string, boolean> {
  const next = new Map(choices)
  const day = days.find((entry) => entry.date === date)
  if (day && day.state !== 'planned') next.set(date, day.state === 'skip')
  return next
}

/**
 * The evenings still open this week (APP-1260): from today on, the days whose
 * dinner slot is on and holds neither a meal nor a proposal.
 */
export function openEvenings(
  data: Pick<WeekData, 'meals' | 'preferences'>,
  drafts: readonly Pick<Draft, 'date' | 'slot'>[],
  weekStart: string,
  today: string,
): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)).filter(
    (date) =>
      date >= today &&
      daySlots(data.preferences, date, []).includes('dinner') &&
      !mealIn(data.meals, date, 'dinner') &&
      !draftIn(drafts, date, 'dinner'),
  )
}

/** One entry of the phone's week: a day, or a run of open evenings folded into one row. */
export type WeekEntry =
  | { kind: 'day'; date: string }
  | { kind: 'open'; dates: string[] }

/**
 * The phone's week with open evenings folded (APP-1260): two or more days in
 * a row that are open evenings with nothing else planned (no lunch, no
 * proposal) become one row. A day the person opened (`expanded`) shows as a
 * day again and splits the run.
 */
export function weekEntries(
  data: Pick<WeekData, 'meals' | 'preferences'>,
  drafts: readonly Pick<Draft, 'date' | 'slot'>[],
  weekStart: string,
  today: string,
  expanded: ReadonlySet<string> = new Set(),
): WeekEntry[] {
  const open = new Set(openEvenings(data, drafts, weekStart, today))
  const folds = (date: string) =>
    open.has(date) &&
    !expanded.has(date) &&
    // Any proposal keeps the day open, even one for a slot since switched off.
    !drafts.some((draft) => draft.date === date) &&
    daySlots(data.preferences, date, data.meals).every(
      (slot) => !mealIn(data.meals, date, slot),
    )
  const entries: WeekEntry[] = []
  let run: string[] = []
  const flush = () => {
    if (run.length >= 2) entries.push({ kind: 'open', dates: run })
    else for (const date of run) entries.push({ kind: 'day', date })
    run = []
  }
  for (let index = 0; index < 7; index++) {
    const date = addDays(weekStart, index)
    if (folds(date)) {
      run.push(date)
      continue
    }
    flush()
    entries.push({ kind: 'day', date })
  }
  flush()
  return entries
}

/**
 * Each day of the week as the grid shows it: planned (locked), or fill or
 * skip. A day starts as fill from today on and as skip before it or when it
 * is off for these slots (`off`, APP-2174); `chosen` holds the days the
 * person set. With no slot chosen nothing can be planned, so every day shows
 * skipped (APP-2236); `chosen` is kept, so choosing a slot again brings the
 * person's days back.
 */
export function planDays(
  weekStart: string,
  data: Pick<WeekData, 'meals'>,
  choices: readonly PlanSlotChoice[],
  slots: readonly MealSlot[],
  chosen: PlanDayChoices,
  today: string,
): { date: string; state: PlanDayState; off: boolean }[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index)
    if (slots.length === 0) return { date, state: 'skip' as const, off: true }
    const off = dayIsOff(data, choices, slots, date)
    if (!off && dayIsPlanned(data, choices, slots, date))
      return { date, state: 'planned' as const, off }
    const fill = chosen.get(date) ?? startsFilled(date, today, off)
    return { date, state: fill ? ('fill' as const) : ('skip' as const), off }
  })
}

/** The days to fill and, of those, the ones off for these slots (`offDates`). */
export function planDates(days: readonly { date: string; state: PlanDayState; off: boolean }[]) {
  const fill = days.filter((day) => day.state === 'fill')
  return {
    dates: fill.map((day) => day.date),
    offDates: fill.filter((day) => day.off).map((day) => day.date),
  }
}

/** One "Gather houdt rekening met" row; a row with nothing to say is left out. */
export interface PlanUse {
  kind: 'preferences' | 'calendar' | 'eaters' | 'stock'
  label: string
  sub: string
}

export function planUses({
  data,
  dates,
  lowNames,
  stockNames,
  words,
  prefWords,
  locale,
}: {
  data: WeekData
  /** The days the plan fills. */
  dates: readonly string[]
  lowNames: readonly string[]
  stockNames: readonly string[]
  words: Words
  prefWords: PrefWords
  locale: Locale
}): PlanUse[] {
  const plan = words.plan
  const prefs = data.preferences
  const parts = [
    ...prefs.allergens.map((allergen) =>
      fmt(plan.noAllergen, {
        name: prefWords.allergies.names[allergen].toLocaleLowerCase(locale),
      }),
    ),
    ...prefs.diets.map((diet) => prefWords.diet.names[diet].toLocaleLowerCase(locale)),
    ...prefs.dislikes.slice(0, 2).map((name) => fmt(plan.dislike, { name })),
    prefs.meatFreeNights > 0
      ? plural(locale, prefs.meatFreeNights, plan.meatFree)
      : null,
    prefs.fishDays.length > 0
      ? fmt(plan.fishDay, {
          days: prefs.fishDays.map((day) => prefWords.dayShort[day]).join(', '),
        })
      : null,
  ].filter((part): part is string => Boolean(part))
  const weekdayMax = prefs.cookingMinutes.slice(0, 5)
  if (parts.length === 0 && weekdayMax.every((m) => m !== null && m === weekdayMax[0]))
    parts.push(fmt(plan.maxMinutes, { minutes: weekdayMax[0] as number }))
  const uses: PlanUse[] = [
    {
      kind: 'preferences',
      label: plan.usesPreferences,
      sub: parts.length > 0 ? parts.join(' · ') : plan.usesPreferencesNone,
    },
  ]
  if (prefs.smart.useCalendar) {
    const busy = dates.flatMap((date) => {
      const event = busyEvent(data.events, date)
      return event
        ? [
            fmt(plan.busyEvening, {
              day: weekdayName(date, locale),
              title: event.title,
              time: clock(event.startMinutes),
            }),
          ]
        : []
    })
    if (busy.length > 0)
      uses.push({ kind: 'calendar', label: plan.usesCalendar, sub: busy.join(' · ') })
    if (data.members.length > 1) {
      const fewer = dates.flatMap((date) => {
        const away = awayAt(data.events, date, 'dinner')
        if (away.size === 0) return []
        const names = data.members
          .filter((member) => away.has(member.userId))
          .map((member) => member.name)
        if (names.length === 0) return []
        return [
          fmt(plan.fewerEaters, {
            day: weekdayName(date, locale),
            names: joinNames(names, words),
            count: eatersOf(data, date, 'dinner').length,
          }),
        ]
      })
      if (fewer.length > 0)
        uses.push({ kind: 'eaters', label: plan.usesEaters, sub: fewer.join(' · ') })
    }
  }
  if (prefs.smart.useStock && lowNames.length + stockNames.length > 0) {
    const stock = [
      ...lowNames.slice(0, 2).map((name) => fmt(plan.runningLow, { name })),
      ...stockNames.slice(0, 3).map((name) => name.toLocaleLowerCase(locale)),
    ]
    uses.push({ kind: 'stock', label: plan.usesStock, sub: stock.join(' · ') })
  }
  return uses
}

/**
 * A draft's line under its title: the model's reason and the minutes, or,
 * for a pick the rules made, the minutes and "volgens jullie regels".
 */
export function draftReason(draft: Pick<Draft, 'reason' | 'prepMinutes'>, words: Words) {
  const minutes = draft.prepMinutes
    ? fmt(words.minutes, { minutes: draft.prepMinutes })
    : null
  if (draft.reason) return [draft.reason, minutes].filter(Boolean).join(' · ')
  return [minutes, words.proposal.byRules].filter(Boolean).join(' · ')
}

/**
 * An Iets anders alternative's reason line: the model's reason, or for a pick
 * the rules made, what it uses from stock (running low first) and the
 * evening's time it fits, else "volgens jullie regels". An answer from a
 * server without `rulesReason` gets the last.
 */
export function swapReason(
  alt: {
    reason?: string
    source: 'ai' | 'rules'
    rulesReason?: { low: string[]; inStock: string[]; fitsMinutes?: number }
  },
  words: Words,
  locale: Locale,
): string | null {
  if (alt.reason) return alt.reason
  if (alt.source !== 'rules') return null
  const why = alt.rulesReason
  const lower = (name: string) => name.toLocaleLowerCase(locale)
  const parts = [
    ...(why?.low ?? []).map((name) => fmt(words.plan.runningLow, { name })),
    why?.inStock.length
      ? fmt(words.swap.reasonStock, { names: joinNames(why.inStock.map(lower), words) })
      : null,
    why?.fitsMinutes ? fmt(words.swap.reasonFits, { minutes: why.fitsMinutes }) : null,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : words.proposal.byRules
}

/** The slots a day shows: the day's own, and any slot with a draft. */
export function cardSlots(
  data: Pick<WeekData, 'preferences' | 'meals'>,
  drafts: readonly Pick<Draft, 'date' | 'slot'>[],
  date: string,
): MealSlot[] {
  const own = daySlots(data.preferences, date, data.meals)
  return MEAL_SLOTS.filter((slot) => own.includes(slot) || draftIn(drafts, date, slot))
}

/** The draft for one slot, if the open proposal has one. */
export function draftIn<T extends Pick<Draft, 'date' | 'slot'>>(drafts: readonly T[], date: string, slot: MealSlot) {
  return drafts.find((draft) => draft.date === date && draft.slot === slot)
}

/**
 * What the week's open proposal was planned with, for the start sheet to open
 * on (APP-778). Every draft of a plan carries the same wishes; a later
 * Ander voorstel may have changed its own, so the newest-looking one is not
 * special: the first draft that has any is read. `undefined` when none do.
 */
export function storedWishes(drafts: readonly Pick<Draft, 'wishes' | 'wish'>[]) {
  const draft = drafts.find((d) => (d.wishes?.length ?? 0) > 0 || d.wish)
  return draft ? { wishes: draft.wishes ?? [], wish: draft.wish ?? '' } : undefined
}
