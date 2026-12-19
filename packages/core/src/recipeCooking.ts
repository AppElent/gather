/**
 * Cooking from a recipe page (APP-1257): scaling its ingredients, finding
 * the durations in its steps, and the check-offs, servings and timers one
 * device keeps for a while.
 *
 * Both clients and the MCP recipe card scale with `scaleIngredient`, so a
 * line reads the same everywhere. Nothing here writes to the recipe: scaling
 * is a view, and the cook state lives on the device for `COOK_STATE_HOURS`.
 */

import type { Locale } from './i18n'

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 1 / 4,
  '½': 1 / 2,
  '¾': 3 / 4,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 1 / 8,
}

// Longest forms first: a mixed number before a fraction before a grouped
// number ("1.000", "1,000") before a plain one. A grouped number never starts
// with 0, so "0.125 l" stays a decimal, and a group ends at three digits, so
// "1.2345 kg" is one decimal and not "1.234" before a "5".
const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*\s*[¼½¾⅓⅔⅛]|[1-9]\d{0,2}(?:[.,]\d{3}(?!\d))+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`
const LEADING = new RegExp(
  String.raw`^(\s*)(${NUMBER})(?:\s*(-|–|tot|to)\s*(${NUMBER}))?`,
)

/**
 * Thousands as the UI language groups them: "1.000" and "1.000,5" in Dutch,
 * "1,000" and "1,000.5" in English. Anything else is read as a decimal with a
 * point or a comma ("1,5", "1.5"), as before.
 */
const GROUPED: Record<Locale, { pattern: RegExp; group: RegExp }> = {
  nl: { pattern: /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/, group: /\./g },
  en: { pattern: /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/, group: /,/g },
}

function parseAmount(text: string, locale: Locale): number {
  const trimmed = text.trim()
  const grouped = GROUPED[locale]
  if (grouped.pattern.test(trimmed))
    return Number(trimmed.replace(grouped.group, '').replace(',', '.'))
  const unicode = trimmed.match(/^(\d*)\s*([¼½¾⅓⅔⅛])$/)
  if (unicode)
    return Number(unicode[1] || 0) + (UNICODE_FRACTIONS[unicode[2]] ?? 0)
  const mixed = trimmed.match(/^(\d+)\s+(\d+)\/(\d+)$/)
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3])
  const fraction = trimmed.match(/^(\d+)\/(\d+)$/)
  if (fraction) return Number(fraction[1]) / Number(fraction[2])
  return Number(trimmed.replace(',', '.'))
}

/**
 * An ingredient line for `factor` times the servings it was written for.
 *
 * Ingredients are free text ("2 1/2 cups flour", "1,5 dl melk", "salt"), so
 * only a leading quantity is scaled: a number, a decimal with a point or a
 * comma, a fraction, a mixed number, a unicode fraction, or a range of them.
 * A line without one is left as written. `locale` is the UI language: it
 * says whether "1.000" is a thousand (Dutch) or "1,000" is (English).
 */
export function scaleIngredient(
  line: string,
  factor: number,
  locale: Locale,
  format: (value: number) => string,
): string {
  if (factor === 1) return line
  const match = line.match(LEADING)
  if (!match) return line
  const [whole, indent, first, separator, second] = match
  const low = parseAmount(first, locale) * factor
  if (!Number.isFinite(low)) return line
  const rest = line.slice(whole.length)
  if (separator && second !== undefined) {
    const high = parseAmount(second, locale) * factor
    return `${indent}${format(low)}${separator === '-' || separator === '–' ? '–' : ` ${separator} `}${format(high)}${rest}`
  }
  return `${indent}${format(low)}${rest}`
}

/** A duration written in a step: where it is, what it says, how long it is. */
export interface StepDuration {
  /** The words as written, such as "10–15 minuten". */
  label: string
  /** The low end of a range: "10–15 minutes" runs for 10. */
  seconds: number
  /** Where `label` starts in the step. */
  index: number
}

const DURATION_NUMBER = String.raw`(?:\d+(?:[.,]\d+)?\s?[¼½¾⅓⅔]?|[¼½¾⅓⅔])`
const DURATION_UNITS: readonly [RegExp, number][] = [
  [/^(?:uur|uren|hours?|hrs?|h)$/i, 3600],
  [/^(?:minuten|minuut|minutes?|mins?|min)$/i, 60],
  [/^(?:seconden|seconde|seconds?|secs?|sec)$/i, 1],
]
const DURATION = new RegExp(
  String.raw`(?<![\p{L}\d.,])(${DURATION_NUMBER})(?:\s*(?:-|–|—|tot|to|à|of|or)\s*(${DURATION_NUMBER}))?\s*(uur|uren|hours?|hrs?|h|minuten|minuut|minutes?|mins?|min|seconden|seconde|seconds?|secs?|sec)(?![\p{L}])\.?`,
  'giu',
)

/** How long a device keeps a recipe's check-offs, servings and timers. */
export const COOK_STATE_HOURS = 12

/**
 * The longest timer: the time a device keeps cook state, so a timer never
 * outlives the state that can stop it (and cancel its notification). A
 * longer "duration" is a rise or a marinade, not something to watch.
 */
const LONGEST_TIMER = COOK_STATE_HOURS * 3600

/** Between two parts of one duration: "1 uur en 30 minuten", "1 h 30 min". */
const JOINS_PARTS = /^\s*(?:en|and|&)?\s*$/i

function durationNumber(text: string): number {
  const trimmed = text.replace(/\s/g, '')
  const fraction = trimmed.match(/^(\d*(?:[.,]\d+)?)([¼½¾⅓⅔])$/)
  if (fraction)
    return Number(fraction[1].replace(',', '.') || 0) + UNICODE_FRACTIONS[fraction[2]]
  return Number(trimmed.replace(',', '.'))
}

/**
 * The durations a step names ("20 min", "1 uur", "1½ h", "10–15 minuten"),
 * in the order they appear. A range runs for its low end, because a cook
 * checks early rather than late.
 */
export function findDurations(step: string): StepDuration[] {
  // Each match with its unit's size; a range is never joined to another part.
  const parts: (StepDuration & { scale: number; range: boolean })[] = []
  for (const match of step.matchAll(DURATION)) {
    const [whole, low, high, unit] = match
    const scale = DURATION_UNITS.find(([pattern]) => pattern.test(unit))?.[1]
    const seconds = Math.round(durationNumber(low) * (scale ?? 0))
    if (!scale || !Number.isFinite(seconds) || seconds <= 0) continue
    parts.push({
      label: whole.replace(/\.$/, '').trim(),
      seconds,
      index: match.index ?? 0,
      scale,
      range: high !== undefined,
    })
  }
  // "1 uur en 30 minuten" is one 90-minute timer: a part joins the one
  // before it when its unit is smaller and only "en", "and" or a space sits
  // between them.
  const joined: typeof parts = []
  for (const part of parts) {
    const previous = joined.at(-1)
    const gap = previous
      ? step.slice(previous.index + previous.label.length, part.index)
      : ''
    if (
      previous &&
      !previous.range &&
      !part.range &&
      part.scale < previous.scale &&
      JOINS_PARTS.test(gap)
    ) {
      joined[joined.length - 1] = {
        ...previous,
        label: step.slice(previous.index, part.index + part.label.length),
        seconds: previous.seconds + part.seconds,
        scale: part.scale,
      }
    } else joined.push(part)
  }
  return joined
    .filter((part) => part.seconds <= LONGEST_TIMER)
    .map(({ label, seconds, index }) => ({ label, seconds, index }))
}

/** A running timer's clock: "4:05", or "1:04:05" from an hour. */
export function timerClock(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`
}

export const MIN_SERVINGS = 1
export const MAX_SERVINGS = 24
/** A recipe that does not say how many it serves offers these instead. */
export const COOK_MULTIPLIERS = [0.5, 1, 2] as const
export type CookMultiplier = (typeof COOK_MULTIPLIERS)[number]

/** A timer started from a step. */
export interface CookTimer {
  /** The step's number, from 1; one timer per step at a time. */
  step: number
  /** The duration as the step wrote it. */
  label: string
  endsAt: number
  /** The phone's scheduled notification, to cancel when stopped. */
  notificationId?: string
}

/**
 * What one device remembers of cooking one recipe. `done` holds `i<n>` for
 * an ingredient and `s<n>` for a step, both counted from 0.
 */
export interface CookState {
  servings?: number
  multiplier?: CookMultiplier
  done: string[]
  timers: CookTimer[]
}

export const EMPTY_COOK_STATE: CookState = { done: [], timers: [] }

export function ingredientKey(index: number) {
  return `i${index}`
}

export function stepKey(index: number) {
  return `s${index}`
}

/** The device key a recipe's cook state is stored under. */
export function cookStateKey(recipeId: string) {
  return `gather:recipes:cook:${recipeId}` as const
}

function isTimer(value: unknown): value is CookTimer {
  const timer = value as Partial<CookTimer> | null
  return (
    typeof timer?.step === 'number' &&
    typeof timer.label === 'string' &&
    typeof timer.endsAt === 'number' &&
    (timer.notificationId === undefined ||
      typeof timer.notificationId === 'string')
  )
}

/**
 * The stored state, or the empty one when nothing readable was stored or it
 * was last changed more than `COOK_STATE_HOURS` ago.
 */
export function readCookState(raw: string | null, now: number): CookState {
  if (!raw) return EMPTY_COOK_STATE
  try {
    const value = JSON.parse(raw) as Partial<CookState> & { savedAt?: unknown }
    if (typeof value.savedAt !== 'number') return EMPTY_COOK_STATE
    if (now - value.savedAt > COOK_STATE_HOURS * 3600_000)
      return EMPTY_COOK_STATE
    const servings =
      typeof value.servings === 'number' &&
      Number.isInteger(value.servings) &&
      value.servings >= MIN_SERVINGS &&
      value.servings <= MAX_SERVINGS
        ? value.servings
        : undefined
    const multiplier = COOK_MULTIPLIERS.find((m) => m === value.multiplier)
    return {
      ...(servings ? { servings } : {}),
      ...(multiplier ? { multiplier } : {}),
      done: Array.isArray(value.done)
        ? value.done.filter((key): key is string => typeof key === 'string')
        : [],
      timers: Array.isArray(value.timers) ? value.timers.filter(isTimer) : [],
    }
  } catch {
    return EMPTY_COOK_STATE
  }
}

/** The state to store, stamped now so the 12 hours count from the last change. */
export function writeCookState(state: CookState, now: number): string {
  return JSON.stringify({ ...state, savedAt: now })
}

/** Whether the state holds nothing worth storing. */
export function isEmptyCookState(state: CookState): boolean {
  return (
    !state.servings &&
    !state.multiplier &&
    state.done.length === 0 &&
    state.timers.length === 0
  )
}

/**
 * How much to scale a recipe by: the chosen servings over the written ones,
 * or the chosen multiplier when the recipe does not say how many it serves.
 */
export function cookFactor(
  recipeServings: number | undefined,
  state: CookState,
): number {
  if (recipeServings)
    return (state.servings ?? recipeServings) / recipeServings
  return state.multiplier ?? 1
}

/**
 * A recipe without servings, scaled by a multiplier, as Add to groceries
 * reads it: the lines count as written for 2 (a stand-in, so ½× is a whole
 * 1 and the sheet's arithmetic is unchanged) and are wanted for 2 × the
 * multiplier. Undefined when nothing is scaled.
 */
export function multipliedServings(
  multiplier: number | undefined,
): { written: number; wanted: number } | undefined {
  if (!multiplier || multiplier === 1) return undefined
  return { written: 2, wanted: 2 * multiplier }
}

/** Adds or removes a check-off. */
export function toggleDone(state: CookState, key: string): CookState {
  return {
    ...state,
    done: state.done.includes(key)
      ? state.done.filter((done) => done !== key)
      : [...state.done, key],
  }
}

/**
 * The state with a phone's notification id on the timer it belongs to, or
 * undefined when that timer is no longer there (stopped or replaced).
 */
export function withNotificationId(
  state: CookState,
  timer: { step: number; endsAt: number },
  notificationId: string,
): CookState | undefined {
  const matches = (t: CookTimer) =>
    t.step === timer.step && t.endsAt === timer.endsAt
  if (!state.timers.some(matches)) return undefined
  return {
    ...state,
    timers: state.timers.map((t) => (matches(t) ? { ...t, notificationId } : t)),
  }
}

/**
 * The state with the notification ids another screen stored for the same
 * timers (same step, same end) and this one never got: a recipe closed and
 * opened again while iOS was asking (APP-1848). A timer that has its own id,
 * or is no longer in `stored`, is left as it is.
 */
export function withStoredNotificationIds(
  state: CookState,
  stored: CookState,
): CookState {
  const missing = (timer: CookTimer) =>
    timer.notificationId === undefined &&
    stored.timers.find(
      (s) =>
        s.step === timer.step &&
        s.endsAt === timer.endsAt &&
        s.notificationId !== undefined,
    )?.notificationId
  if (!state.timers.some(missing)) return state
  return {
    ...state,
    timers: state.timers.map((timer) => {
      const notificationId = missing(timer)
      return notificationId ? { ...timer, notificationId } : timer
    }),
  }
}

/** The timers, soonest first. */
export function timersBySoonest(timers: readonly CookTimer[]): CookTimer[] {
  return [...timers].sort((a, b) => a.endsAt - b.endsAt)
}
