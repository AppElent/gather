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
 * before net metering. Where a price turns (export that costs money, import
 * that is paid for), the amount is drawn on the other side of the line.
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
/**
 * How long after an hour ends its figure can still be on its way: Enelogic is
 * read every six hours, Home Assistant every hour (`convex/crons.ts`).
 */
const LATE_MS = 7 * HOUR_MS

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
  /** Whether anything was measured: a running slot may have nothing in yet. */
  hasData: boolean
  /**
   * Whether what the home used is known: the grid's import was read
   * (APP-1513). Without it `gridKwh` and `selfKwh` are 0, even when solar or
   * gas was measured.
   */
  usageKnown: boolean
  /**
   * Whether the period's total counts this slot's use: also when it has no
   * figure of its own, because a later row of the grid meter caught it up.
   */
  inTotal: boolean
  /** What came from the grid. */
  gridKwh: number
  /** What came from solar and battery: the rest of what the home used. */
  selfKwh: number
  /** What went back to the grid. */
  exportKwh: number
  /**
   * What the grid import cost, before net metering: negative when the price
   * was. Null without a price.
   */
  importCents: number | null
  /**
   * What export earned: negative when sending power back cost money (a
   * charge, a negative price). Null without a price.
   */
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
  /** Absent from a server older than APP-1513: see `usageMeasured`. */
  usageMeasured?: boolean
  usageCounted?: boolean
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
  /** Absent from a server older than APP-1513: see `usageMeasured`. */
  usageMeasured?: boolean
  usageCounted?: boolean
  estimated: boolean
  importKwh: number
  exportKwh: number
  consumptionKwh: number
  gasM3: number | null
  costWithoutNet: { importCents: number; exportCents: number } | null
  costStatus: string
}

/**
 * Whether an hour or a day has its own figure for what the home used: the
 * grid's import was read in it (APP-1513). Use is import − export + solar ±
 * battery, so while the grid meter is silent the other meters say nothing
 * about it. A server older than that only says whether anything was measured.
 */
export const usageMeasured = (row: {
  hasData: boolean
  usageMeasured?: boolean
}): boolean => row.usageMeasured ?? row.hasData

/**
 * Whether a period's total counts an hour's or a day's use: also when the
 * grid meter's next row caught it up, and the slot has no figure of its own.
 */
export const usageCounted = (row: {
  hasData: boolean
  usageCounted?: boolean
}): boolean => row.usageCounted ?? row.hasData

/**
 * A day whose use counts in its week and month but has no total of its own:
 * the grid meter sent part of it together with another day (a gap over
 * midnight, `designs/energy/usage_final.md`, "Partial").
 */
export const usageSplitDay = (
  row: { hasData: boolean; usageMeasured?: boolean; usageCounted?: boolean },
): boolean => usageCounted(row) && !usageMeasured(row)

/**
 * What a period's total card says it used: a day's own figure, or the sum of
 * a week's or a month's days. Null when its use is not known: the grid meter
 * was silent all of a day, or part of its use came with another day.
 */
export function usagePeriodKwh(
  kind: 'day' | 'week' | 'month',
  period: {
    days: readonly { hasData: boolean; usageMeasured?: boolean; consumptionKwh: number }[]
    totals: { consumptionKwh: number; daysWithData: number; usageDays?: number }
  },
): number | null {
  if (kind === 'day') {
    const day = period.days[0]
    return day && usageMeasured(day) ? day.consumptionKwh : null
  }
  return usageDaysOf(period.totals) > 0 ? period.totals.consumptionKwh : null
}

/** How many days a period's use total counts. */
export const usageDaysOf = (totals: {
  daysWithData: number
  usageDays?: number
}): number => totals.usageDays ?? totals.daysWithData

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

/** A slot's kWh: the split of its use only where that is known. */
function slotAmounts(
  row: { importKwh: number; exportKwh: number; consumptionKwh: number } | undefined,
  known: boolean,
  usageKnown: boolean,
) {
  if (!row || !known) return { gridKwh: 0, selfKwh: 0, exportKwh: 0 }
  return usageKnown
    ? split(row)
    : { gridKwh: 0, selfKwh: 0, exportKwh: Math.max(0, row.exportKwh) }
}

/** The server's export cents (negative is earned) as what export earned. */
const earnedCents = (exportCents: number) => -exportCents || 0

/**
 * Every hour of `day`: the hours after `now` still to come, the one holding
 * it running. The hours after the last one with data are not in yet while a
 * source can still send the first of them, so they read as still to come;
 * after that they are one gap.
 */
export function usageHourSlots(
  day: string,
  hours: readonly UsageHourRow[],
  now: number,
): UsageSlot[] {
  const byStart = new Map(hours.map((hour) => [hour.hourStart, hour]))
  const starts = amsterdamDayHours(day)
  const used = (hour: UsageHourRow | undefined) =>
    hour !== undefined && usageMeasured(hour)
  const lastData = Math.max(
    -1,
    ...starts.map((start, index) => (used(byStart.get(start)) ? index : -1)),
  )
  const lateUntil = (starts[lastData + 1] ?? 0) + HOUR_MS + LATE_MS
  return starts.map((hourStart, index) => {
    const hour = byStart.get(hourStart)
    const state: UsageSlotState =
      hourStart > now
        ? 'future'
        : now < hourStart + HOUR_MS
          ? 'running'
          : used(hour)
            ? 'past'
            : index > lastData && now < lateUntil
              ? 'future'
              : 'missing'
    // What a meter reported in an hour that has begun stands, also in an hour
    // still waiting for the grid's import: its gas and its prices are drawn.
    // A HomeWizard hour of 0 kWh from the grid has use without any row.
    const known =
      hourStart <= now && (hour?.hasData === true || used(hour))
    const usageKnown = known && used(hour)
    return {
      key: String(hourStart),
      hourStart,
      day,
      state,
      hasData: known,
      usageKnown,
      inTotal: state !== 'future' && hour !== undefined && usageCounted(hour),
      ...slotAmounts(hour, known, usageKnown),
      importCents: known ? (hour?.importCents ?? null) : null,
      exportCents:
        known && hour?.exportCents != null
          ? earnedCents(hour.exportCents)
          : null,
      importEurPerKwh: hour?.importEurPerKwh ?? null,
      gasM3: known ? (hour?.gasM3 ?? null) : null,
      estimated: false,
    }
  })
}

/**
 * Every day of a week or month: after `today` still to come, `today`
 * running. With typed readings only (no `hasHourly` source), a running
 * period's days after the last one with data wait for the next reading, so
 * they are not a gap.
 */
export function usageDaySlots(
  days: readonly UsageDayRow[],
  today: string,
  hasHourly: boolean,
): UsageSlot[] {
  const running = days.some((row) => row.day === today)
  const lastData = days.reduce(
    (last, row, index) => (usageMeasured(row) ? index : last),
    -1,
  )
  return days.map((row, index) => {
    const state: UsageSlotState =
      row.day > today
        ? 'future'
        : row.day === today
          ? 'running'
          : usageMeasured(row)
            ? 'past'
            : running && !hasHourly && index > lastData
              ? 'future'
              : 'missing'
    const known = row.day <= today && (row.hasData || usageMeasured(row))
    const usageKnown = known && usageMeasured(row)
    const cost =
      known && row.costStatus === 'ok' ? row.costWithoutNet : null
    return {
      key: row.day,
      hourStart: null,
      day: row.day,
      state,
      hasData: known,
      usageKnown,
      inTotal: state !== 'future' && usageCounted(row),
      ...slotAmounts(row, known, usageKnown),
      importCents: cost ? cost.importCents : null,
      exportCents: cost ? earnedCents(cost.exportCents) : null,
      importEurPerKwh: null,
      gasM3: known ? row.gasM3 : null,
      estimated: known && row.estimated,
    }
  })
}

/** Whether a slot has what the home used to draw: measured, or so far. */
export function usageSlotKnown(slot: UsageSlot): boolean {
  return slot.usageKnown && (slot.state === 'past' || slot.state === 'running')
}

/**
 * Whether a slot has its figure for `measure`: what the home used, its
 * price, its gas. Gas and the price stand on their own: they are drawn also
 * while the grid meter is silent.
 */
function slotHasFigure(slot: UsageSlot, measure: UsageMeasure): boolean {
  if (measure === 'kwh') return usageSlotKnown(slot)
  if (!slot.hasData) return false
  if (measure === 'gas') return slot.gasM3 !== null
  return slotPriced(slot)
}

/** Both sides priced: an export without a price would leave a total short. */
function slotPriced(slot: UsageSlot): boolean {
  return (
    slot.importCents !== null &&
    (slot.exportCents !== null || slot.exportKwh < TINY_KWH)
  )
}

/**
 * How a slot is drawn for `measure`: one that is over without this figure (an
 * hour without a price, or without gas) is a gap here too.
 */
export function usageSlotState(
  slot: UsageSlot,
  measure: UsageMeasure,
): UsageSlotState {
  const figure = slotHasFigure(slot, measure)
  if (slot.state === 'past' && !figure) return 'missing'
  // Gas or a price while the grid meter was silent, or while an hour that
  // is over still waits for the grid's import: only a slot that has begun
  // has a figure.
  if ((slot.state === 'missing' || slot.state === 'future') && figure) {
    return 'past'
  }
  return slot.state
}

/** One bar of the stacked chart, from 0 to 1 on one shared scale. */
export interface UsageBar {
  key: string
  state: UsageSlotState
  /** The bottom part above the line: the grid, its cost, or gas. */
  lower: number
  /**
   * The top part above the line: solar and battery. In euro, what sending
   * power back cost.
   */
  upper: number
  /** Below the line: what went back. In euro, what it earned. */
  below: number
  /** Further below, only in euro: what the grid import was paid for. */
  belowGrid: number
}

/** What a chart draws: the stacked kWh, the euro split, or gas. */
export type UsageMeasure = UsageUnit | 'gas'

function partsOf(slot: UsageSlot, measure: UsageMeasure) {
  if (measure === 'gas') {
    return { lower: slot.gasM3 ?? 0, upper: 0, below: 0, belowGrid: 0 }
  }
  if (measure === 'euro') {
    const paid = slot.importCents ?? 0
    const earned = slot.exportCents ?? 0
    return {
      lower: Math.max(0, paid),
      upper: Math.max(0, -earned),
      below: Math.max(0, earned),
      belowGrid: Math.max(0, -paid),
    }
  }
  return {
    lower: slot.gridKwh,
    upper: slot.selfKwh,
    below: slot.exportKwh,
    belowGrid: 0,
  }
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
    slotHasFigure(slot, measure) ? partsOf(slot, measure) : null,
  )
  const max = Math.max(
    0,
    ...parts.flatMap((part) =>
      part ? [part.lower + part.upper, part.below + part.belowGrid] : [],
    ),
  )
  return slots.map((slot, index) => {
    const part = parts[index]
    const scale = (value: number) => (max > 0 ? value / max : 0)
    return {
      key: slot.key,
      state: usageSlotState(slot, measure),
      lower: part ? scale(part.lower) : 0,
      upper: part ? scale(part.upper) : 0,
      below: part ? scale(part.below) : 0,
      belowGrid: part ? scale(part.belowGrid) : 0,
    }
  })
}

/** Whether any slot has a figure for `measure`. */
export function usageHasFigure(
  slots: readonly UsageSlot[],
  measure: UsageMeasure,
): boolean {
  return slots.some((slot) => slotHasFigure(slot, measure))
}

/**
 * Whether the euro chart has an amount on the other side of its line: export
 * that cost money, or import that was paid for. The legend then names what
 * the colours are, and a line says what each side means.
 */
export function usageEuroTurns(slots: readonly UsageSlot[]): boolean {
  return slots.some(
    (slot) =>
      slotHasFigure(slot, 'euro') &&
      ((slot.importCents ?? 0) < 0 || (slot.exportCents ?? 0) < 0),
  )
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

/** "€0.30 from the grid", "€0.04 earned"; each says so when it turned. */
function euroParts(
  importCents: number,
  earned: number,
  usage: EnergyWords['usage'],
  locale: string,
): string[] {
  const say = (template: string, cents: number) =>
    fmt(template, { cost: formatEnergyEuro(Math.abs(cents), locale) })
  return [
    say(
      importCents < 0 ? usage.calloutGridPaid : usage.calloutGridCost,
      importCents,
    ),
    ...(Math.abs(earned) >= 1
      ? [say(earned < 0 ? usage.calloutExportCost : usage.calloutEarned, earned)]
      : []),
  ]
}

/** "12.4 kWh used", "3.1 kWh solar", "2.0 kWh returned"; only what there is. */
function kwhParts(
  amounts: { used: number; self: number; exported: number },
  usage: EnergyWords['usage'],
  locale: string,
  decimals: number,
): string[] {
  return [
    fmt(usage.calloutUsed, { kwh: kwhText(amounts.used, locale, decimals) }),
    ...(amounts.self >= TINY_KWH
      ? [fmt(usage.calloutSolar, { kwh: kwhText(amounts.self, locale, decimals) })]
      : []),
    ...(amounts.exported >= TINY_KWH
      ? [
          fmt(usage.calloutReturned, {
            kwh: kwhText(amounts.exported, locale, decimals),
          }),
        ]
      : []),
  ]
}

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
  const state = usageSlotState(slot, measure)
  const figure = slotHasFigure(slot, measure)
  const extras: string[] = []
  if (
    isHour &&
    measure !== 'gas' &&
    slot.importEurPerKwh !== null &&
    state !== 'missing'
  ) {
    extras.push(
      fmt(usage.calloutPrice, {
        price: formatEnergyPrice(slot.importEurPerKwh, locale),
      }),
    )
  }
  if (state === 'running' && figure) extras.push(usage.calloutSoFar)
  const period = [when, ...extras].join(' · ')
  let value: string
  if (
    state === 'future' ||
    (state === 'running' && (!slot.hasData || (measure === 'kwh' && !figure)))
  ) {
    value = usage.calloutNotYet
  } else if (state === 'missing' || (measure === 'kwh' && !figure)) {
    value = usage.calloutNoData
  }
  else if (measure === 'gas') {
    value =
      slot.gasM3 === null
        ? usage.calloutNoData
        : fmt(usage.calloutGas, { m3: formatEnergyNumber(slot.gasM3, locale, 2) })
  } else if (measure === 'euro') {
    value = slotPriced(slot)
      ? euroParts(slot.importCents ?? 0, slot.exportCents ?? 0, usage, locale)
          .join(' · ')
      : usage.costNotAvailable
  } else {
    value = kwhParts(
      {
        used: slot.gridKwh + slot.selfKwh,
        self: slot.selfKwh,
        exported: slot.exportKwh,
      },
      usage,
      locale,
      2,
    ).join(' · ')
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
 * A chart's name for a screen reader: its title, the total with its split,
 * and the sentence under it. Also right when no slot stands out and there is
 * no such sentence.
 */
export function usageChartLabel(
  title: string,
  slots: readonly UsageSlot[],
  measure: UsageUnit,
  sentence: string,
  words: EnergyWords,
  locale: string,
): string {
  const total = usageChartTotal(slots, measure, words, locale)
  return [total ? `${title}: ${total}` : `${title}.`, sentence]
    .filter(Boolean)
    .join(' ')
}

/** "12.4 kWh used, 3.1 kWh solar." over the slots with a figure; or empty. */
export function usageChartTotal(
  slots: readonly UsageSlot[],
  measure: UsageUnit,
  words: EnergyWords,
  locale: string,
): string {
  const usage = words.usage
  const euro = measure === 'euro' ? usageEuroTotals(slots) : null
  const known = slots.filter(usageSlotKnown)
  if (measure === 'euro' ? !euro : !known.length) return ''
  const total = (pick: (slot: UsageSlot) => number) =>
    known.reduce((sum, slot) => sum + pick(slot), 0)
  const parts = euro
    ? euroParts(euro.importCents, euro.exportCents, usage, locale)
    : kwhParts(
        {
          used: total((slot) => slot.gridKwh + slot.selfKwh),
          self: total((slot) => slot.selfKwh),
          exported: total((slot) => slot.exportKwh),
        },
        usage,
        locale,
        1,
      )
  return `${parts.join(', ')}.`
}

/**
 * What the hour chart says: the peak (so far, today) and when the roof sent
 * power back. In euro: the most expensive hour. Empty when no hour stands out
 * and nothing went back.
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
      : usageHasFigure(slots, 'euro')
        ? ''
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
 * too; empty when no day stands out. The running day is still filling, so it
 * counts only when no day is over yet. In euro: the day that cost most.
 */
export function usageDaySentence(
  slots: readonly UsageSlot[],
  measure: UsageUnit,
  withQuietest: boolean,
  words: EnergyWords,
  locale: string,
): string {
  const usage = words.usage
  const over = slots.filter(
    (slot) => slot.state === 'past' && usageSlotKnown(slot),
  )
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
      : usageHasFigure(slots, 'euro')
        ? ''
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

const lastIndex = (slots: readonly UsageSlot[], state: UsageSlotState) =>
  slots.map((slot) => slot.state).lastIndexOf(state)

/**
 * The first and last hour without data in a day so far, for the partial note.
 * `among` picks which of the missing hours: those the total counts, say.
 */
export function usageMissingHours(
  slots: readonly UsageSlot[],
  locale: string,
  among: (slot: UsageSlot) => boolean = () => true,
): { from: string; to: string } | null {
  const picked = (slot: UsageSlot) => slot.state === 'missing' && among(slot)
  const first = slots.findIndex(picked)
  const last = slots.map(picked).lastIndexOf(true)
  const from = slots[first]
  const to = slots[last]
  if (!from || !to || from.hourStart === null || to.hourStart === null) {
    return null
  }
  // Only a gap between data: a day without any figure is empty, not partial.
  if (!slots.some((slot) => slot.state === 'past')) return null
  // Two gaps with data in between are not one stretch.
  if (slots.slice(first, last).some((slot) => !picked(slot))) {
    return null
  }
  return {
    from: energyHourLabel(from.hourStart, from.day, locale),
    to: energyHourLabel(to.hourStart + HOUR_MS, to.day, locale),
  }
}

/**
 * Up to which hour a day's data is in, when more than the last finished hour
 * is still on its way (a source syncs within the hour after one ends).
 */
function usageLateFrom(
  slots: readonly UsageSlot[],
  locale: string,
): string | null {
  const last = lastIndex(slots, 'past')
  const measured = slots[last]
  if (!measured || measured.hourStart === null) return null
  const running = slots.findIndex((slot) => slot.state === 'running')
  const over = running >= 0 ? running : slots.length
  const late = slots
    .slice(last + 1, over)
    .filter((slot) => slot.state === 'future').length
  return late > 1
    ? energyHourLabel(measured.hourStart + HOUR_MS, measured.day, locale)
    : null
}

// -- Vergeleken ------------------------------------------------------------------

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
 * The notes on a period with holes: the hours from the first to the last one
 * missing (or how many, when they are apart), how many days are, and up to
 * which hour the data is in. Empty when nothing is missing.
 *
 * Missing slots the total still counts (the grid meter caught them up later,
 * APP-1513) get notes of their own that say so. `counted: false` leaves
 * those out: a day that has no total does not say what its total counts.
 */
export function usageMissingNotes(
  slots: readonly UsageSlot[],
  words: EnergyWords,
  locale: string,
  { counted = true }: { counted?: boolean } = {},
): string[] {
  const usage = words.usage
  const missing = slots.filter((slot) => slot.state === 'missing')
  const leftOut = missing.filter((slot) => !slot.inTotal).length
  const inTotal = counted ? missing.length - leftOut : 0
  if (!inTotal && !slots.some((slot) => slot.state === 'past')) return []
  const source = usage.sourceGeneric
  if (slots[0]?.hourStart == null) {
    return [
      ...(leftOut > 0 ? [fmt(usage.missingDays, { count: leftOut, source })] : []),
      ...(inTotal > 0
        ? [fmt(usage.missingDaysCounted, { count: inTotal, source })]
        : []),
    ]
  }
  const gap = usageMissingHours(slots, locale, (slot) => !slot.inTotal)
  const caughtUp = usageMissingHours(slots, locale, (slot) => slot.inTotal)
  const until = usageLateFrom(slots, locale)
  return [
    ...(gap
      ? [fmt(usage.missingHours, { ...gap, source })]
      : leftOut > 0
        ? [fmt(usage.missingHoursApart, { count: leftOut, source })]
        : []),
    ...(inTotal === 0
      ? []
      : caughtUp
        ? [fmt(usage.missingHoursCounted, caughtUp)]
        : [fmt(usage.missingHoursApartCounted, { count: inTotal })]),
    ...(until ? [fmt(usage.dataUntil, { hour: until })] : []),
  ]
}

/** How many measured hours or days have no price, for the euro total; or null. */
export function usageUnpricedNote(
  slots: readonly UsageSlot[],
  words: EnergyWords,
): string | null {
  const count = slots.filter(
    (slot) => usageSlotKnown(slot) && !slotHasFigure(slot, 'euro'),
  ).length
  if (count === 0) return null
  return fmt(
    slots[0]?.hourStart != null
      ? words.usage.unpricedHours
      : words.usage.unpricedDays,
    { count },
  )
}

/**
 * What the grid import cost and export earned over the slots with a price,
 * before netting. `exportCents` is negative when sending back cost money.
 */
export function usageEuroTotals(
  slots: readonly UsageSlot[],
): { importCents: number; exportCents: number } | null {
  const priced = slots.filter((slot) => slotHasFigure(slot, 'euro'))
  if (!priced.length) return null
  return {
    importCents: priced.reduce((total, slot) => total + (slot.importCents ?? 0), 0),
    exportCents: priced.reduce((total, slot) => total + (slot.exportCents ?? 0), 0),
  }
}

/** "€3.10 from the grid, €0.40 back for export." under the euro total. */
export function usageEuroSplit(
  totals: { importCents: number; exportCents: number },
  words: EnergyWords,
  locale: string,
): string {
  return fmt(
    totals.exportCents < 0
      ? words.usage.euroSplitCharged
      : words.usage.euroSplit,
    {
      import: formatEnergyEuro(totals.importCents, locale),
      export: formatEnergyEuro(Math.abs(totals.exportCents), locale),
    },
  )
}
