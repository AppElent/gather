/**
 * How a calendar event repeats (APP-330), and the dates it falls on.
 *
 * A repeating event is one `calendarEvents` row with a rule; its occurrences
 * are worked out for the window a screen asks for and never stored. Only an
 * occurrence that differs (moved, edited or cancelled) has a row of its own,
 * an exception keyed by the date it originally fell on.
 *
 * The rules, decided on 16 Sept and in the approved design (27 Nov):
 *
 * - Every N days, weeks (on chosen weekdays), months or years.
 * - Monthly on day N, on the nth weekday ("2nd Tuesday", or the last one), or
 *   on the month's last day. A day that does not exist in a month (the 31st,
 *   29 February) is skipped, not moved: "last day" is the explicit rule for
 *   month ends. Unlike a repeating task (`taskRepeat.ts`), which lands on the
 *   month's last day instead.
 * - Yearly on the start's month and day, so 29 February repeats in leap
 *   years only.
 * - It ends never, on a date (inclusive), or after N occurrences. A cancelled
 *   occurrence still counts towards N, as in iCalendar.
 * - Only dates the rule names are occurrences: a weekly rule on Tuesdays that
 *   starts on a Monday begins the next day.
 *
 * Every function is pure and takes civil `YYYY-MM-DD` days, so a time zone or
 * daylight saving never moves an occurrence.
 */
import {
  addDays,
  compareIsoDates,
  daysBetween,
  daysInMonth,
  isIsoDate,
  isoWeekday,
  mondayStart,
  parseIsoDate,
} from './civilDate'

export const EVENT_REPEAT_UNITS = ['day', 'week', 'month', 'year'] as const
export type EventRepeatUnit = (typeof EVENT_REPEAT_UNITS)[number]

/** The largest N in "every N" and in "after N times". */
export const EVENT_REPEAT_EVERY_MAX = 99
export const EVENT_REPEAT_COUNT_MAX = 999

/** 1st to 4th, or -1 for the last such weekday in the month. */
export const EVENT_REPEAT_NTHS = [1, 2, 3, 4, -1] as const
export type EventRepeatNth = (typeof EVENT_REPEAT_NTHS)[number]

export type EventMonthRule =
  | { day: number }
  | { nth: EventRepeatNth; weekday: number }
  | { last: true }

export type EventRepeatEnds =
  | { never: true }
  | { until: string }
  | { count: number }

export interface EventRepeat {
  unit: EventRepeatUnit
  every: number
  /** Monday 1 to Sunday 7; weekly rules only. */
  weekdays?: number[]
  /** Monthly rules only; absent is the start's day of the month. */
  monthRule?: EventMonthRule
  ends: EventRepeatEnds
}

/** The presets the editor's Repeat row offers before Custom…. */
export type EventRepeatPreset = 'never' | EventRepeatUnit | 'custom'

/** The rule a preset means for a series starting on `date`. */
export function presetRepeat(
  preset: Exclude<EventRepeatPreset, 'never' | 'custom'>,
  date: string,
): EventRepeat {
  if (preset === 'week')
    return {
      unit: 'week',
      every: 1,
      weekdays: [isoWeekday(date)],
      ends: { never: true },
    }
  return { unit: preset, every: 1, ends: { never: true } }
}

/**
 * Which preset a rule reads as: a plain "every 1" with nothing chosen beyond
 * what the start date implies. Anything else is Custom.
 */
export function repeatPreset(
  repeat: EventRepeat | null | undefined,
  date: string,
): EventRepeatPreset {
  if (!repeat) return 'never'
  if (repeat.every !== 1 || !('never' in repeat.ends)) return 'custom'
  if (repeat.unit === 'week')
    return (repeat.weekdays ?? []).length === 1 &&
      repeat.weekdays?.[0] === isoWeekday(date)
      ? 'week'
      : 'custom'
  if (repeat.unit === 'month' && repeat.monthRule) {
    const start = parseIsoDate(date)
    return 'day' in repeat.monthRule && repeat.monthRule.day === start?.day
      ? 'month'
      : 'custom'
  }
  return repeat.unit
}

export type EventRepeatError =
  | 'invalidRepeat'
  | 'repeatUntilBeforeStart'

/**
 * The rule as stored: fields its unit does not use dropped, weekdays sorted
 * and unique. Null when the rule is not one this module can expand; the
 * reason is `validateEventRepeat`'s.
 */
export function normalizeEventRepeat(
  repeat: EventRepeat,
  date: string,
): EventRepeat | null {
  return validateEventRepeat(repeat, date) ? null : normalized(repeat)
}

function normalized(repeat: EventRepeat): EventRepeat {
  const ends: EventRepeatEnds =
    'until' in repeat.ends
      ? { until: repeat.ends.until }
      : 'count' in repeat.ends
        ? { count: repeat.ends.count }
        : { never: true }
  const rule: EventRepeat = { unit: repeat.unit, every: repeat.every, ends }
  if (repeat.unit === 'week')
    rule.weekdays = [...new Set(repeat.weekdays ?? [])].sort((a, b) => a - b)
  if (repeat.unit === 'month' && repeat.monthRule) {
    const m = repeat.monthRule
    rule.monthRule =
      'day' in m
        ? { day: m.day }
        : 'nth' in m
          ? { nth: m.nth, weekday: m.weekday }
          : { last: true }
  }
  return rule
}

export function validateEventRepeat(
  repeat: EventRepeat,
  date: string,
): EventRepeatError | null {
  if (!EVENT_REPEAT_UNITS.includes(repeat.unit)) return 'invalidRepeat'
  if (
    !Number.isInteger(repeat.every) ||
    repeat.every < 1 ||
    repeat.every > EVENT_REPEAT_EVERY_MAX
  )
    return 'invalidRepeat'
  if (repeat.unit === 'week') {
    const days = repeat.weekdays ?? []
    if (
      days.length === 0 ||
      days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)
    )
      return 'invalidRepeat'
  }
  if (repeat.unit === 'month' && repeat.monthRule) {
    const m = repeat.monthRule
    if ('day' in m) {
      if (!Number.isInteger(m.day) || m.day < 1 || m.day > 31)
        return 'invalidRepeat'
    } else if ('nth' in m) {
      if (
        !EVENT_REPEAT_NTHS.includes(m.nth) ||
        !Number.isInteger(m.weekday) ||
        m.weekday < 1 ||
        m.weekday > 7
      )
        return 'invalidRepeat'
    } else if (!('last' in m) || m.last !== true) return 'invalidRepeat'
  }
  const ends = repeat.ends
  if ('until' in ends) {
    if (!isIsoDate(ends.until)) return 'invalidRepeat'
    if (compareIsoDates(ends.until, date) < 0) return 'repeatUntilBeforeStart'
  } else if ('count' in ends) {
    if (
      !Number.isInteger(ends.count) ||
      ends.count < 1 ||
      ends.count > EVENT_REPEAT_COUNT_MAX
    )
      return 'invalidRepeat'
  } else if (!('never' in ends) || ends.never !== true) return 'invalidRepeat'
  return null
}

/** Whether `candidate` is a date the rule names, ignoring where it ends. */
function matches(repeat: EventRepeat, start: string, candidate: string) {
  const s = parseIsoDate(start)
  const c = parseIsoDate(candidate)
  if (!s || !c) return false
  switch (repeat.unit) {
    case 'day':
      return daysBetween(start, candidate) % repeat.every === 0
    case 'week': {
      const weeks = daysBetween(mondayStart(start), mondayStart(candidate)) / 7
      return (
        weeks % repeat.every === 0 &&
        (repeat.weekdays ?? [isoWeekday(start)]).includes(isoWeekday(candidate))
      )
    }
    case 'month': {
      const months = (c.year - s.year) * 12 + (c.month - s.month)
      if (months % repeat.every !== 0) return false
      const rule = repeat.monthRule ?? { day: s.day }
      if ('day' in rule) return c.day === rule.day
      if ('last' in rule) return c.day === daysInMonth(c.year, c.month)
      if (isoWeekday(candidate) !== rule.weekday) return false
      if (rule.nth === -1) return c.day + 7 > daysInMonth(c.year, c.month)
      return Math.ceil(c.day / 7) === rule.nth
    }
    case 'year':
      return (
        (c.year - s.year) % repeat.every === 0 &&
        c.month === s.month &&
        c.day === s.day
      )
  }
}

/**
 * The next date on or after `from` the rule could name, a jump that never
 * passes one. Days step by N, weeks by a day, months to the next candidate
 * month's first day.
 */
function nextCandidate(repeat: EventRepeat, start: string, from: string) {
  if (repeat.unit === 'day') {
    const behind = daysBetween(start, from)
    const step = ((behind % repeat.every) + repeat.every) % repeat.every
    return step === 0 ? from : addDays(from, repeat.every - step)
  }
  return from
}

/** Days examined before a broken or sparse rule is given up on. */
const SCAN_LIMIT = 40_000

/**
 * The dates the series falls on in `[from, toExclusive)`, oldest first,
 * before exceptions. Walks from the series' start, because "after N times"
 * counts from there.
 */
export function occurrenceDates(
  repeat: EventRepeat,
  start: string,
  from: string,
  toExclusive: string,
): string[] {
  if (!isIsoDate(start) || validateEventRepeat(repeat, start)) return []
  const until = 'until' in repeat.ends ? repeat.ends.until : null
  const count = 'count' in repeat.ends ? repeat.ends.count : null
  const result: string[] = []
  let seen = 0
  // Without a count, the dates before the window need not be walked.
  let day =
    count === null && compareIsoDates(from, start) > 0
      ? nextCandidate(repeat, start, from)
      : start
  for (let scanned = 0; scanned < SCAN_LIMIT; scanned++) {
    if (compareIsoDates(day, toExclusive) >= 0) break
    if (until && compareIsoDates(day, until) > 0) break
    if (matches(repeat, start, day)) {
      seen++
      if (count !== null && seen > count) break
      if (compareIsoDates(day, from) >= 0) result.push(day)
    }
    day =
      repeat.unit === 'day' ? addDays(day, repeat.every) : addDays(day, 1)
  }
  return result
}

/** Whether the series falls on `date`, before exceptions. */
export function isOccurrence(
  repeat: EventRepeat,
  start: string,
  date: string,
): boolean {
  return occurrenceDates(repeat, start, date, addDays(date, 1)).length === 1
}

/** How many occurrences fall before `date`: what a split leaves behind. */
export function occurrencesBefore(
  repeat: EventRepeat,
  start: string,
  date: string,
): number {
  return occurrenceDates(
    { ...repeat, ends: { never: true } },
    start,
    start,
    date,
  ).length
}

/**
 * "This and following" from `date`: the rule the old series keeps, ending
 * the day before, and the rule the new series starting on `date` gets. A
 * count is shared out, so the two together still make N.
 */
export function splitRepeat(
  repeat: EventRepeat,
  start: string,
  date: string,
  next: EventRepeat = repeat,
): { before: EventRepeat; after: EventRepeat } {
  const before: EventRepeat = { ...repeat, ends: { until: addDays(date, -1) } }
  if ('count' in next.ends && next === repeat) {
    const left = Math.max(
      1,
      next.ends.count - occurrencesBefore(repeat, start, date),
    )
    return { before, after: { ...next, ends: { count: left } } }
  }
  return { before, after: next }
}

interface Plural {
  one: string
  other: string
}

/** The words `describeEventRepeat` needs: `calendar.repeat.summary`. */
export interface EventRepeatSummaryWords {
  every: Record<EventRepeatUnit, Plural>
  onDays: string
  onDay: string
  onNth: string
  onLast: string
  onDate: string
  until: string
  count: Plural
}

export interface EventRepeatNthWords {
  first: string
  second: string
  third: string
  fourth: string
  last: string
}

const NTH_KEYS = {
  1: 'first',
  2: 'second',
  3: 'third',
  4: 'fourth',
  [-1]: 'last',
} as const satisfies Record<EventRepeatNth, keyof EventRepeatNthWords>

export function nthWord(nth: EventRepeatNth, words: EventRepeatNthWords) {
  return words[NTH_KEYS[nth]]
}

/**
 * "Weekly on Tue, Thu", "Every 2 months on the last day until 1 Jan 2027":
 * a rule in a line. Weekday and date names come from the caller, in its
 * locale.
 */
export function describeEventRepeat(
  repeat: EventRepeat,
  start: string,
  words: EventRepeatSummaryWords,
  nths: EventRepeatNthWords,
  names: {
    /** Monday 1 to Sunday 7. */
    weekday: (day: number) => string
    /** A short weekday, for a list of several. */
    weekdayShort: (day: number) => string
    date: (date: string) => string
    /** "28 November", for a yearly rule. */
    dayAndMonth: (date: string) => string
  },
): string {
  const count = (forms: Plural, n: number) =>
    (n === 1 ? forms.one : forms.other).replace('{count}', String(n))
  const parts = [count(words.every[repeat.unit], repeat.every)]
  const fill = (template: string, values: Record<string, string>) =>
    template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole)
  if (repeat.unit === 'week') {
    const days = repeat.weekdays ?? [isoWeekday(start)]
    parts.push(
      fill(words.onDays, {
        days:
          days.length === 1
            ? names.weekday(days[0])
            : days.map(names.weekdayShort).join(', '),
      }),
    )
  } else if (repeat.unit === 'month') {
    const rule = repeat.monthRule ?? { day: parseIsoDate(start)?.day ?? 1 }
    if ('day' in rule) parts.push(fill(words.onDay, { day: String(rule.day) }))
    else if ('last' in rule) parts.push(words.onLast)
    else
      parts.push(
        fill(words.onNth, {
          nth: nthWord(rule.nth, nths),
          weekday: names.weekday(rule.weekday),
        }),
      )
  } else if (repeat.unit === 'year')
    parts.push(fill(words.onDate, { date: names.dayAndMonth(start) }))
  if ('until' in repeat.ends)
    parts.push(fill(words.until, { date: names.date(repeat.ends.until) }))
  else if ('count' in repeat.ends)
    parts.push(count(words.count, repeat.ends.count))
  return parts.join(' ')
}
