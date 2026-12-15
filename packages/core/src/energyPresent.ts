/**
 * How Energy figures read (APP-494): numbers, dates, channel names, chart
 * series and the sentences that say what a chart shows. Shared by the web
 * and the phone so both say the same thing in the same words (ADR-0017);
 * each draws the bars itself.
 *
 * Takes the Module's message tree and the reader's locale as trailing
 * parameters, like the other pure formatters (CODING_STANDARDS.md).
 */
import { parseIsoDate } from './civilDate'
import {
  ENERGY_CHANNEL_ORDER,
  type EnergyChannelKind,
  type EnergyTariff,
  energyReadingOverdue,
  readEnergySourceProblem,
} from './energyHomeAssistant'
import { ENERGY_ASSET_KIND_OF, type EnergyAssetKind } from './energySolar'
import { amsterdamDayOf } from './energyUsage'
import { formatMoney } from './finance/money'
import { fmt, plural } from './i18n'
import type { Messages } from './messages/en'

type EnergyWords = Messages['energy']

/** A figure in the reader's language: `24.219,8` or `24,219.8`. */
export function formatEnergyNumber(
  value: number,
  locale: string,
  decimals = 1,
): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

/** Euros from cents, with or without the cents. */
export function formatEnergyEuro(
  cents: number,
  locale: string,
  options: { decimals?: boolean } = {},
): string {
  return formatMoney(cents, 'EUR', locale, options)
}

export type EnergyDateStyle =
  | 'dayMonth'
  | 'dayMonthYear'
  | 'dayMonthShortYear'
  | 'weekdayDayMonth'
  | 'weekdayDayMonthShort'
  | 'month'
  | 'monthYear'
  | 'monthShort'
  | 'day'

const DATE_STYLES: Record<EnergyDateStyle, Intl.DateTimeFormatOptions> = {
  dayMonth: { day: 'numeric', month: 'long' },
  dayMonthYear: { day: 'numeric', month: 'long', year: 'numeric' },
  dayMonthShortYear: { day: 'numeric', month: 'short', year: 'numeric' },
  weekdayDayMonth: { weekday: 'long', day: 'numeric', month: 'long' },
  weekdayDayMonthShort: { weekday: 'short', day: 'numeric', month: 'short' },
  month: { month: 'long' },
  monthYear: { month: 'long', year: 'numeric' },
  monthShort: { month: 'short' },
  day: { day: 'numeric' },
}

/** A calendar day (`YYYY-MM-DD`) or month (`YYYY-MM`) in words. */
export function formatEnergyDate(
  value: string,
  locale: string,
  style: EnergyDateStyle,
): string {
  const parts = parseIsoDate(value.length === 7 ? `${value}-01` : value)
  if (!parts) return value
  return new Intl.DateTimeFormat(locale, {
    ...DATE_STYLES[style],
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)))
}

/** The same, capitalised, for the start of a sentence or a caption. */
export function capitalise(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1)
}

/** An hour of the day as `18:00`, in Amsterdam time. */
export function formatEnergyHour(hourStart: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(hourStart))
}


/** A channel's name: what it measures, and its tariff on a split meter. */
export function energyChannelName(
  channel: { kind: EnergyChannelKind; tariff?: 't1' | 't2' },
  words: EnergyWords,
): string {
  const names = words.channels
  if (channel.kind === 'gridImport') {
    return channel.tariff === 't1'
      ? names.gridImportT1
      : channel.tariff === 't2'
        ? names.gridImportT2
        : names.gridImport
  }
  if (channel.kind === 'gridExport') {
    return channel.tariff === 't1'
      ? names.gridExportT1
      : channel.tariff === 't2'
        ? names.gridExportT2
        : names.gridExport
  }
  return names[channel.kind]
}

export function energyUnitName(
  unit: 'kWh' | 'm3' | 'percent',
  words: EnergyWords,
): string {
  return words.units[unit]
}

// -- Chart series ---------------------------------------------------------------

/** One slot of a mirrored chart: usage above the line, solar below it. */
export interface MirrorSlot {
  key: string
  /** Null when the slot has no figure: still to come, or not measured. */
  up: number | null
  down: number | null
  future: boolean
}

/**
 * Heights from 0 to 1 on one shared scale, as the chart grammar asks: usage
 * and solar are drawn against the same maximum. A slot still to come is a
 * dashed outline; a past slot without a figure stays empty, never a zero bar.
 */
export function mirrorHeights(slots: readonly MirrorSlot[]): {
  key: string
  up: number
  down: number
  future: boolean
  empty: boolean
}[] {
  const max = Math.max(
    0,
    ...slots.flatMap((slot) => [slot.up ?? 0, slot.down ?? 0]),
  )
  return slots.map((slot) => ({
    key: slot.key,
    up: max > 0 && slot.up !== null ? Math.max(0, slot.up) / max : 0,
    down: max > 0 && slot.down !== null ? Math.max(0, slot.down) / max : 0,
    future: slot.future,
    empty: !slot.future && slot.up === null,
  }))
}

/** The highest slot, for the sentence that says the peak. */
export function peakOf<T>(
  items: readonly T[],
  value: (item: T) => number | null,
): { item: T; value: number } | null {
  let best: { item: T; value: number } | null = null
  for (const item of items) {
    const figure = value(item)
    if (figure === null || figure <= 0) continue
    if (!best || figure > best.value) best = { item, value: figure }
  }
  return best
}

/**
 * The highest slot when it stands out from the others: null when no slot is
 * positive or every valued slot has the same value (including a single slot or
 * all zeros). Values no more than `sameWithin` apart count as the same.
 */
export function distinctPeakOf<T>(
  items: readonly T[],
  value: (item: T) => number | null,
  sameWithin = 0,
): { item: T; value: number } | null {
  let best: { item: T; value: number } | null = null
  let min: number | null = null
  let max: number | null = null
  for (const item of items) {
    const figure = value(item)
    if (figure === null) continue
    if (min === null || figure < min) min = figure
    if (max === null || figure > max) max = figure
    if (figure > 0 && (!best || figure > best.value)) {
      best = { item, value: figure }
    }
  }
  if (!best || min === null || max === null) return null
  if (max - min <= sameWithin) return null
  return best
}

/**
 * The day that costs most, in cents, when days differ. Sharing a month's net
 * metering over its days leaves equal days a cent apart; that is rounding.
 */
export function highestCostDay<T>(
  days: readonly T[],
  cents: (day: T) => number | null,
) {
  return distinctPeakOf(days, cents, 1)
}

/**
 * The slot that uses (or produces) most when slots differ. kWh figures within
 * a hundredth of each other read the same on screen, so they count as equal.
 */
export function highestUsageSlot<T>(
  items: readonly T[],
  kwh: (item: T) => number | null,
) {
  return distinctPeakOf(items, kwh, 0.005)
}

/**
 * Month figures as `compareYears` takes them: a month with a day solar did
 * not measure has grid import alone, so it is left out like one without
 * figures, while the chart still draws its bar (APP-1439).
 */
export function comparableMonths(
  figures: readonly (number | null)[],
  solarUnmeasured: readonly boolean[],
): (number | null)[] {
  return figures.map((figure, index) =>
    solarUnmeasured[index] ? null : figure,
  )
}

/** Twelve month pairs: last year muted, this year ink, the running one outlined. */
export function yearPairHeights(
  previous: readonly (number | null)[],
  current: readonly (number | null)[],
  runningIndex: number | null,
): { previous: number; current: number; running: boolean; hasCurrent: boolean }[] {
  const max = Math.max(
    0,
    ...previous.map((value) => value ?? 0),
    ...current.map((value) => value ?? 0),
  )
  return Array.from({ length: 12 }, (_, index) => {
    const last = previous[index] ?? null
    const now = current[index] ?? null
    return {
      previous: max > 0 && last !== null ? Math.max(0, last) / max : 0,
      current: max > 0 && now !== null ? Math.max(0, now) / max : 0,
      running: index === runningIndex,
      hasCurrent: now !== null,
    }
  })
}

/**
 * This year against last year over the months both have and that are over:
 * the running month and any month without figures on either side are left
 * out, so the comparison is like for like. Pass a month whose usage is grid
 * import alone as null too (`comparableMonths`).
 */
export function compareYears(
  previous: readonly (number | null)[],
  current: readonly (number | null)[],
  runningIndex: number | null,
): {
  fromIndex: number
  toIndex: number
  current: number
  previous: number
  difference: number
  percent: number | null
} | null {
  const months: number[] = []
  for (let index = 0; index < 12; index++) {
    if (index === runningIndex) continue
    if (runningIndex !== null && index > runningIndex) continue
    if (previous[index] == null || current[index] == null) continue
    months.push(index)
  }
  const first = months[0]
  const last = months[months.length - 1]
  if (first === undefined || last === undefined) return null
  const sumOf = (values: readonly (number | null)[]) =>
    months.reduce((total, index) => total + (values[index] ?? 0), 0)
  const now = sumOf(current)
  const before = sumOf(previous)
  return {
    fromIndex: first,
    toIndex: last,
    current: now,
    previous: before,
    difference: now - before,
    percent: before > 0 ? Math.round(((now - before) / before) * 100) : null,
  }
}

/**
 * A difference with its sign, "+12 kWh" or "−€ 3,20", from how `format`
 * writes the size. A difference that rounds to nothing has no sign, so float
 * noise never reads as "−0".
 */
export function signedDifference(
  value: number,
  format: (size: number) => string,
): string {
  const text = format(Math.abs(value))
  if (text === format(0)) return text
  return `${value > 0 ? '+' : '−'}${text}`
}

/** "7% less than the same months in 2025", or the same in other words. */
export function yearComparisonNote(
  percent: number | null,
  previousYear: number,
  words: EnergyWords,
): string | null {
  if (percent === null) return null
  const values = { percent: Math.abs(percent), previous: previousYear }
  if (percent < 0) return fmt(words.usage.noteYearLess, values)
  if (percent > 0) return fmt(words.usage.noteYearMore, values)
  return fmt(words.usage.noteYearSame, values)
}

/** A month index (0-11) of `year` as a short month name. */
export function monthName(
  year: number,
  index: number,
  locale: string,
  style: 'month' | 'monthShort' = 'month',
): string {
  return formatEnergyDate(
    `${year}-${String(index + 1).padStart(2, '0')}`,
    locale,
    style,
  )
}

// -- Sources (APP-495) ------------------------------------------------------------

/** When a source was read: the time today, else the day and the time. */
export function formatEnergyMoment(
  at: number,
  now: number,
  locale: string,
): string {
  const time = formatEnergyHour(at, locale)
  const day = amsterdamDayOf(at)
  return day === amsterdamDayOf(now)
    ? time
    : `${formatEnergyDate(day, locale, 'dayMonth')} ${time}`
}

export interface EnergySourceState {
  kind: string
  label: string
  status: 'ok' | 'syncing' | 'error' | 'needsReconnect'
  lastSyncedAt?: number
  lastError?: string
}

/** What is wrong with a source, and when its data is from (ADR-0020). */
export function energySourceProblemLine(
  source: EnergySourceState,
  now: number,
  words: EnergyWords,
  locale: string,
): string | null {
  if (source.status === 'ok' || source.status === 'syncing') return null
  const read = readEnergySourceProblem(source.lastError) ?? {
    problem: 'unreachable' as const,
    statistics: [],
  }
  const problem = fmt(words.sources.problems[read.problem], {
    statistics: read.statistics.join(', '),
  })
  return source.lastSyncedAt === undefined
    ? fmt(words.sources.problemNever, { problem })
    : fmt(words.sources.problemLine, {
        problem,
        when: formatEnergyMoment(source.lastSyncedAt, now, locale),
      })
}

/**
 * The statistics of a source that still reads but whose sensors stopped
 * reporting (APP-728): only Sources says so, per source and per channel.
 */
export function energyStaleStatistics(
  source: Pick<EnergySourceState, 'status' | 'lastError'>,
): string[] {
  if (source.status !== 'ok') return []
  const read = readEnergySourceProblem(source.lastError)
  return read?.problem === 'statisticStale' ? read.statistics : []
}

/** A connected source's line under Sources, and whether it is a problem. */
export function energySourceLine(
  source: EnergySourceState & { channelCount: number; lastReadBy?: string },
  now: number,
  words: EnergyWords,
  locale: string,
): { text: string; problem: boolean } {
  const problem = energySourceProblemLine(source, now, words, locale)
  if (problem) return { text: problem, problem: true }
  // A phone reads HomeWizard at home: whose, and when (APP-498).
  if (source.kind === 'homeWizard') {
    const copy = words.homeWizard
    if (source.lastSyncedAt === undefined) {
      return { text: copy.notReadYet, problem: false }
    }
    const when = formatEnergyMoment(source.lastSyncedAt, now, locale)
    return {
      text: source.lastReadBy
        ? fmt(copy.lastRead, { when, name: source.lastReadBy })
        : fmt(copy.lastReadNoName, { when }),
      problem: false,
    }
  }
  const stale = energyStaleStatistics(source)
  if (stale.length > 0) {
    const text = fmt(words.sources.problems.statisticStale, {
      statistics: stale.join(', '),
    })
    return {
      text:
        source.lastSyncedAt === undefined
          ? text
          : fmt(words.sources.problemLine, {
              problem: text,
              when: formatEnergyMoment(source.lastSyncedAt, now, locale),
            }),
      problem: true,
    }
  }
  const channels = plural(
    locale,
    source.channelCount,
    words.sources.countChannels,
  )
  if (source.status === 'syncing') {
    return { text: fmt(words.sources.syncing, { channels }), problem: false }
  }
  return {
    text:
      source.lastSyncedAt === undefined
        ? fmt(words.sources.connectedNotYet, { channels })
        : fmt(words.sources.connectedLine, {
            channels,
            when: formatEnergyMoment(source.lastSyncedAt, now, locale),
          }),
    problem: false,
  }
}

/** The typed meters' line: the most overdue one in words, else the latest. */
export function energyManualLine(
  readings: readonly {
    kind: EnergyChannelKind
    tariff?: EnergyTariff
    lastReadingAt: number | null
  }[],
  now: number,
  words: EnergyWords,
  locale: string,
): { text: string; problem: boolean } {
  if (readings.length === 0) {
    return { text: words.sources.manualNone, problem: false }
  }
  const oldest = [...readings].sort(
    (a, b) => (a.lastReadingAt ?? 0) - (b.lastReadingAt ?? 0),
  )[0] as (typeof readings)[number]
  const date = (at: number) =>
    formatEnergyDate(amsterdamDayOf(at), locale, 'dayMonth')
  if (energyReadingOverdue(oldest.lastReadingAt, now)) {
    const channel = energyChannelName(oldest, words)
    return {
      text:
        oldest.lastReadingAt === null
          ? fmt(words.sources.manualNever, { channel })
          : fmt(words.sources.manualOverdue, {
              channel,
              date: date(oldest.lastReadingAt),
            }),
      problem: true,
    }
  }
  const latest = Math.max(...readings.map((each) => each.lastReadingAt ?? 0))
  return {
    text: fmt(words.sources.manualLast, { date: date(latest) }),
    problem: false,
  }
}

/**
 * Home's second line for a source that is not typed readings: the problem in
 * words, or when it was last read.
 */
export function energyHomeSourceLine(
  source: EnergySourceState,
  now: number,
  words: EnergyWords,
  locale: string,
): string {
  const line = energySourceProblemLine(source, now, words, locale)
  if (line) {
    // Most problems already name the source; the label is not said twice.
    return line.includes(source.label)
      ? line
      : fmt(words.sources.homeProblem, { source: source.label, line })
  }
  if (source.status === 'syncing') {
    return fmt(words.sources.homeSyncing, { source: source.label })
  }
  return source.lastSyncedAt === undefined
    ? fmt(words.sources.homeNotYet, { source: source.label })
    : fmt(words.sources.homeConnected, {
        source: source.label,
        when: formatEnergyMoment(source.lastSyncedAt, now, locale),
      })
}

/**
 * The sources Home's summary names. Not typed meters once Home Assistant
 * measures them all, nor a Home Assistant an admin disconnected while the
 * Group types its meters again.
 */
export function energyHomeSources<
  S extends Pick<EnergySourceState, 'kind' | 'status' | 'lastError'>,
>(sources: readonly S[], typedMeters: number): S[] {
  const gone = (source: S) =>
    source.status === 'needsReconnect' && source.lastError === 'disconnected'
  const connected = sources.some(
    (each) => each.kind !== 'manual' && !gone(each),
  )
  return sources.filter((each) =>
    each.kind === 'manual'
      ? typedMeters > 0 || !connected
      : !gone(each) || typedMeters === 0,
  )
}

/** Whether any source Home names needs attention. */
export function energyHomeHasProblem(
  sources: readonly Pick<EnergySourceState, 'status'>[],
): boolean {
  return sources.some(
    (each) => each.status === 'error' || each.status === 'needsReconnect',
  )
}

/**
 * A row of the channels list (`energyChannelRows`), with the channel and asset
 * ids of the caller's type.
 */
export interface EnergyChannelRow<C extends string = string, A extends string = string> {
  key: string
  name: string
  sourceId: string
  stale: boolean
  /** Which of several channels of a kind it is: its sensor. */
  detail?: string
  /**
   * The Asset row (APP-1011): only when the site has more than one asset of
   * the kind this channel measures, so the reader says whose it is.
   */
  asset?: {
    channelId: C
    assetId: A | null
    options: { _id: A; name: string }[]
  }
}

/**
 * The channels list: a split meter's two counters on one row, and a
 * battery's two directions, each with the source it comes from. With more
 * than one asset of a kind, each channel of that kind has a row of its own
 * and says whose it is.
 */
export function energyChannelRows<
  C extends string = string,
  A extends string = string,
>(
  channels: readonly {
    _id?: C
    sourceId: string
    kind: EnergyChannelKind
    tariff?: EnergyTariff
    statisticId?: string
    assetId?: A
  }[],
  words: EnergyWords,
  /** Statistics whose sensor stopped reporting (`energyStaleStatistics`). */
  stale: readonly string[] = [],
  /** The site's solar panels and batteries. */
  assets: readonly { _id: A; kind: EnergyAssetKind; name: string }[] = [],
): EnergyChannelRow<C, A>[] {
  const rows: EnergyChannelRow<C, A>[] = []
  const isStale = (each: (typeof channels)[number]) =>
    each.statisticId !== undefined && stale.includes(each.statisticId)
  const of = (sourceId: string, kind: EnergyChannelKind) =>
    channels.filter((each) => each.sourceId === sourceId && each.kind === kind)
  const optionsOf = (kind: EnergyChannelKind) => {
    const assetKind = ENERGY_ASSET_KIND_OF[kind]
    const own = assets.filter((each) => each.kind === assetKind)
    return own.length > 1
      ? own.map(({ _id, name }) => ({ _id, name }))
      : null
  }
  const sourceIds = [...new Set(channels.map((each) => each.sourceId))]
  for (const kind of ENERGY_CHANNEL_ORDER) {
    const options = optionsOf(kind)
    for (const sourceId of sourceIds) {
      const own = of(sourceId, kind)
      if (own.length === 0) continue
      if (options) {
        for (const channel of own) {
          rows.push({
            key: channel._id ?? `${sourceId}:${kind}:${channel.statisticId}`,
            sourceId,
            stale: isStale(channel),
            name: energyChannelName(channel, words),
            ...(own.length > 1 && channel.statisticId
              ? { detail: channel.statisticId }
              : {}),
            ...(channel._id
              ? {
                  asset: {
                    channelId: channel._id,
                    assetId: options.some((each) => each._id === channel.assetId)
                      ? (channel.assetId ?? null)
                      : null,
                    options,
                  },
                }
              : {}),
          })
        }
        continue
      }
      const battery = of(sourceId, 'batteryCharge').length > 0
      if (kind === 'batteryDischarge' && battery) continue
      const both =
        kind === 'batteryCharge' && of(sourceId, 'batteryDischarge').length > 0
      const split = new Set(own.map((each) => each.tariff)).size === 2
      const first = own[0] as (typeof own)[number]
      const merged = both ? [...own, ...of(sourceId, 'batteryDischarge')] : own
      rows.push({
        key: `${sourceId}:${kind}`,
        sourceId,
        stale: merged.some(isStale),
        name: both
          ? words.sources.battery
          : split
            ? fmt(words.sources.tariffs, {
                name: energyChannelName({ kind }, words),
              })
            : energyChannelName(first, words),
      })
    }
  }
  return rows
}

// What touching a bar says (APP-1314).
export * from './energyCalloutPresent'

// -- Prices (APP-493) --------------------------------------------------------------
export * from './energyPricePresent'

// -- Solar and battery (APP-496) ----------------------------------------------------
export * from './energySolarPresent'

// Verbruik's charts (APP-1313).
export * from './energyUsageCompare'
export * from './energyUsagePresent'

/** What removing an address deletes, as `energy.removal` counts it (APP-579). */
export interface EnergyRemoval {
  name: string
  sources: string[]
  channels: number
  hours: { count: number; more: boolean }
  readings: { count: number; more: boolean }
  contracts: number
  priceFeed: boolean
  solar: number
  batteries: number
}

/**
 * The confirmation's list of what goes with the address (APP-579): one line
 * per kind of data it has, in the design's order, and none for what it has
 * not. Counts read in the reader's language ("41.280").
 */
export function energyRemovalLines(
  removal: EnergyRemoval,
  words: EnergyWords,
  locale: string,
): string[] {
  const copy = words.address
  const count = (
    value: number,
    forms: { one: string; other: string },
  ): string =>
    fmt(value === 1 ? forms.one : forms.other, {
      count: formatEnergyNumber(value, locale, 0),
    })
  const capped = (
    figure: { count: number; more: boolean },
    forms: { one: string; other: string },
    more: string,
  ) =>
    figure.more
      ? fmt(more, { count: formatEnergyNumber(figure.count, locale, 0) })
      : count(figure.count, forms)
  const lines: string[] = []
  if (removal.sources.length > 0) {
    lines.push(
      fmt(count(removal.sources.length, copy.sources), {
        names: removal.sources.join(', '),
      }),
    )
  }
  if (removal.channels > 0) {
    lines.push(
      fmt(copy.channelsWith, {
        channels: count(removal.channels, copy.channels),
        hours: capped(removal.hours, copy.hours, copy.hoursMore),
        readings: capped(removal.readings, copy.readings, copy.readingsMore),
      }),
    )
  }
  if (removal.contracts > 0) {
    const contracts = count(removal.contracts, copy.contracts)
    lines.push(
      removal.priceFeed ? fmt(copy.contractsAndFeed, { contracts }) : contracts,
    )
  } else if (removal.priceFeed) {
    lines.push(copy.feedOnly)
  }
  if (removal.solar > 0 && removal.batteries > 0) {
    lines.push(copy.solarAndBattery)
  } else if (removal.solar > 0) {
    lines.push(copy.solarOnly)
  } else if (removal.batteries > 0) {
    lines.push(copy.batteryOnly)
  }
  return lines
}

export type SupplierPick = { name: string; date: string } & (
  | { rates: import('./energySuppliers').SupplierRates }
  | { coefficient: number }
)

export function supplierDraft(pick: SupplierPick | null, locale: string) {
  const rates = pick && 'rates' in pick ? pick.rates : null
  return {
    supplierName: pick?.name ?? '',
    ...(rates ? { vat: '21' } : {}),
    importMarkup: rates ? formatEnergyNumber(rates.markup, locale, 5) : '',
    energyTax: rates ? formatEnergyNumber(rates.tax, locale, 5) : '',
  }
}

export function supplierNote(
  pick: SupplierPick | null,
  words: EnergyWords,
  locale: string,
) {
  const copy = words.supplierPicker
  if (!pick) return copy.manual
  if ('coefficient' in pick)
    return fmt(copy.multiplier, {
      name: pick.name,
      factor: new Intl.NumberFormat(locale, { maximumFractionDigits: 10 }).format(
        pick.coefficient,
      ),
    })
  return fmt(copy.source, {
    name: pick.name,
    date: formatEnergyDate(pick.date, locale, 'dayMonthYear'),
    markup: formatEnergyNumber(pick.rates.publishedMarkup, locale, 5),
    tax: formatEnergyNumber(pick.rates.publishedTax, locale, 5),
  })
}
