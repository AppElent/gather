/**
 * Verbruik's charts (APP-1313, `designs/energy/usage_final.md`): the stacked
 * bar of where the home's power came from, its callout, the sentences that
 * say each chart's answer and the "Vergeleken" card. Pure, so the phone and
 * the web draw and say the same thing.
 *
 * Above the baseline one bar per slot is what the home used: from the grid
 * at the bottom, from solar and battery on top. Below it only what went back
 * to the grid. Nothing is counted twice. In euro the bar above is what the
 * grid import cost at that slot's price, below it what export earned, both
 * before net metering.
 */
import { addDays } from './civilDate'
import {
  capitalise,
  distinctPeakOf,
  formatEnergyDate,
  formatEnergyEuro,
  formatEnergyNumber,
} from './energyPresent'
import { energyHourLabel, formatEnergyPrice } from './energyPricePresent'
import {
  addEnergyMonths,
  addEnergyWeeks,
  amsterdamDayHours,
  amsterdamDayStart,
  energyMonthDays,
  energyMonthOf,
  energyWeekDays,
  energyWeekNumber,
  energyWeekOf,
  energyWeekYearEarlier,
} from './energyUsage'
import { fmt } from './i18n'
import type { Messages } from './messages/en'

type EnergyWords = Messages['energy']

const HOUR_MS = 3_600_000
/** kWh that read as 0,00 on screen. */
const TINY_KWH = 0.005

export type UsageUnit = 'kwh' | 'euro'

/**
 * Where a slot stands: measured and over, measured so far (the running hour
 * or day), still to come, or over without a figure (a gap in the data).
 */
export type UsageSlotState = 'past' | 'running' | 'future' | 'missing'

export interface UsageSlot {
  key: string
  /** An hour's start, for hour slots. */
  hourStart: number | null
  /** The day (`YYYY-MM-DD`) of a day slot, or the day an hour is in. */
  day: string
  state: UsageSlotState
  /** What came from the grid. */
  gridKwh: number
  /** What came from solar and battery: the rest of what the home used. */
  selfKwh: number
  /** What went back to the grid. */
  exportKwh: number
  /** What the grid import cost, before net metering; null without a price. */
  importCents: number | null
  /** What export earned, as a positive amount; null without a price. */
  exportCents: number | null
  /** The hour's all-in import price, for the callout. */
  importEurPerKwh: number | null
  gasM3: number | null
  estimated: boolean
}

/** An hour as `energyUsage.day` returns it. */
export interface UsageHourRow {
  hourStart: number
  hasData: boolean
  importKwh: number
  exportKwh: number
  consumptionKwh: number
  gasM3?: number | null
  importCents?: number | null
  exportCents?: number | null
  importEurPerKwh?: number | null
}

/** A day as `energyUsage.day`, `.week` and `.month` return it. */
export interface UsageDayRow {
  day: string
  hasData: boolean
  estimated: boolean
  importKwh: number
  exportKwh: number
  consumptionKwh: number
  gasM3: number | null
  costWithoutNet: { importCents: number; exportCents: number } | null
  costStatus: string
}

function split(row: {
  importKwh: number
  exportKwh: number
  consumptionKwh: number
}) {
  return {
    gridKwh: Math.max(0, row.importKwh),
    selfKwh: Math.max(0, row.consumptionKwh - row.importKwh),
    exportKwh: Math.max(0, row.exportKwh),
  }
}

/**
 * Every hour of `day`: the hours after `now` still to come, the one holding
 * it running. Today, the hours after the last one with data are not in yet
 * (a source syncs once an hour), so they read as still to come, not as a gap.
 */
export function usageHourSlots(
  day: string,
  hours: readonly UsageHourRow[],
  now: number,
): UsageSlot[] {
  const byStart = new Map(hours.map((hour) => [hour.hourStart, hour]))
  const starts = amsterdamDayHours(day)
  const isToday =
    now >= (starts[0] ?? 0) && now < (starts[starts.length - 1] ?? 0) + HOUR_MS
  const lastData = Math.max(
    -1,
    ...starts.map((start, index) => (byStart.get(start)?.hasData ? index : -1)),
  )
  return starts.map((hourStart, index) => {
    const hour = byStart.get(hourStart)
    const state: UsageSlotState =
      hourStart > now
        ? 'future'
        : now < hourStart + HOUR_MS
          ? 'running'
          : hour?.hasData
            ? 'past'
            : isToday && index > lastData
              ? 'future'
              : 'missing'
    const known = state !== 'future' && hour?.hasData === true
    return {
      key: String(hourStart),
      hourStart,
      day,
      state,
      ...(known && hour
        ? split(hour)
        : { gridKwh: 0, selfKwh: 0, exportKwh: 0 }),
      importCents: known ? (hour?.importCents ?? null) : null,
      exportCents:
        known && hour?.exportCents != null ? Math.abs(hour.exportCents) : null,
      importEurPerKwh: hour?.importEurPerKwh ?? null,
      gasM3: known ? (hour?.gasM3 ?? null) : null,
      estimated: false,
    }
  })
}

/**
 * Every day of a week or month: after `today` still to come, `today`
 * running. In a running period the days after the last one with data are
 * not in yet (a reading still to be typed), so they are not a gap.
 */
export function usageDaySlots(
  days: readonly UsageDayRow[],
  today: string,
): UsageSlot[] {
  const running = days.some((row) => row.day === today)
  const lastData = days.reduce(
    (last, row, index) => (row.hasData ? index : last),
    -1,
  )
  return days.map((row, index) => {
    const state: UsageSlotState =
      row.day > today
        ? 'future'
        : row.day === today
          ? 'running'
          : row.hasData
            ? 'past'
            : running && index > lastData
              ? 'future'
              : 'missing'
    const known = state !== 'future' && row.hasData
    const cost =
      known && row.costStatus === 'ok' ? row.costWithoutNet : null
    return {
      key: row.day,
      hourStart: null,
      day: row.day,
      state,
      ...(known ? split(row) : { gridKwh: 0, selfKwh: 0, exportKwh: 0 }),
      importCents: cost ? cost.importCents : null,
      exportCents: cost ? Math.abs(cost.exportCents) : null,
      importEurPerKwh: null,
      gasM3: known ? row.gasM3 : null,
      estimated: known && row.estimated,
    }
  })
}

/** Whether a slot has a figure to draw: measured, or measured so far. */
export function usageSlotKnown(slot: UsageSlot): boolean {
  return slot.state === 'past' || slot.state === 'running'
}

/** One bar of the stacked chart, from 0 to 1 on one shared scale. */
export interface UsageBar {
  key: string
  state: UsageSlotState
  /** The bottom part above the line: the grid, its cost, or gas. */
  lower: number
  /** The top part above the line: solar and battery. */
  upper: number
  /** Below the line: what went back. */
  below: number
}

/** What a chart draws: the stacked kWh, the euro split, or gas. */
export type UsageMeasure = UsageUnit | 'gas'

function partsOf(slot: UsageSlot, measure: UsageMeasure) {
  if (measure === 'gas') return { lower: slot.gasM3 ?? 0, upper: 0, below: 0 }
  if (measure === 'euro') {
    return {
      lower: Math.max(0, slot.importCents ?? 0),
      upper: 0,
      below: Math.max(0, slot.exportCents ?? 0),
    }
  }
  return { lower: slot.gridKwh, upper: slot.selfKwh, below: slot.exportKwh }
}

/**
 * The bars on one scale: a kWh (or a cent) is as tall above the line as
 * below it. A slot without a figure has no height; the chart draws its
 * outline from `state`.
 */
export function usageBars(
  slots: readonly UsageSlot[],
  measure: UsageMeasure,
): UsageBar[] {
  const parts = slots.map((slot) =>
    usageSlotKnown(slot) ? partsOf(slot, measure) : null,
  )
  const max = Math.max(
    0,
    ...parts.flatMap((part) =>
      part ? [part.lower + part.upper, part.below] : [],
    ),
  )
  return slots.map((slot, index) => {
    const part = parts[index]
    const scale = (value: number) => (max > 0 ? value / max : 0)
    return {
      key: slot.key,
      state: slot.state,
      lower: part ? scale(part.lower) : 0,
      upper: part ? scale(part.upper) : 0,
      below: part ? scale(part.below) : 0,
    }
  })
}

/** Whether any slot has a figure for `measure`. */
export function usageHasFigure(
  slots: readonly UsageSlot[],
  measure: UsageMeasure,
): boolean {
  return slots.some((slot) => {
    if (!usageSlotKnown(slot)) return false
    if (measure === 'gas') return slot.gasM3 !== null
    if (measure === 'euro') return slot.importCents !== null
    return true
  })
}

// -- Words -------------------------------------------------------------------------

/** "14:00–15:00"; the day's last hour ends at 24:00. */
export function usageHourRange(hourStart: number, day: string, locale: string) {
  return `${energyHourLabel(hourStart, day, locale)}–${energyHourLabel(
    hourStart + HOUR_MS,
    day,
    locale,
  )}`
}

/** "Tue 8 December" style, short weekday, for a day slot. */
export function usageDayName(day: string, locale: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1)))
}

/** The full weekday of a day: "woensdag", "Wednesday". */
export function usageWeekday(day: string, locale: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1)))
}

/** The short weekday under a week's bars: "ma", "Mon". */
export function usageWeekdayShort(day: string, locale: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1)))
    .replace(/\.$/, '')
}

const kwhText = (value: number, locale: string, decimals = 2) =>
  formatEnergyNumber(value, locale, decimals)

/**
 * The callout of one bar (APP-1314's grammar): line 1 the value(s) with
 * their unit, line 2 the slot. `spoken` is both as one sentence, for
 * VoiceOver and `aria-valuetext`.
 */
export function usageCallout(
  slot: UsageSlot,
  measure: UsageMeasure,
  words: EnergyWords,
  locale: string,
): { value: string; period: string; spoken: string } {
  const usage = words.usage
  const isHour = slot.hourStart !== null
  const when = isHour
    ? usageHourRange(slot.hourStart as number, slot.day, locale)
    : usageDayName(slot.day, locale)
  const extras: string[] = []
  if (
    isHour &&
    measure !== 'gas' &&
    slot.importEurPerKwh !== null &&
    slot.state !== 'missing'
  ) {
    extras.push(
      fmt(usage.calloutPrice, {
        price: formatEnergyPrice(slot.importEurPerKwh, locale),
      }),
    )
  }
  if (slot.state === 'running') extras.push(usage.calloutSoFar)
  const period = [when, ...extras].join(' · ')
  let value: string
  if (slot.state === 'future') value = usage.calloutNotYet
  else if (slot.state === 'missing') value = usage.calloutNoData
  else if (measure === 'gas') {
    value =
      slot.gasM3 === null
        ? usage.calloutNoData
        : fmt(usage.calloutGas, { m3: formatEnergyNumber(slot.gasM3, locale, 2) })
  } else if (measure === 'euro') {
    value =
      slot.importCents === null
        ? usage.costNotAvailable
        : [
            fmt(usage.calloutGridCost, {
              cost: formatEnergyEuro(slot.importCents, locale),
            }),
            ...((slot.exportCents ?? 0) >= 1
              ? [
                  fmt(usage.calloutEarned, {
                    cost: formatEnergyEuro(slot.exportCents ?? 0, locale),
                  }),
                ]
              : []),
          ].join(' · ')
  } else {
    const used = slot.gridKwh + slot.selfKwh
    value = [
      fmt(usage.calloutUsed, { kwh: kwhText(used, locale) }),
      ...(slot.selfKwh >= TINY_KWH
        ? [fmt(usage.calloutSolar, { kwh: kwhText(slot.selfKwh, locale) })]
        : []),
      ...(slot.exportKwh >= TINY_KWH
        ? [fmt(usage.calloutReturned, { kwh: kwhText(slot.exportKwh, locale) })]
        : []),
    ].join(' · ')
  }
  return { value, period, spoken: `${period}, ${value}` }
}

/** The bar a keyboard or VoiceOver lands on first: the running one, or the last with a figure. */
export function usageFirstFocus(slots: readonly UsageSlot[]): number {
  const running = slots.findIndex((slot) => slot.state === 'running')
  if (running >= 0) return running
  for (let index = slots.length - 1; index >= 0; index--) {
    if ((slots[index] as UsageSlot).state === 'past') return index
  }
  return 0
}

/**
 * What the hour chart says: the peak (so far, today) and when the roof sent
 * power back. In euro: the most expensive hour. Empty when every hour used
 * the same and nothing went back.
 */
export function usageHourSentence(
  slots: readonly UsageSlot[],
  measure: UsageUnit,
  isToday: boolean,
  words: EnergyWords,
  locale: string,
): string {
  const usage = words.usage
  const known = slots.filter(usageSlotKnown)
  if (measure === 'euro') {
    const costliest = distinctPeakOf(known, (slot) => slot.importCents, 1)
    return costliest
      ? fmt(usage.costliestHour, {
          hour: usageHourRange(costliest.item.hourStart as number, costliest.item.day, locale),
          cost: formatEnergyEuro(costliest.value, locale),
        })
      : usage.chartEmpty
  }
  if (!known.some((slot) => slot.gridKwh + slot.selfKwh > 0)) {
    return usage.chartEmpty
  }
  // The running hour is still filling: it is the peak only before any hour is over.
  const over = known.filter((slot) => slot.state === 'past')
  const peak = distinctPeakOf(
    over.length ? over : known,
    (slot) => slot.gridKwh + slot.selfKwh,
    TINY_KWH,
  )
  const parts: string[] = []
  if (peak) {
    parts.push(
      fmt(isToday ? usage.peakSoFar : usage.peakHour, {
        hour: energyHourLabel(peak.item.hourStart as number, peak.item.day, locale),
        kwh: kwhText(peak.value, locale),
      }),
    )
  }
  const exported = known.filter((slot) => slot.exportKwh >= TINY_KWH)
  const first = exported[0]
  const last = exported[exported.length - 1]
  if (first && last) {
    parts.push(
      fmt(usage.exportWindow, {
        from: energyHourLabel(first.hourStart as number, first.day, locale),
        to: energyHourLabel((last.hourStart as number) + HOUR_MS, last.day, locale),
        kwh: kwhText(
          exported.reduce((total, slot) => total + slot.exportKwh, 0),
          locale,
          1,
        ),
      }),
    )
  }
  // Usage but no hour that stands out: the chart's title says enough.
  return parts.join(' ')
}

/**
 * What a chart of days says: the busiest day, and in a week the quietest
 * too; empty when no day stands out. The running day is still filling, so it counts only when no day is
 * over yet. In euro: the day that cost most.
 */
export function usageDaySentence(
  slots: readonly UsageSlot[],
  measure: UsageUnit,
  withQuietest: boolean,
  words: EnergyWords,
  locale: string,
): string {
  const usage = words.usage
  const over = slots.filter((slot) => slot.state === 'past')
  const pool = over.length ? over : slots.filter(usageSlotKnown)
  const name = (slot: UsageSlot) =>
    capitalise(formatEnergyDate(slot.day, locale, 'weekdayDayMonth'))
  if (measure === 'euro') {
    const costliest = distinctPeakOf(pool, (slot) => slot.importCents, 1)
    return costliest
      ? fmt(usage.costliestDay, {
          day: name(costliest.item),
          cost: formatEnergyEuro(costliest.value, locale),
        })
      : usage.chartEmpty
  }
  const used = (slot: UsageSlot) => slot.gridKwh + slot.selfKwh
  const busiest = distinctPeakOf(pool, used, TINY_KWH)
  if (!busiest) {
    return pool.some((slot) => used(slot) > 0) ? '' : usage.chartEmpty
  }
  const parts = [
    fmt(usage.busiestDay, {
      day: name(busiest.item),
      kwh: kwhText(busiest.value, locale, 1),
    }),
  ]
  if (withQuietest && pool.length > 1) {
    const quietest = pool.reduce((low, slot) =>
      used(slot) < used(low) ? slot : low,
    )
    if (quietest !== busiest.item) {
      parts.push(
        fmt(usage.quietestDay, {
          day: name(quietest),
          kwh: kwhText(used(quietest), locale, 1),
        }),
      )
    }
  }
  return parts.join(' ')
}

/** The first and last hour without data in a day so far, for the partial note. */
export function usageMissingHours(
  slots: readonly UsageSlot[],
  locale: string,
): { from: string; to: string } | null {
  const missing = slots.filter((slot) => slot.state === 'missing')
  const first = missing[0]
  const last = missing[missing.length - 1]
  if (!first || !last || first.hourStart === null || last.hourStart === null) {
    return null
  }
  // Only a gap between data: a day without any figure is empty, not partial.
  if (!slots.some((slot) => slot.state === 'past')) return null
  return {
    from: energyHourLabel(first.hourStart, first.day, locale),
    to: energyHourLabel(last.hourStart + HOUR_MS, last.day, locale),
  }
}

// -- Vergeleken ------------------------------------------------------------------

/** Where a running period is cut so each period compares the same part. */
export interface UsageCut {
  /** The hours from the day's start to count; null for whole days. */
  hours: number | null
  /** The days from the period's start to count; null for all of them. */
  days: number | null
}

/**
 * The cut of a running period: a day up to the running hour, a week or
 * month up to today. A period that is over is whole. `days` are the
 * period's days in order; a day period has one.
 */
export function usageCutOf(
  days: readonly string[],
  today: string,
  now: number,
): UsageCut {
  const first = days[0]
  const last = days[days.length - 1]
  if (!first || !last || today > last || today < first) {
    return { hours: null, days: null }
  }
  if (days.length === 1) {
    return {
      hours: Math.max(0, Math.floor((now - amsterdamDayStart(today)) / HOUR_MS)),
      days: null,
    }
  }
  return { hours: null, days: days.indexOf(today) + 1 }
}

/**
 * What the home used in the part `cut` keeps: hours from the day's start, or
 * days from the period's start. Null when nothing in it has a figure, so a
 * period without data never compares as zero.
 */
export function usageCutKwh(
  period: {
    hasHourly: boolean
    hours: readonly UsageHourRow[]
    days: readonly UsageDayRow[]
  },
  cut: UsageCut,
): number | null {
  if (cut.hours !== null && period.hasHourly && period.hours.length) {
    const hours = period.hours.slice(0, cut.hours).filter((hour) => hour.hasData)
    return hours.length
      ? hours.reduce((total, hour) => total + Math.max(0, hour.consumptionKwh), 0)
      : null
  }
  const days = (cut.days === null ? period.days : period.days.slice(0, cut.days))
    .filter((day) => day.hasData)
  return days.length
    ? days.reduce((total, day) => total + day.consumptionKwh, 0)
    : null
}

export interface UsageCompareRow {
  key: 'current' | 'previous' | 'yearEarlier'
  /** The row's title: "Vandaag", "Vorige woensdag", "Week 49". */
  label: string
  /** Its dates, under the title; may be empty. */
  sub: string
  /** The label as it reads inside a sentence: "vorige woensdag". */
  what: string
  kwh: number | null
}

/** Each row's share of the widest, for the three horizontal bars. */
export function usageCompareWidths(rows: readonly UsageCompareRow[]): number[] {
  const max = Math.max(0, ...rows.map((row) => row.kwh ?? 0))
  return rows.map((row) => (max > 0 && row.kwh !== null ? row.kwh / max : 0))
}

function differenceText(
  current: number,
  other: UsageCompareRow,
  words: EnergyWords,
): string | null {
  if (other.kwh === null || other.kwh <= 0) return null
  const percent = Math.round(((current - other.kwh) / other.kwh) * 100)
  const values = { percent: Math.abs(percent), what: other.what }
  if (percent < 0) return fmt(words.usage.compareLess, values)
  if (percent > 0) return fmt(words.usage.compareMore, values)
  return fmt(words.usage.compareSame, values)
}

/**
 * The sentence under the three bars: how this period differs from the
 * previous one and the same one a year earlier, leaving out what has no
 * figure. Null when there is nothing to compare.
 */
export function usageCompareSentence(
  rows: readonly UsageCompareRow[],
  words: EnergyWords,
): string | null {
  const current = rows.find((row) => row.key === 'current')
  if (!current || current.kwh === null) return null
  const parts = rows
    .filter((row) => row.key !== 'current')
    .map((row) => differenceText(current.kwh as number, row, words))
    .filter((part): part is string => part !== null)
  if (!parts.length) return null
  return `${capitalise(parts.join(', '))}.`
}

/** A comparison row's value: "12,4 kWh", or a dash without a figure. */
export function usageCompareValue(
  row: UsageCompareRow,
  words: EnergyWords,
  locale: string,
): string {
  return row.kwh === null
    ? '—'
    : `${formatEnergyNumber(row.kwh, locale, 1)} ${words.units.kWh}`
}

/** The card's label for VoiceOver: title, then each row and value. */
export function usageCompareLabel(
  title: string,
  rows: readonly UsageCompareRow[],
  sentence: string | null,
  words: EnergyWords,
  locale: string,
): string {
  const listed = rows
    .map((row) => `${row.label} ${usageCompareValue(row, words, locale)}`)
    .join(', ')
  return [fmt(words.usage.compareLabel, { title, rows: listed }), sentence]
    .filter(Boolean)
    .join('. ')
}

// -- Periods -----------------------------------------------------------------------

/** The periods with a chart of slots: hours of a day, days of a week or month. */
export type UsagePeriodKind = 'day' | 'week' | 'month'

/** The period of `kind` holding `day`: the day, its ISO week, its month. */
export function usagePeriodOf(kind: UsagePeriodKind, day: string): string {
  return kind === 'day' ? day : kind === 'week' ? energyWeekOf(day) : energyMonthOf(day)
}

/** The days a period covers, in order. */
export function usagePeriodDays(kind: UsagePeriodKind, period: string): string[] {
  return kind === 'day'
    ? [period]
    : kind === 'week'
      ? energyWeekDays(period)
      : energyMonthDays(period)
}

/** The text a sentence starts lower-case: "vorige woensdag", "last Wednesday". */
export function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase() + text.slice(1)
}

const shortDay = (day: string, locale: string) => {
  const [year, month, date] = day.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
    .format(new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1)))
    .replace(/\.$/, '')
}

/** A week's dates: "30 nov – 6 dec". */
export function usageWeekRange(week: string, locale: string): string {
  const days = energyWeekDays(week)
  return `${shortDay(days[0] as string, locale)} – ${shortDay(days[6] as string, locale)}`
}

/** "Week 50", or "Week 50, 2025" with its ISO year. */
function usageWeekName(week: string, words: EnergyWords, withYear = false): string {
  const name = fmt(words.usage.weekNumber, { n: energyWeekNumber(week) })
  return withYear ? `${name}, ${week.slice(0, 4)}` : name
}

/**
 * The stepper's title and its line under it: the day with Vandaag or
 * Gisteren, the week's dates with its number, the month with Lopende maand.
 * A day or week of another year names that year there. `short` is for a small
 * screen with larger text: "Wo 9 dec".
 */
export function usagePeriodTitle(
  kind: UsagePeriodKind,
  period: string,
  today: string,
  words: EnergyWords,
  locale: string,
  short = false,
): { label: string; sub: string | null } {
  const usage = words.usage
  if (kind === 'day') {
    return {
      label: capitalise(
        formatEnergyDate(
          period,
          locale,
          short ? 'weekdayDayMonthShort' : 'weekdayDayMonth',
        ),
      ),
      sub:
        period === today
          ? usage.today
          : period === addDays(today, -1)
            ? usage.yesterday
            : period.slice(0, 4) === today.slice(0, 4)
              ? null
              : period.slice(0, 4),
    }
  }
  if (kind === 'week') {
    const thisWeek = energyWeekOf(today)
    return {
      label: usageWeekRange(period, locale),
      sub:
        period === thisWeek
          ? fmt(usage.weekRunning, { n: energyWeekNumber(period) })
          : usageWeekName(
              period,
              words,
              period.slice(0, 4) !== thisWeek.slice(0, 4),
            ),
    }
  }
  return {
    label: capitalise(formatEnergyDate(period, locale, 'monthYear')),
    sub: period === energyMonthOf(today) ? usage.runningMonth : null,
  }
}

/** One row of Vergeleken before its figure: the period to read and its words. */
export interface UsageComparePlan {
  key: UsageCompareRow['key']
  /** The day, week or month to read for this row. */
  period: string
  label: string
  sub: string
  what: string
}

/**
 * Vergeleken's three rows: this period, the one before (for a day the same
 * weekday a week back) and the same one a year earlier (a day 364 days
 * back, so the weekday matches).
 */
export function usageComparePlan(
  kind: UsagePeriodKind,
  period: string,
  today: string,
  words: EnergyWords,
  locale: string,
): UsageComparePlan[] {
  const usage = words.usage
  if (kind === 'day') {
    const previous = addDays(period, -7)
    const earlier = addDays(period, -364)
    const current =
      period === today
        ? usage.today
        : capitalise(formatEnergyDate(period, locale, 'weekdayDayMonth'))
    const previousLabel = fmt(usage.comparePreviousWeekday, {
      weekday: usageWeekday(period, locale),
    })
    return [
      {
        key: 'current',
        period,
        label: current,
        sub: period === today ? formatEnergyDate(period, locale, 'dayMonth') : '',
        what: lowerFirst(current),
      },
      {
        key: 'previous',
        period: previous,
        label: previousLabel,
        sub: formatEnergyDate(previous, locale, 'dayMonth'),
        what: lowerFirst(previousLabel),
      },
      {
        key: 'yearEarlier',
        period: earlier,
        label: usage.compareYearEarlier,
        sub: `${usageWeekday(earlier, locale)} ${formatEnergyDate(earlier, locale, 'dayMonthShortYear')}`,
        what: lowerFirst(usage.compareYearEarlier),
      },
    ]
  }
  if (kind === 'week') {
    const previous = addEnergyWeeks(period, -1)
    const earlier = energyWeekYearEarlier(period)
    return [
      { key: 'current', period, label: usageWeekName(period, words) },
      { key: 'previous', period: previous, label: usageWeekName(previous, words) },
      {
        key: 'yearEarlier',
        period: earlier,
        label: usageWeekName(earlier, words, true),
      },
    ].map((row) => ({
      ...row,
      key: row.key as UsageCompareRow['key'],
      sub: usageWeekRange(row.period, locale),
      what: lowerFirst(row.label),
    }))
  }
  return [
    { key: 'current' as const, period },
    { key: 'previous' as const, period: addEnergyMonths(period, -1) },
    { key: 'yearEarlier' as const, period: addEnergyMonths(period, -12) },
  ].map((row) => {
    const name = formatEnergyDate(row.period, locale, 'monthYear')
    return { ...row, label: capitalise(name), sub: '', what: name }
  })
}

/**
 * Vergeleken's title: cut at the running hour or day, else plain. A week is
 * cut at a weekday ("t/m donderdag"): "1 t/m 4" would read as dates.
 */
export function usageCompareTitle(
  cut: UsageCut,
  kind: UsagePeriodKind,
  today: string,
  words: EnergyWords,
  locale: string,
): string {
  if (cut.hours !== null) {
    return fmt(words.usage.compareUntilHour, {
      hour: `${String(cut.hours).padStart(2, '0')}:00`,
    })
  }
  if (cut.days !== null) {
    return kind === 'week'
      ? fmt(words.usage.compareUntilWeekday, {
          weekday: usageWeekday(today, locale),
        })
      : fmt(words.usage.compareUntilDay, { day: cut.days })
  }
  return words.usage.compareTitle
}

/**
 * Why a period has no data, for the empty card: the data starts after it,
 * the source sent nothing for it, or no source sends usage at all.
 */
export function usageEmptyReason(
  dataSince: string | null,
  days: readonly string[],
  words: EnergyWords,
  locale: string,
): string {
  const usage = words.usage
  if (dataSince === null) return usage.emptyNone
  const last = days[days.length - 1]
  if (last !== undefined && dataSince > last) {
    return fmt(usage.emptyBefore, {
      date: formatEnergyDate(dataSince, locale, 'dayMonthYear'),
    })
  }
  return usage.emptyGap
}

/**
 * The note on a period with holes: the hours from the first to the last
 * one missing, or how many days are; null when nothing is missing.
 */
export function usageMissingNote(
  slots: readonly UsageSlot[],
  words: EnergyWords,
  locale: string,
): string | null {
  const usage = words.usage
  if (slots[0]?.hourStart != null) {
    const gap = usageMissingHours(slots, locale)
    return gap
      ? fmt(usage.missingHours, { ...gap, source: usage.sourceGeneric })
      : null
  }
  if (!slots.some((slot) => slot.state === 'past')) return null
  const count = slots.filter((slot) => slot.state === 'missing').length
  return count > 0
    ? fmt(usage.missingDays, { count, source: usage.sourceGeneric })
    : null
}

/** What the grid import cost and export earned over the slots, before netting. */
export function usageEuroTotals(
  slots: readonly UsageSlot[],
): { importCents: number; exportCents: number } | null {
  const priced = slots.filter(
    (slot) => usageSlotKnown(slot) && slot.importCents !== null,
  )
  if (!priced.length) return null
  return {
    importCents: priced.reduce((total, slot) => total + (slot.importCents ?? 0), 0),
    exportCents: priced.reduce((total, slot) => total + (slot.exportCents ?? 0), 0),
  }
}
