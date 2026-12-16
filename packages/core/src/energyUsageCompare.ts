/**
 * Verbruik's "Vergeleken" card (APP-1313, `designs/energy/usage_final.md`,
 * decision 2): this period next to the one before and the same one a year
 * earlier, over the same hours or days. Pure, so the phone and the web
 * compare the same thing.
 */
import { energyHourLabel } from './energyPricePresent'
import { amsterdamDayHours, amsterdamDayOf } from './energyUsage'
import {
  type UsageComparePlan,
  type UsageCompareRow,
  type UsageDayRow,
  type UsageHourRow,
  type UsagePeriodKind,
  usageCounted,
  usageMeasured,
  usagePeriodDays,
  usageWeekday,
} from './energyUsagePresent'
import { fmt } from './i18n'
import type { Messages } from './messages/en'

type EnergyWords = Messages['energy']

/** A period as `energyUsage.day`, `.week` and `.month` return it. */
export interface UsageComparePeriod {
  hasHourly: boolean
  hours: readonly UsageHourRow[]
  days: readonly UsageDayRow[]
}

export interface UsageComparison {
  /** "Vergeleken", or with the point a running period is compared up to. */
  title: string
  rows: UsageCompareRow[]
  /** Said when hours or days are left out because a period has no data there. */
  note: string | null
}

/**
 * One period's use by clock hour (a day) or by day number from 0. `counts` is
 * false for a part that cannot be compared: it has no data, or the clock had
 * that hour twice.
 */
type Parts = Map<number, { kwh: number; counts: boolean }>

/**
 * The hour on the clock an hour starts at. Not the hours since midnight:
 * those differ from it on the two days the clock changes.
 */
const clockHour = (at: number) =>
  Number(energyHourLabel(at, amsterdamDayOf(at), 'nl').slice(0, 2)) % 24

/**
 * The hours that make up a day's total; none when they do not add up to it.
 * Typed readings then count for the rest: the sun has hours but the grid has
 * not, say, and those hours alone would read as a day of less use.
 */
function wholeHours({ hours, days }: UsageComparePeriod) {
  const sum = hours.reduce(
    (total, hour) => total + (usageMeasured(hour) ? hour.consumptionKwh : 0),
    0,
  )
  return Math.abs(sum - (days[0]?.consumptionKwh ?? 0)) < 0.01 ? hours : []
}

const measuredHours = (period: UsageComparePeriod) =>
  wholeHours(period).filter(usageMeasured).length

/** A day with hours, but not all of them: its total is not a whole day's. */
const missesHours = (period: UsageComparePeriod) => {
  // A catch-up can include solar with no individual hourly figure. The
  // total's coverage still tells us if other hours are missing.
  const count = period.hours.filter(usageCounted).length
  return count > 0 && count < period.hours.length
}

/** How many hours the clock gives a day: 23 or 25 when it changes. */
const dayLength = (period: UsageComparePeriod) =>
  period.days[0] ? amsterdamDayHours(period.days[0].day).length : 0

/**
 * The parts of a week or month, or of a day as one whole: then it counts only
 * next to a `current` day that is as long, so an hour the clock skipped or
 * repeated never reads as a saving.
 */
function dayParts(
  kind: UsagePeriodKind,
  period: UsageComparePeriod,
  current: UsageComparePeriod,
): Parts {
  const partial =
    kind === 'day' &&
    (missesHours(period) || dayLength(period) !== dayLength(current))
  return new Map(
    period.days.map((day, index) => [
      index,
      { kwh: day.consumptionKwh, counts: usageMeasured(day) && !partial },
    ]),
  )
}

function hourParts(period: UsageComparePeriod): Parts {
  const parts: Parts = new Map()
  for (const hour of wholeHours(period)) {
    const key = clockHour(hour.hourStart)
    // The hour the clock goes back comes twice, and no other day has that.
    parts.set(key, {
      kwh: Math.max(0, hour.consumptionKwh),
      counts: usageMeasured(hour) && !parts.has(key),
    })
  }
  return parts
}

/**
 * Whether a day that is over is compared by the hour: an hour is missing in
 * one of the days, or the clock changed on one. A day with typed readings only
 * has no hours, so it gets no figure then; when this day is such a day, or no
 * other day has hours, whole days are all there is to compare.
 */
function unequalHours(
  current: UsageComparePeriod,
  periods: readonly (UsageComparePeriod | null)[],
): boolean {
  if (!measuredHours(current)) return false
  const hourly = periods.filter(
    (period): period is UsageComparePeriod =>
      period !== null && measuredHours(period) > 0,
  )
  return hourly.some(missesHours) || new Set(hourly.map(measuredHours)).size > 1
}

/** First excluded key of a running period; null when it is over. */
function runningEnd(
  kind: UsagePeriodKind,
  period: string,
  today: string,
  now: number,
): number | null {
  const index = usagePeriodDays(kind, period).indexOf(today)
  if (index < 0) return null
  return kind === 'day' ? clockHour(now) : index
}

/**
 * The periods of `plan` over the same hours (a day) or days (a week, a
 * month), so neither a gap nor a shorter period ever reads as a saving:
 *
 * - A running day counts completed clock hours. A running week or month
 *   counts completed days, excluding today from every row.
 * - Only an hour or day that every compared period has data for counts. So
 *   the hour a clock change skips or repeats counts in none, and whole days
 *   are compared only when they are equally long.
 * - A period that would leave less than half of them has no figure instead,
 *   and takes nothing away.
 * - A month that is over and has no gap is compared whole, also with a
 *   shorter one: that is how people read a month.
 * - A period with a day solar did not measure counts as one without data:
 *   its grid import alone would read as a saving (APP-1439).
 *
 * Null when this period has nothing to compare: no data, or a running day
 * with typed readings only, which has no hours to stop at.
 */
export function usageCompare({
  kind,
  plan,
  periods,
  today,
  now,
  words,
  locale,
}: {
  kind: UsagePeriodKind
  plan: readonly UsageComparePlan[]
  /** In the order of `plan`; null for a period that could not be read. */
  periods: readonly (UsageComparePeriod | null)[]
  today: string
  now: number
  words: EnergyWords
  locale: string
}): UsageComparison | null {
  const [plannedCurrent] = plan
  if (!plannedCurrent) return null
  const runsTo = runningEnd(kind, plannedCurrent.period, today, now)
  const until = runsTo ?? Number.POSITIVE_INFINITY
  // A running week or month excludes today and later days in every row.
  // For a day, the cutoff is an hour and its solar flag always applies.
  const usable = periods.map((period) =>
    period?.days.some((day, index) => day.solarUnmeasured && (kind === 'day' || index < until))
      ? null
      : period,
  )
  const [currentPeriod] = usable
  if (!currentPeriod) return null
  if (kind === 'day' && runsTo !== null && !currentPeriod.hasHourly) return null

  const byHour = kind === 'day' && (runsTo !== null || unequalHours(currentPeriod, usable))
  const parts = usable.map((period) =>
    period ? (byHour ? hourParts(period) : dayParts(kind, period, currentPeriod)) : null,
  )
  const current = parts[0] as Parts
  const sharedWith = (keys: readonly number[], each: Parts) =>
    keys.filter((key) => each.get(key)?.counts)
  const measured = [...current.keys()].filter(
    (key) => key < until && current.get(key)?.counts,
  )
  if (!measured.length) return null

  // The period with the most in common first, so a poor one never costs it.
  let keys = measured
  const compared: Parts[] = [current]
  const others = parts
    .slice(1)
    .filter((each) => each !== null)
    .sort((a, b) => sharedWith(measured, b).length - sharedWith(measured, a).length)
  for (const each of others) {
    const shared = sharedWith(keys, each)
    if (!shared.length || shared.length * 2 < measured.length) continue
    keys = shared
    compared.push(each)
  }
  const whole =
    kind === 'month' &&
    runsTo === null &&
    compared.every((each) => [...each.values()].every((part) => part.counts))

  // What is not in yet at the end only moves the point compared up to.
  const last = Math.max(...keys)
  // With no other period to compare with, nothing was left out for one.
  const leftOut =
    !whole &&
    compared.length > 1 &&
    compared.some((each) =>
      [...each.keys()].some(
        (key) =>
          key < until && !keys.includes(key) && (runsTo === null || key < last),
      ),
    )
  const rows = plan.map(({ key, label, sub, what }, index) => {
    const each = parts[index]
    const counted = each && compared.includes(each) ? each : null
    const from = whole && counted ? [...counted.keys()] : keys
    return {
      key,
      label,
      sub,
      what,
      kwh: counted
        ? from.reduce((total, part) => total + (counted.get(part)?.kwh ?? 0), 0)
        : null,
    }
  })
  return {
    title: titleOf(
      kind,
      plannedCurrent.period,
      runsTo === null ? null : last,
      words,
      locale,
    ),
    rows,
    note: leftOut
      ? kind === 'day'
        ? words.usage.compareSharedHours
        : words.usage.compareSharedDays
      : null,
  }
}

/**
 * Plain for a period that is over, else up to the last hour or day compared.
 * A week names a weekday ("t/m donderdag"): "1 t/m 4" would read as dates.
 */
function titleOf(
  kind: UsagePeriodKind,
  period: string,
  last: number | null,
  words: EnergyWords,
  locale: string,
): string {
  if (last === null) return words.usage.compareTitle
  if (kind === 'day') {
    return fmt(words.usage.compareUntilHour, {
      hour: `${String(last + 1).padStart(2, '0')}:00`,
    })
  }
  return kind === 'week'
    ? fmt(words.usage.compareUntilWeekday, {
        weekday: usageWeekday(
          usagePeriodDays(kind, period)[last] ?? period,
          locale,
        ),
      })
    : fmt(words.usage.compareUntilDay, { day: last + 1 })
}
