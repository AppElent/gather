/**
 * What touching a bar says, for every Energy bar chart (APP-1314,
 * `designs/energy/chart-callout_final.md`): line 1 the value(s) with their
 * unit, line 2 the period. Pure, so the phone's touch and VoiceOver and the
 * web's hover, tap and keyboard print and speak the same text.
 *
 * A slot still to come says so and a past slot without a figure says that:
 * neither ever reads as 0.
 */
import {
  formatEnergyEuro,
  formatEnergyNumber,
  monthName,
} from './energyPresent'
import { type EnergyPriceDay, formatEnergyPrice } from './energyPricePresent'
import { cheapestEnergyBlock } from './energyPrices'
import type { EnergyBatteryMode } from './energySolar'
import { amsterdamDayOf } from './energyUsage'
import {
  slotHasFigure,
  slotPriced,
  type UsageMeasure,
  type UsageSlot,
  type UsageSlotState,
  usageDayName,
  usageFirstFocus,
  usageHourRange,
  usageSlotState,
} from './energyUsagePresent'
import { fmt } from './i18n'
import type { Messages } from './messages/en'

type EnergyWords = Messages['energy']

const HOUR_MS = 3_600_000
/** kWh that read as 0,00 on screen. */
const TINY_KWH = 0.005
const SEPARATOR = ' · '

/** A piece of line 1; `quiet` is a unit, drawn smaller and `muted`. */
export interface EnergyCalloutPart {
  text: string
  quiet: boolean
}

export interface EnergyCallout {
  /** Line 1 as plain text. */
  value: string
  /** Line 1 in pieces, for the label on screen. */
  parts: EnergyCalloutPart[]
  /** Line 2. */
  period: string
  /** Both as one sentence, for VoiceOver and `aria-valuetext`. */
  spoken: string
}

export type EnergyChartSlot = 'hour' | 'day' | 'month'

/** A chart's bars in words. `at` is lazy: a drag formats one bar at a time. */
export interface EnergyChartValues {
  count: number
  slot: EnergyChartSlot
  /** Where a keyboard or VoiceOver lands: the running bar, or the last with a figure. */
  firstFocus: number
  at: (index: number) => EnergyCallout | null
}

/** The time under a chart's bars. */
export type EnergyChartAxis =
  | { slot: 'hour'; hours: readonly number[]; now: number }
  | { slot: 'day'; days: readonly string[]; today: string }
  | { slot: 'month'; year: number; runningIndex: number | null }

/** "Swipe up or down to hear each hour." */
export function energyChartHint(
  slot: EnergyChartSlot,
  words: EnergyWords,
): string {
  const usage = words.usage
  return fmt(usage.calloutHint, {
    slot:
      slot === 'hour'
        ? usage.slotHour
        : slot === 'day'
          ? usage.slotDay
          : usage.slotMonth,
  })
}

// -- Pieces ------------------------------------------------------------------------

const strong = (text: string): EnergyCalloutPart[] => [{ text, quiet: false }]

/** A template's value is the numeral, its own words are the quiet unit. */
function withUnit(template: string, value: string): EnergyCalloutPart[] {
  return template
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((text) =>
      text.startsWith('{')
        ? { text: value, quiet: false }
        : { text, quiet: true },
    )
}

/** Several values on one line, "a · b". */
const joined = (values: readonly EnergyCalloutPart[][]): EnergyCalloutPart[] =>
  values.flatMap((value, index) =>
    index === 0 ? value : [...strong(SEPARATOR), ...value],
  )

function callout(
  parts: EnergyCalloutPart[],
  period: readonly (string | null)[],
): EnergyCallout {
  const value = parts.map((part) => part.text).join('')
  const when = period.filter(Boolean).join(SEPARATOR)
  return { value, parts, period: when, spoken: `${when}, ${value}` }
}

const axisCount = (axis: EnergyChartAxis) =>
  axis.slot === 'hour'
    ? axis.hours.length
    : axis.slot === 'day'
      ? axis.days.length
      : 12

function phaseOf(
  axis: EnergyChartAxis,
  index: number,
): 'past' | 'running' | 'future' {
  if (axis.slot === 'hour') {
    const start = axis.hours[index] ?? 0
    if (start > axis.now) return 'future'
    return axis.now < start + HOUR_MS ? 'running' : 'past'
  }
  if (axis.slot === 'day') {
    const day = axis.days[index] ?? ''
    if (day > axis.today) return 'future'
    return day === axis.today ? 'running' : 'past'
  }
  if (axis.runningIndex === null || index < axis.runningIndex) return 'past'
  return index === axis.runningIndex ? 'running' : 'future'
}

function slotName(axis: EnergyChartAxis, index: number, locale: string): string {
  if (axis.slot === 'hour') {
    const start = axis.hours[index] ?? 0
    return usageHourRange(start, amsterdamDayOf(start), locale)
  }
  if (axis.slot === 'day') return usageDayName(axis.days[index] ?? '', locale)
  return monthName(axis.year, index, locale)
}

/**
 * Where each slot stands, by the rule of `usageHourSlots`: in a period still
 * running, a slot after the last one with a figure is not in yet (a source
 * syncs once an hour, a reading is typed later), so it is not a gap. A
 * running slot without a figure is not known yet either.
 */
function slotStates(
  axis: EnergyChartAxis,
  known: (index: number) => boolean,
): { states: UsageSlotState[]; firstFocus: number } {
  const phases = Array.from({ length: axisCount(axis) }, (_, index) =>
    phaseOf(axis, index),
  )
  const last = phases.reduce(
    (found, phase, index) =>
      phase !== 'future' && known(index) ? index : found,
    -1,
  )
  const running = phases.indexOf('running')
  return {
    states: phases.map((phase, index) => {
      if (phase === 'future') return 'future'
      if (known(index)) return phase
      if (phase === 'running') return 'future'
      return running >= 0 && last >= 0 && index > last ? 'future' : 'missing'
    }),
    firstFocus: running >= 0 ? running : Math.max(0, last),
  }
}

/**
 * The values of a chart on an axis. Null `parts` read as not known yet, or
 * no data; `extra` ends line 2.
 */
function chartValues(
  axis: EnergyChartAxis,
  known: (index: number) => boolean,
  parts: (index: number, state: UsageSlotState) => EnergyCalloutPart[] | null,
  words: EnergyWords,
  locale: string,
  extra: (index: number, state: UsageSlotState) => string | null = () => null,
): EnergyChartValues {
  const usage = words.usage
  const { states, firstFocus } = slotStates(axis, known)
  return {
    count: states.length,
    slot: axis.slot,
    firstFocus,
    at: (index) => {
      const state = states[index]
      if (!state) return null
      return callout(
        parts(index, state) ??
          strong(state === 'missing' ? usage.calloutNoData : usage.calloutNotYet),
        [
          slotName(axis, index, locale),
          state === 'running' ? usage.calloutSoFar : null,
          extra(index, state),
        ],
      )
    },
  }
}

const hasFigure = (state: UsageSlotState) =>
  state === 'past' || state === 'running'

// -- The charts --------------------------------------------------------------------

/** Price per hour. `now` is null for tomorrow. */
export function energyPriceValues(
  prices: EnergyPriceDay,
  now: number | null,
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  const usage = words.usage
  const { hours, day } = prices
  const cheapest = cheapestEnergyBlock(hours)
  const isNow = (start: number) =>
    now !== null && start <= now && now < start + HOUR_MS
  const current = hours.findIndex((hour) => isNow(hour.start))
  return {
    count: hours.length,
    slot: 'hour',
    firstFocus: current >= 0 ? current : Math.max(0, hours.length - 1),
    at: (index) => {
      const hour = hours[index]
      if (!hour) return null
      const range = usageHourRange(hour.start, day, locale)
      return callout(
        withUnit(usage.calloutPrice, formatEnergyPrice(hour.price, locale)),
        [
          now === null ? fmt(usage.calloutTomorrow, { hours: range }) : range,
          isNow(hour.start) ? usage.calloutNow : null,
          cheapest && hour.start >= cheapest.start && hour.start < cheapest.end
            ? usage.calloutCheapest
            : null,
        ],
      )
    },
  }
}

/** Usage against solar: solar is named only when there was any. */
export function energyMirrorValues(
  axis: EnergyChartAxis,
  slots: readonly { up: number | null; down: number | null }[],
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  const usage = words.usage
  const decimals = axis.slot === 'hour' ? 2 : 1
  const kwh = (template: string, value: number) =>
    withUnit(template, formatEnergyNumber(value, locale, decimals))
  const solarThreshold = decimals === 2 ? TINY_KWH : 0.05
  return chartValues(
    axis,
    (index) => slots[index]?.up != null || (slots[index]?.down ?? 0) > 0,
    (index, state) => {
      const slot = slots[index]
      if (!hasFigure(state) || !slot) return null
      // A solar-only bar can fill the chart even below the usual precision.
      if (slot.up === null && slot.down !== null && slot.down < solarThreshold) {
        const small = new Intl.NumberFormat(locale, { maximumSignificantDigits: 2 })
        return withUnit(usage.calloutSolar, small.format(slot.down))
      }
      return joined([
        ...(slot.up !== null ? [kwh(usage.calloutUsed, slot.up)] : []),
        ...(slot.down !== null && slot.down >= solarThreshold
          ? [kwh(usage.calloutSolar, slot.down)]
          : []),
      ])
    },
    words,
    locale,
  )
}

/** What one bar's amount is: money in cents, the rest in its own unit. */
export type EnergyAmountUnit = 'euro' | 'kwh' | 'm3' | 'percent'

/** One amount per bar: costs, generated solar, self-sufficiency or gas. */
export function energyAmountValues(
  axis: EnergyChartAxis,
  amounts: readonly (number | null)[],
  unit: EnergyAmountUnit,
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  return chartValues(
    axis,
    (index) => amounts[index] != null,
    (index, state) => {
      const amount = amounts[index]
      return hasFigure(state) && amount != null
        ? amountParts(amount, unit, axis.slot, words, locale)
        : null
    },
    words,
    locale,
  )
}

function amountParts(
  amount: number,
  unit: EnergyAmountUnit,
  slot: EnergyChartSlot,
  words: EnergyWords,
  locale: string,
): EnergyCalloutPart[] {
  const usage = words.usage
  if (unit === 'euro') return strong(formatEnergyEuro(amount, locale))
  if (unit === 'percent') {
    return strong(fmt(usage.calloutPercent, { percent: Math.round(amount) }))
  }
  return withUnit(
    unit === 'm3' ? usage.calloutGas : usage.calloutKwh,
    formatEnergyNumber(
      amount,
      locale,
      slot === 'hour' ? 2 : slot === 'day' ? 1 : 0,
    ),
  )
}

/**
 * A month next to the same month a year before, with the difference. The
 * running month has none: it is not over, so it would compare unlike things.
 */
export function energyYearPairValues(
  pair: {
    year: number
    previous: readonly (number | null)[]
    current: readonly (number | null)[]
    runningIndex: number | null
    solarUnmeasured?: {
      previous: readonly boolean[]
      current: readonly boolean[]
    }
  },
  unit: 'kwh' | 'euro',
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  const usage = words.usage
  const ofYear = (year: number, value: EnergyCalloutPart[]) => [
    ...strong(fmt(usage.calloutYear, { year, value: '' })),
    ...value,
  ]
  const lower = (text: string) =>
    strong(text.charAt(0).toLocaleLowerCase(locale) + text.slice(1))
  const amount = (value: number) =>
    amountParts(value, unit, 'month', words, locale)
  return chartValues(
    { slot: 'month', year: pair.year, runningIndex: pair.runningIndex },
    (index) => pair.current[index] != null,
    (index, state) => {
      const now = pair.current[index]
      const before = pair.previous[index]
      const known = hasFigure(state) && now != null
      if (before == null) return known ? ofYear(pair.year, amount(now)) : null
      return joined([
        ofYear(
          pair.year,
          known
            ? amount(now)
            : lower(
                state === 'missing' ? usage.calloutNoData : usage.calloutNotYet,
              ),
        ),
        ofYear(pair.year - 1, amount(before)),
      ])
    },
    words,
    locale,
    (index, state) => {
      const now = pair.current[index]
      const before = pair.previous[index]
      if (state !== 'past' || now == null || before == null || before <= 0) {
        return null
      }
      // Keep both amounts visible, but grid import alone is no saving.
      if (
        unit === 'kwh' &&
        (pair.solarUnmeasured?.current[index] ||
          pair.solarUnmeasured?.previous[index])
      ) {
        return null
      }
      const percent = Math.round(((now - before) / before) * 100)
      if (percent === 0) return null
      return fmt(percent < 0 ? usage.calloutLess : usage.calloutMore, {
        percent: Math.abs(percent),
      })
    },
  )
}

/** The battery's state of charge, and what it did that hour. */
export function energyChargeValues(
  axis: Extract<EnergyChartAxis, { slot: 'hour' }>,
  percents: readonly (number | null)[],
  modes: readonly EnergyBatteryMode[],
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  const usage = words.usage
  const did: Partial<Record<EnergyBatteryMode, string>> = {
    charging: usage.calloutCharging,
    discharging: usage.calloutDischarging,
    idle: usage.calloutIdle,
  }
  return chartValues(
    axis,
    (index) => percents[index] != null,
    (index, state) => {
      const percent = percents[index]
      if (!hasFigure(state) || percent == null) return null
      const shown = Math.min(100, Math.max(0, percent))
      return amountParts(shown, 'percent', 'hour', words, locale)
    },
    words,
    locale,
    (index, state) => {
      const mode = modes[index]
      return hasFigure(state) && mode ? (did[mode] ?? null) : null
    },
  )
}

/** Verbruik's stacked chart and its gas (APP-1313). */
export function energyUsageValues(
  slots: readonly UsageSlot[],
  measure: UsageMeasure,
  words: EnergyWords,
  locale: string,
): EnergyChartValues {
  return {
    count: slots.length,
    slot: slots[0]?.hourStart != null ? 'hour' : 'day',
    firstFocus: usageFirstFocus(slots),
    at: (index) => {
      const slot = slots[index]
      return slot ? usageCallout(slot, measure, words, locale) : null
    },
  }
}

/** One bar of Verbruik: an hour also says its price. */
export function usageCallout(
  slot: UsageSlot,
  measure: UsageMeasure,
  words: EnergyWords,
  locale: string,
): EnergyCallout {
  const usage = words.usage
  const isHour = slot.hourStart !== null
  const state = usageSlotState(slot, measure)
  const figure = slotHasFigure(slot, measure)
  // A measured hour without a price still says that its cost is unavailable.
  const missing = state === 'missing' && slot.state !== 'past'
  const notYet =
    state === 'future' ||
    (state === 'running' && (!slot.hasData || (measure === 'kwh' && !figure)))
  const price =
    isHour &&
    measure !== 'gas' &&
    slot.importEurPerKwh !== null &&
    !missing
      ? fmt(usage.calloutPrice, {
          price: formatEnergyPrice(slot.importEurPerKwh, locale),
        })
      : null
  return callout(
    notYet
      ? strong(usage.calloutNotYet)
      : missing
        ? strong(usage.calloutNoData)
        : usageParts(slot, measure, words, locale),
    [
      isHour
        ? usageHourRange(slot.hourStart as number, slot.day, locale)
        : usageDayName(slot.day, locale),
      price,
      state === 'running' && figure ? usage.calloutSoFar : null,
    ],
  )
}

function usageParts(
  slot: UsageSlot,
  measure: UsageMeasure,
  words: EnergyWords,
  locale: string,
): EnergyCalloutPart[] {
  const usage = words.usage
  const kwh = (template: string, value: number) =>
    withUnit(template, formatEnergyNumber(value, locale, 2))
  if (measure === 'gas') {
    return slot.gasM3 === null
      ? strong(usage.calloutNoData)
      : kwh(usage.calloutGas, slot.gasM3)
  }
  if (measure === 'euro') {
    if (!slotPriced(slot)) return strong(usage.costNotAvailable)
    const cost = slot.importCents ?? 0
    const earned = slot.exportCents ?? 0
    return joined([
      withUnit(cost < 0 ? usage.calloutGridPaid : usage.calloutGridCost, formatEnergyEuro(Math.abs(cost), locale)),
      ...(Math.abs(earned) >= 1
        ? [withUnit(earned < 0 ? usage.calloutExportCost : usage.calloutEarned, formatEnergyEuro(Math.abs(earned), locale))]
        : []),
    ])
  }
  return joined([
    kwh(usage.calloutUsed, slot.gridKwh + slot.selfKwh),
    ...(slot.selfKwh >= TINY_KWH ? [kwh(usage.calloutSolar, slot.selfKwh)] : []),
    ...(slot.exportKwh >= TINY_KWH
      ? [kwh(usage.calloutReturned, slot.exportKwh)]
      : []),
  ])
}
