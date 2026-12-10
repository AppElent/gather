/**
 * Verbruik's "Vergeleken" card (APP-1313, `designs/energy/usage_final.md`,
 * decision 2): this period next to the one before and the same one a year
 * earlier, over the same hours or days. Pure, so the phone and the web
 * compare the same thing.
 */
import { energyHourLabel } from './energyPricePresent'
import { amsterdamDayOf } from './energyUsage'
import {
  type UsageComparePlan,
  type UsageCompareRow,
  type UsageDayRow,
  type UsageHourRow,
  type UsagePeriodKind,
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

/** One period's use by clock hour (a day) or by day number from 0. */
type Parts = Map<number, { kwh: number; hasData: boolean }>

/**
 * The hour on the clock an hour starts at. Not the hours since midnight:
 * those differ from it on the two days the clock changes.
 */
const clockHour = (at: number) =>
  Number(energyHourLabel(at, amsterdamDayOf(at), 'nl').slice(0, 2)) % 24

/** The parts of a week or month, or of a day as one whole. */
function dayParts(period: UsageComparePeriod): Parts {
  return new Map(
    period.days.map((day, index) => [
      index,
      { kwh: day.consumptionKwh, hasData: day.hasData },
    ]),
  )
}

function hourParts(period: UsageComparePeriod): Parts {
  const parts: Parts = new Map()
  for (const { hourStart, consumptionKwh, hasData } of period.hours) {
    const key = clockHour(hourStart)
    const same = parts.get(key)
    // The hour the clock goes back comes twice: both count.
    parts.set(key, {
      kwh: (same?.kwh ?? 0) + (hasData ? Math.max(0, consumptionKwh) : 0),
      hasData: hasData && (same?.hasData ?? true),
    })
  }
  return parts
}

/** Whether a day has a gap in its hours; typed readings have no hours at all. */
function hasHourGap(period: UsageComparePeriod): boolean {
  const measured = period.hours.filter((hour) => hour.hasData).length
  return measured > 0 && measured < period.hours.length
}

/** Where a running period stops, as a key of its parts; null when it is over. */
function runningEnd(
  kind: UsagePeriodKind,
  period: string,
  today: string,
  now: number,
): number | null {
  const index = usagePeriodDays(kind, period).indexOf(today)
  if (index < 0) return null
  return kind === 'day' ? clockHour(now) : index + 1
}

/**
 * The periods of `plan` over the same hours (a day) or days (a week, a
 * month), so a gap in one of them never reads as a saving:
 *
 * - A running period counts up to now: a day to the hour on the clock, a week
 *   or month to today. A running month stops at the shortest month's last day.
 * - An hour or day one period has no data for counts in none. A period with
 *   less than half of them has no figure instead, and takes nothing away.
 * - A month that is over is compared whole, also with a shorter one.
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
  const [currentPeriod] = periods
  if (!plannedCurrent || !currentPeriod) return null
  const runsTo = runningEnd(kind, plannedCurrent.period, today, now)
  if (kind === 'day' && runsTo !== null && !currentPeriod.hasHourly) return null

  const until = runsTo ?? Number.POSITIVE_INFINITY
  // A day is compared by the hour when it still runs or an hour is missing.
  const byHour =
    kind === 'day' &&
    (runsTo !== null ||
      periods.some((period) => period !== null && hasHourGap(period)))
  const parts = periods.map((period) =>
    period ? (byHour ? hourParts(period) : dayParts(period)) : null,
  )
  const current = parts[0] as Parts
  const measured = [...current]
    .filter(([key, part]) => key < until && part.hasData)
    .map(([key]) => key)
  const counted = parts.map((each, index) => {
    if (!each || index === 0) return each
    const shared = measured.filter((key) => each.get(key)?.hasData).length
    return shared > 0 && shared * 2 >= measured.length ? each : null
  })
  const compared = counted.filter((each) => each !== null)
  const without = new Set<number>()
  const keys = new Set<number>()
  for (const each of compared) {
    for (const [key, part] of each) {
      if (key >= until) continue
      if (part.hasData) keys.add(key)
      else without.add(key)
    }
  }
  for (const key of keys) {
    const beyondAMonth =
      runsTo !== null &&
      kind === 'month' &&
      compared.some((each) => !each.has(key))
    if (without.has(key) || beyondAMonth) keys.delete(key)
  }
  if (!measured.some((key) => keys.has(key))) return null

  // What is not in yet at the end only moves the point compared up to.
  const last = Math.max(...keys)
  // With no other period to compare with, nothing was left out for one.
  const gap =
    compared.length > 1 &&
    [...without].some((key) => runsTo === null || key < last)
  const rows = plan.map(({ key, label, sub, what }, index) => {
    const each = counted[index]
    return {
      key,
      label,
      sub,
      what,
      kwh: each
        ? [...keys].reduce((total, part) => total + (each.get(part)?.kwh ?? 0), 0)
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
    note: gap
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
