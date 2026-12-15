/**
 * Energy usage and costs per day, computed from readings and hourly intervals
 * (APP-494). No rollup table: a month reads its own rows, which stays well
 * inside a query's limits (a site with seven hourly channels reads about
 * 5,200 intervals and 3,000 quarter-hour prices a month). A year is twelve
 * month queries, so no single query ever reads a whole year of hours.
 *
 * A channel of a manual source counts from its readings, spread over days
 * and marked estimated; any other channel counts from its intervals. A typed
 * meter adds nothing between the first and the last hour hourly channels measured
 * of the same thing: hours missed in between are in the next one they have.
 */
import { addDays } from '@gather/core/civil-date'
import {
  addEnergyCosts,
  amsterdamDayHours,
  amsterdamDayOf,
  amsterdamDayStart,
  DEFAULT_ENERGY_PRICE_PROVIDER,
  type EnergyAssetKwh,
  type EnergyByTariff,
  type EnergyContractTerms,
  type EnergyCost,
  type EnergyDayUse,
  type EnergyElectricityPrice,
  type EnergySolarDay,
  type EnergySolarHour,
  energyAssetShares,
  energyContractOn,
  energyDayCost,
  energyDayFixedCost,
  energyExportFee,
  energyExportTerms,
  energyHourImportPrice,
  energyNetMetering,
  energySolarDay,
  HOMEWIZARD_SPREAD_HOURS,
  netMeteringOn,
  parseHomeWizardRef,
  primaryEnergySite,
  spreadReadingsOverDays,
} from '@gather/core/energy'
import { v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { channelOffAt, channelOnWithin } from './energyOffPeriods'
import { accountPrices, firstAccountPrice, marketPrices, priceFeedsOf } from './energyPriceRows'

const HOUR_MS = 3_600_000

export const energyCostValidator = v.object({
  importCents: v.number(),
  exportCents: v.number(),
  gasCents: v.number(),
  fixedCents: v.number(),
  creditCents: v.number(),
  totalCents: v.number(),
})

export const energyCostStatusValidator = v.union(
  v.literal('ok'),
  v.literal('noData'),
  v.literal('noContract'),
  v.literal('noPrices'),
)
export type EnergyCostStatus = 'ok' | 'noData' | 'noContract' | 'noPrices'

export const energyDayValidator = v.object({
  day: v.string(),
  /** Whether any meter reported, gas or a battery's charge level included. */
  hasData: v.boolean(),
  /**
   * Whether the day has a figure of its own for what the home used (APP-1513):
   * its grid import is known for some of its hours, and no gap over midnight
   * touches it. `hasData` is also true when only the sun, a battery or gas
   * reported, which says nothing about the use.
   */
  usageMeasured: v.boolean(),
  /**
   * Whether `consumptionKwh` counts in a week's or month's total: also a day
   * a gap over midnight touches, whose use another day's catch-up row holds.
   */
  usageCounted: v.boolean(),
  estimated: v.boolean(),
  importKwh: v.number(),
  exportKwh: v.number(),
  solarKwh: v.union(v.number(), v.null()),
  gasM3: v.union(v.number(), v.null()),
  batteryChargeKwh: v.union(v.number(), v.null()),
  batteryDischargeKwh: v.union(v.number(), v.null()),
  /**
   * What the day adds to a total: the hours whose import is known, from a row
   * of their own, a later catch-up row or typed readings. What the sun or a
   * battery reported after the grid meter's last row, or before its first,
   * is left out: no row holds that import. Missed hours whose catch-up row is
   * on a later day of the month count on that day instead (`gridUsage`). 0
   * when `usageCounted` is false.
   */
  consumptionKwh: v.number(),
  /**
   * The site has solar and the day sent power back, but no solar channel
   * measured any of it: `consumptionKwh` is then the grid import alone,
   * without the solar power the home used itself (APP-1439).
   */
  solarUnmeasured: v.boolean(),
  /**
   * With net metering when the day's contract has it, else as below. Only the
   * fixed costs and tax credit when `costStatus` is not `ok`.
   */
  cost: v.union(energyCostValidator, v.null()),
  /** Always without net metering: what the day costs from 2027. */
  costWithoutNet: v.union(energyCostValidator, v.null()),
  costStatus: energyCostStatusValidator,
})
export type EnergyDay = typeof energyDayValidator.type

export const energyHourValidator = v.object({
  hourStart: v.number(),
  hasData: v.boolean(),
  /** Whether the hour's grid import has a row of its own (APP-1513). */
  usageMeasured: v.boolean(),
  /**
   * Whether the hour counts in its day's total: also an hour a later catch-up
   * row or typed readings hold the import of, which has no figure of its own.
   */
  usageCounted: v.boolean(),
  importKwh: v.number(),
  exportKwh: v.number(),
  solarKwh: v.union(v.number(), v.null()),
  batteryChargeKwh: v.union(v.number(), v.null()),
  batteryDischargeKwh: v.union(v.number(), v.null()),
  /** What the home used that hour, by the same rule as a day's. */
  consumptionKwh: v.number(),
  /** Average state of charge in that hour, in percent. */
  socPercent: v.union(v.number(), v.null()),
  /** Gas that hour, only from an hourly gas channel (APP-1313). */
  gasM3: v.union(v.number(), v.null()),
  /**
   * What the hour's grid import cost and its export earned (negative), at
   * that hour's price and the day's contract, before net metering; null
   * without a contract or a price (APP-1313).
   */
  importCents: v.union(v.number(), v.null()),
  exportCents: v.union(v.number(), v.null()),
  /** What a kWh from the grid cost that hour, all-in. */
  importEurPerKwh: v.union(v.number(), v.null()),
})
export type EnergyHour = typeof energyHourValidator.type

export const energyChannelsPresentValidator = v.object({
  gridImport: v.boolean(),
  gridExport: v.boolean(),
  solar: v.boolean(),
  gas: v.boolean(),
  battery: v.boolean(),
  batterySoc: v.boolean(),
})

type ChannelWithSource = {
  channel: Doc<'energyChannels'>
  manual: boolean
}

/**
 * A site's channels, each with whether its source is typed readings.
 *
 * Reads only the manual source: every hourly sync patches the Home Assistant
 * one, and reading it would re-run every open month, payback's past months
 * included, each hour (APP-921).
 */
export async function siteChannels(
  ctx: QueryCtx,
  siteId: Id<'energySites'>,
): Promise<ChannelWithSource[]> {
  const [channels, manual] = await Promise.all([
    ctx.db
      .query('energyChannels')
      .withIndex('by_site', (q) => q.eq('siteId', siteId))
      .collect(),
    ctx.db
      .query('energySources')
      .withIndex('by_site_kind', (q) =>
        q.eq('siteId', siteId).eq('kind', 'manual'),
      )
      .collect(),
  ])
  const manualSources = new Set(manual.map((source) => source._id))
  return channels.map((channel) => ({
    channel,
    manual: manualSources.has(channel.sourceId),
  }))
}

export function channelsPresent(channels: readonly ChannelWithSource[]) {
  const has = (kind: Doc<'energyChannels'>['kind']) =>
    channels.some((each) => each.channel.kind === kind)
  return {
    gridImport: has('gridImport'),
    gridExport: has('gridExport'),
    solar: has('solar'),
    gas: has('gas'),
    battery: has('batteryCharge') || has('batteryDischarge'),
    batterySoc: has('batterySoc'),
  }
}

/** Whether any channel has hourly data: a source other than typed readings. */
export function hasHourlySource(channels: readonly ChannelWithSource[]) {
  return channels.some((each) => !each.manual)
}

type Bucket = {
  hasData: boolean
  estimated: boolean
  /** Only grid import and export: whether hourly pricing can be trusted. */
  electricityEstimated: boolean
  importKwh: EnergyByTariff
  exportKwh: EnergyByTariff
  solar: number | null
  gas: number | null
  charge: number | null
  discharge: number | null
  /** Per hour: whether the grid's import and export were measured at all. */
  importMeasured: boolean
  exportMeasured: boolean
  socSum: number
  socCount: number
}

function emptyBucket(): Bucket {
  return {
    hasData: false,
    estimated: false,
    electricityEstimated: false,
    importKwh: { t1: 0, t2: 0, single: 0 },
    exportKwh: { t1: 0, t2: 0, single: 0 },
    solar: null,
    gas: null,
    charge: null,
    discharge: null,
    importMeasured: false,
    exportMeasured: false,
    socSum: 0,
    socCount: 0,
  }
}

function addTo(
  bucket: Bucket,
  channel: Doc<'energyChannels'>,
  amount: number,
  estimated: boolean,
) {
  bucket.hasData = true
  if (estimated) bucket.estimated = true
  if (
    estimated &&
    (channel.kind === 'gridImport' || channel.kind === 'gridExport')
  ) {
    bucket.electricityEstimated = true
  }
  const tariff = channel.tariff ?? 'single'
  switch (channel.kind) {
    case 'gridImport':
      bucket.importKwh[tariff] += amount
      bucket.importMeasured = true
      break
    case 'gridExport':
      bucket.exportKwh[tariff] += amount
      bucket.exportMeasured = true
      break
    case 'solar':
      bucket.solar = (bucket.solar ?? 0) + amount
      break
    case 'gas':
      bucket.gas = (bucket.gas ?? 0) + amount
      break
    case 'batteryCharge':
      bucket.charge = (bucket.charge ?? 0) + amount
      break
    case 'batteryDischarge':
      bucket.discharge = (bucket.discharge ?? 0) + amount
      break
    case 'batterySoc':
      bucket.socSum += amount
      bucket.socCount += 1
      break
  }
}

/**
 * Whether a bucket holds an amount of electricity: what a site without a grid
 * meter has a use from. A battery's state of charge alone is a level, not
 * use, and gas is no electricity: a month with gas alone has no use, not 0.
 */
function hasAmount(bucket: Bucket) {
  return (
    bucket.exportMeasured ||
    bucket.importMeasured ||
    bucket.solar !== null ||
    bucket.charge !== null ||
    bucket.discharge !== null
  )
}

function sum(tariffs: EnergyByTariff) {
  return tariffs.t1 + tariffs.t2 + tariffs.single
}

/**
 * What the home used: the grid import, and with solar what the roof made
 * and the battery gave, less what went back and into the battery. On a day
 * solar was not measured (`solarUnmeasured`) only the grid import is known:
 * the full rule would subtract the export and read negative (APP-1439).
 */
function consumption(bucket: Bucket, hasSolar: boolean, solarUnmeasured: boolean) {
  const importKwh = sum(bucket.importKwh)
  if (!hasSolar || solarUnmeasured) return importKwh
  return (
    importKwh -
    sum(bucket.exportKwh) +
    (bucket.solar ?? 0) +
    (bucket.discharge ?? 0) -
    (bucket.charge ?? 0)
  )
}

type PriceSlot = { start: number; eurPerUnit: number }

type SitePrices = {
  /** The prices over [from, to) of one day. */
  electricity: (from: number, to: number) => EnergyElectricityPrice
  gas: PriceSlot[]
}

const NO_PRICES: SitePrices = {
  electricity: () => ({ marketEurPerKwh: null }),
  gas: [],
}

/**
 * The prices a site is priced at in [start, end), whole days. Read only when a
 * dynamic contract needs them.
 *
 * A day with account prices is priced at those; every other day at the market
 * price of the feed's provider, and at EnergyZero's, the same auction, where
 * that has none. Account days stay account days when the feed is given
 * another provider later, so it rewrites no month. Export always earns the
 * market price: an account price holds tax. Gas is always EnergyZero's, for
 * the contract to price.
 */
async function loadPrices(
  ctx: QueryCtx,
  siteId: Id<'energySites'>,
  days: readonly string[],
  start: number,
  end: number,
): Promise<SitePrices> {
  const feeds = await priceFeedsOf(ctx, siteId)
  const feed = feeds[0]
  const account = (
    await Promise.all(
      feeds.map((each) => accountPrices(ctx, each._id, start, end)),
    )
  ).flat()
  const firstAccount =
    feed?.scope === 'account' ? await firstAccountPrice(ctx, feed._id) : null

  const own =
    feed?.provider === 'entsoe'
      ? await marketPrices(ctx, 'entsoe', 'electricity', start, end)
      : []
  const bounds = days.map((day) => ({
    from: amsterdamDayStart(day),
    to: amsterdamDayStart(addDays(day, 1)),
  }))
  const within = (slots: readonly PriceSlot[], at: { from: number; to: number }) =>
    slots.some((slot) => slot.start >= at.from && slot.start < at.to)
  // Only the days the feed's own provider leaves open, so the two together
  // are never more than one price for each quarter (`MAX_CHANNELS`).
  const fallback = await Promise.all(
    bounds
      .filter((day) => !within(own, day))
      .map((day) =>
        marketPrices(
          ctx,
          DEFAULT_ENERGY_PRICE_PROVIDER,
          'electricity',
          day.from,
          day.to,
        ),
      ),
  )
  const market: PriceSlot[] = [...own, ...fallback.flat()]
  const allInDays = new Set(
    bounds
      .filter(
        (day) =>
          within(account, day) ||
          (firstAccount !== null && firstAccount.start <= day.from),
      )
      .map((day) => day.from),
  )
  return {
    electricity: (from, to) => {
      const marketEurPerKwh = average(market, from, to)
      const day = bounds.find((each) => from >= each.from && from < each.to)
      return day && allInDays.has(day.from)
        ? { marketEurPerKwh, allInEurPerKwh: average(account, from, to) }
        : { marketEurPerKwh }
    },
    gas: await marketPrices(ctx, DEFAULT_ENERGY_PRICE_PROVIDER, 'gas', start, end),
  }
}

function average(slots: readonly PriceSlot[], from: number, to: number) {
  let total = 0
  let count = 0
  for (const slot of slots) {
    if (slot.start < from || slot.start >= to) continue
    total += slot.eurPerUnit
    count += 1
  }
  return count === 0 ? null : total / count
}

/**
 * The time an hourly channel measured, from its first stored hour to its last.
 * Home Assistant adds the hours it missed to the next one it has, so time
 * without rows in between is counted too (APP-495).
 *
 * Known limit (APP-726), accepted rather than detected: the whole span is
 * measured, so typed readings inside an outage are never counted, even when
 * Home Assistant truly lost those hours (a recorder reset) and no catch-up
 * row holds them. Telling the two apart needs a signal the stored data does
 * not carry: a row holds only `hourStart`, `amount` and `estimated`, and a
 * catch-up row is not marked, so nothing says it is one.
 * - Row size against the typed stretch across the gap fails both ways. A
 *   catch-up row after a quiet outage is as small as one ordinary hour, and
 *   one after a busy outage is as large as a heavy hour; typed readings are
 *   sparse and rarely start or end on the gap's edges.
 * - A counter reset is not visible: Home Assistant imports a sum, and the
 *   rows hold the hour's difference, not the counter.
 * Any guess here risks counting an outage twice (the row and the typed
 * stretch) in the normal catch-up case, which is the worse error: a lost gap
 * under-counts what the typed readings could have shown, while a double
 * count invents usage in the common case. Revisit only if the import starts storing what makes a row a
 * catch-up (for example the number of hours it covers), which is a schema
 * change.
 */
export async function measuredSpan(
  ctx: QueryCtx,
  channelId: Id<'energyChannels'>,
  /**
   * The end of the range asked about. The span is then exact before it and
   * only reaches past it: the newest hour is never read, so each new one
   * leaves a past month be (APP-921).
   */
  until?: number,
) {
  const hours = () =>
    ctx.db
      .query('energyIntervals')
      .withIndex('by_channel_hour', (q) => q.eq('channelId', channelId))
  const first = await hours().order('asc').first()
  if (!first) return null
  if (until === undefined) {
    const last = await hours().order('desc').first()
    return { from: first.hourStart, to: (last ?? first).hourStart + HOUR_MS }
  }
  const [before, after] = await Promise.all([
    ctx.db
      .query('energyIntervals')
      .withIndex('by_channel_hour', (q) =>
        q.eq('channelId', channelId).lt('hourStart', until),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('energyIntervals')
      .withIndex('by_channel_hour', (q) =>
        q.eq('channelId', channelId).gte('hourStart', until),
      )
      .first(),
  ])
  return {
    from: first.hourStart,
    to: (after ?? before ?? first).hourStart + HOUR_MS,
  }
}

type Span = { from: number; to: number }

/** Parts of a reading interval outside the union of the supplied spans. */
function uncovered(span: Span, covered: readonly Span[]): Span[] {
  const gaps: Span[] = []
  let from = span.from
  for (const part of [...covered].sort((a, b) => a.from - b.from)) {
    if (part.from >= span.to) break
    if (part.to <= from || part.from >= part.to) continue
    if (part.from > from) gaps.push({ from, to: part.from })
    from = Math.max(from, part.to)
  }
  if (from < span.to) gaps.push({ from, to: span.to })
  return gaps
}

/** The share of `day` inside any of `spans`. */
function shareWithin(spans: readonly Span[], day: Span) {
  let covered = 0
  let until = day.from
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const from = Math.max(span.from, until)
    const to = Math.min(span.to, day.to)
    if (to <= from) continue
    covered += to - from
    until = to
  }
  return covered / (day.to - day.from)
}

/**
 * Whether an hour of `channel` is counted by another hourly one as well: a
 * total's by its two tariffs together, one tariff's by a total without both,
 * and a subsumed channel's by the one that took over its sensor (APP-722).
 *
 * Two sources that measure the same kind in the same hour (Home Assistant
 * beside Enelogic or HomeWizard) count it once, from one source (APP-727):
 * - The first source that has the whole hour counts it: a total, or both
 *   tariffs. Sources rank by when their first channel of that kind was
 *   added, retired ones included so every range ranks alike, so the one
 *   that measured it first stays in charge; a source
 *   added later fills only the hours that one does not have, such as
 *   Enelogic's history from before Home Assistant was connected.
 * - Without a whole hour anywhere, each tariff counts from the first source
 *   that has it.
 * Within the source that counts, the rules above still apply.
 *
 * Known limit, as for APP-725: a source that missed hours adds them to the
 * next hour it has, so the hours another source filled in meanwhile count
 * again in that catch-up row. It is at most one outage's use, only where two
 * sources measure the same thing, and the rows give no way to split it.
 */
function countedTwice(
  hourly: readonly {
    channel: Doc<'energyChannels'>
    intervals: readonly Doc<'energyIntervals'>[]
  }[],
  /** Every hourly channel of the site, retired ones too: they set the rank. */
  connected: readonly Doc<'energyChannels'>[],
) {
  type Kind = Doc<'energyChannels'>['kind']
  type Part = 't1' | 't2' | 'total'
  const key = (
    {
      sourceId,
      kind,
      tariff,
    }: Pick<Doc<'energyChannels'>, 'sourceId' | 'kind' | 'tariff'>,
    hourStart: number,
  ) => `${sourceId}:${kind}:${tariff ?? 'total'}:${hourStart}`
  const stored = new Set<string>()
  const ownHours = new Set<string>()
  // Per kind and hour, what each source has; per kind, when each source's
  // first channel of it was added.
  const parts = new Map<string, Map<Id<'energySources'>, Set<Part>>>()
  const added = new Map<Kind, Map<Id<'energySources'>, number>>()
  for (const channel of connected) {
    const since = added.get(channel.kind) ?? new Map()
    added.set(channel.kind, since)
    since.set(
      channel.sourceId,
      Math.min(
        since.get(channel.sourceId) ?? Number.POSITIVE_INFINITY,
        channel._creationTime,
      ),
    )
  }
  for (const { channel, intervals } of hourly) {
    for (const each of intervals) {
      stored.add(key(channel, each.hourStart))
      ownHours.add(`${channel._id}:${each.hourStart}`)
      const at = `${channel.kind}:${each.hourStart}`
      const bySource = parts.get(at) ?? new Map<Id<'energySources'>, Set<Part>>()
      parts.set(at, bySource)
      const has = bySource.get(channel.sourceId) ?? new Set<Part>()
      bySource.set(channel.sourceId, has)
      has.add(channel.tariff ?? 'total')
    }
  }
  const ranked = new Map(
    [...added].map(([kind, since]) => [
      kind,
      [...since]
        .sort(([a, at], [b, bt]) => at - bt || a.localeCompare(b))
        .map(([sourceId]) => sourceId),
    ]),
  )
  /** The source that counts `channel`'s kind and tariff in this hour. */
  const counting = (channel: Doc<'energyChannels'>, hourStart: number) => {
    const bySource = parts.get(`${channel.kind}:${hourStart}`)
    if (!bySource || bySource.size < 2) return channel.sourceId
    const order = ranked.get(channel.kind) ?? []
    const whole = order.find((sourceId) => {
      const has = bySource.get(sourceId)
      return has?.has('total') || (has?.has('t1') && has.has('t2'))
    })
    return (
      whole ??
      order.find((sourceId) =>
        bySource.get(sourceId)?.has(channel.tariff ?? 'total'),
      )
    )
  }
  return (channel: Doc<'energyChannels'>, hourStart: number) => {
    const { tariff, subsumedBy } = channel
    if (counting(channel, hourStart) !== channel.sourceId) return true
    if (
      subsumedBy &&
      hourStart >= subsumedBy.from &&
      ownHours.has(`${subsumedBy.channelId}:${hourStart}`)
    ) {
      return true
    }
    const has = (of: 't1' | 't2' | undefined) =>
      stored.has(key({ ...channel, tariff: of }, hourStart))
    const pair = has('t1') && has('t2')
    return tariff ? has(undefined) && !pair : pair
  }
}

/** A site's contracts, oldest first. */
export async function siteContracts(
  ctx: QueryCtx,
  siteId: Id<'energySites'>,
) {
  return ctx.db
    .query('energyContracts')
    .withIndex('by_site_validFrom', (q) => q.eq('siteId', siteId))
    .collect()
}

/** A site's solar panels and batteries, oldest first. */
export async function siteAssets(ctx: QueryCtx, siteId: Id<'energySites'>) {
  return ctx.db
    .query('energyAssets')
    .withIndex('by_site', (q) => q.eq('siteId', siteId))
    .collect()
}

export interface EnergyRange {
  days: EnergyDay[]
  /** Per hour, only when asked for and only from hourly sources. */
  hours: EnergyHour[]
  contracts: Doc<'energyContracts'>[]
  /** Each day's measured hours with their price, only with `solar`. */
  solarDays: EnergySolarDay[]
  /**
   * Per day, only with `solar`: what sending back earned in cents (negative),
   * net metering included, priced from electricity alone. A day whose gas has
   * no price yet still has it; null when its electricity has none (APP-920).
   */
  exportCents: (number | null)[]
  /** Per day, only with `solar`: what each asset's own channels measured. */
  assetKwh: EnergyAssetKwh[][]
}

/**
 * Usage and costs for each of `days` (consecutive, in order). With
 * `hourly`, also each hour of the range from hourly sources; with `solar`,
 * each day's solar and battery figures from the same hours (APP-496). Net metering is
 * over the days given, so a day's share takes its whole month.
 */
export async function computeEnergyRange(
  ctx: QueryCtx,
  site: Doc<'energySites'>,
  channels: readonly ChannelWithSource[],
  days: readonly string[],
  options: { hourly?: boolean; solar?: boolean } = {},
): Promise<EnergyRange> {
  const first = days[0]
  const last = days[days.length - 1]
  if (!first || !last) {
    return {
      days: [],
      hours: [],
      contracts: [],
      solarDays: [],
      exportCents: [],
      assetKwh: [],
    }
  }
  const start = amsterdamDayStart(first)
  const end = amsterdamDayStart(addDays(last, 1))
  const hasSolar = channels.some((each) => each.channel.kind === 'solar')

  const dayBuckets = new Map(days.map((day) => [day, emptyBucket()]))
  // Hourly sources are bucketed per hour too, so a dynamic contract prices
  // them hour by hour in a month just as in a day.
  const hourBuckets = new Map<number, Bucket>()
  if (channels.some((each) => !each.manual)) {
    for (let at = start; at < end; at += HOUR_MS) {
      hourBuckets.set(at, emptyBucket())
    }
  }

  // What hourly sources measured decides what may still be added from typed
  // readings and from counters that overlap (APP-495).
  // A retired channel gets no hours after it retired, so one that did before
  // the range has nothing in it and is not read at all (APP-724).
  const hourly = await Promise.all(
    channels
      .filter(
        ({ manual, channel }) =>
          !manual &&
          (channel.retiredAt === undefined || channel.retiredAt > start),
      )
      .map(async ({ channel }) => {
        const rows = await ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) =>
            q
              .eq('channelId', channel._id)
              .gte('hourStart', start)
              .lt('hourStart', end),
          )
          .collect()
        return {
          channel,
          // An hour while it was switched off is left out (APP-1009).
          intervals: rows.filter((each) => !channelOffAt(channel, each.hourStart)),
          /** Hours it has a row for that is left out, being switched off. */
          off: rows.flatMap((each) =>
            channelOffAt(channel, each.hourStart) ? [each.hourStart] : [],
          ),
        }
      }),
  )
  const spans: ({ channel: Doc<'energyChannels'> } & Span)[] = []
  if (channels.some((each) => each.manual)) {
    await Promise.all(
      hourly.map(async ({ channel }) => {
        const span = await measuredSpan(ctx, channel._id, end)
        // A stretch it was switched off leaves typed readings be (APP-1009).
        if (span) {
          for (const on of channelOnWithin(channel, span)) {
            spans.push({ channel, ...on })
          }
        }
      }),
    )
  }
  // Typed meters of every tariff: when they were read, and the hours measured.
  const typedTotals: (Span & {
    kind: Doc<'energyChannels'>['kind']
    whole: Span[]
  })[] = []
  // A tariff row just beyond the query can also be superseded by a
  // typed total. Keep the same hourly coverage used for rows inside it.
  const typedGrid: { id: Id<'energyChannels'>; whole: Span[] }[] = []
  // What typed readings added to each day, over which part of it (APP-1513).
  const typedParts: {
    day: string
    channel: Doc<'energyChannels'>
    amount: number
    span: Span
    /** Where hours count instead. */
    whole: Span[]
  }[] = []
  for (const { channel, manual } of channels) {
    if (!manual || channel.kind === 'batterySoc') continue
    const [before, inside, after] = await Promise.all([
      ctx.db
        .query('energyReadings')
        .withIndex('by_channel_at', (q) =>
          q.eq('channelId', channel._id).lt('at', start),
        )
        .order('desc')
        .first(),
      ctx.db
        .query('energyReadings')
        .withIndex('by_channel_at', (q) =>
          q.eq('channelId', channel._id).gte('at', start).lt('at', end),
        )
        .collect(),
      ctx.db
        .query('energyReadings')
        .withIndex('by_channel_at', (q) =>
          q.eq('channelId', channel._id).gte('at', end),
        )
        .first(),
    ])
    const readings = [
      ...(before ? [before] : []),
      ...inside,
      ...(after ? [after] : []),
    ]
    const same = spans.filter((each) => each.channel.kind === channel.kind)
    const of = (tariff: 't1' | 't2') =>
      same.filter((each) => each.channel.tariff === tariff)
    // Where hours count all this meter counts: a total, its own tariff, or
    // for a meter of every tariff both of them.
    const whole: Span[] = same.filter(
      (each) => !each.channel.tariff || each.channel.tariff === channel.tariff,
    )
    if (!channel.tariff) {
      for (const t1 of of('t1')) {
        for (const t2 of of('t2')) {
          whole.push({
            from: Math.max(t1.from, t2.from),
            to: Math.min(t1.to, t2.to),
          })
        }
      }
    }
    if (!channel.tariff && channel.kind === 'gridImport' && after) {
      typedGrid.push({ id: channel._id, whole })
    }
    // Each stretch between two readings loses the part hours count already.
    // A stretch where the count goes down (a replaced meter) counts nothing.
    for (const [index, reading] of readings.entries()) {
      const next = readings[index + 1]
      if (!next || next.value < reading.value) continue
      if (!channel.tariff) {
        typedTotals.push({
          kind: channel.kind,
          from: reading.at,
          to: next.at,
          whole,
        })
      }
      const spread = spreadReadingsOverDays([reading, next], days)
      for (const [dayIndex, amount] of spread.entries()) {
        const day = days[dayIndex] as string
        const bucket = dayBuckets.get(day)
        if (amount === null || !bucket) continue
        const span = {
          from: Math.max(reading.at, amsterdamDayStart(day)),
          to: Math.min(next.at, amsterdamDayStart(addDays(day, 1))),
        }
        const share = shareWithin(whole, span)
        if (share >= 1) continue
        addTo(bucket, channel, amount * (1 - share), true)
        typedParts.push({
          day,
          channel,
          amount,
          span,
          whole,
        })
      }
    }
  }

  const twice = countedTwice(
    hourly,
    channels.filter((each) => !each.manual).map((each) => each.channel),
  )
  // What each solar and battery channel adds to a day, for payback (APP-1011).
  const channelDays = new Map(
    days.map((day) => [day, new Map<Id<'energyChannels'>, number>()]),
  )
  for (const { channel, intervals } of hourly) {
    for (const interval of intervals) {
      const at = interval.hourStart
      if (twice(channel, at)) continue
      // State of charge is a level, not an amount: a day's figure is the
      // average of its hours, so it is only kept per hour.
      const dayBucket = dayBuckets.get(amsterdamDayOf(at))
      // One tariff alone is already in what a typed meter of both counted.
      //
      // Known limit (APP-725), accepted rather than pro-rated: this decides
      // per whole hour, and Home Assistant keeps only each hour's sum.
      // - A typed reading in the middle of a T1 hour is off by up to that
      //   hour's T1: the hour is dropped when it starts inside a typed
      //   stretch, counted when it starts before one, so the part of it
      //   on the wrong side of the reading is counted twice or not at all.
      // - A catch-up row (the hours Home Assistant missed, added to the next
      //   hour it has) after the last typed reading counts once more than it
      //   should, by at most the T1 of the outage hours before that reading,
      //   which the typed stretches counted already. The row holds one sum
      //   for the whole outage, so no split can be read back from it.
      // Both errors are at most one outage's or one hour's T1, only where a
      // site has a typed total beside a lone T1 counter, and the next typed
      // reading after the outage settles the days it covers. A pro-rating
      // guess would need an assumed hourly shape and a second pass over the
      // readings, to fix a small error that stays bounded; so it is left.
      const typed =
        channel.tariff !== undefined &&
        typedTotals.some(
          (each) =>
            each.kind === channel.kind &&
            each.from <= at &&
            at < each.to &&
            !each.whole.some((span) => span.from <= at && at < span.to),
        )
      if (dayBucket && channel.kind !== 'batterySoc' && !typed) {
        addTo(dayBucket, channel, interval.amount, interval.estimated)
        if (channel.kind === 'solar' || channel.kind === 'batteryDischarge') {
          const own = channelDays.get(amsterdamDayOf(at))
          own?.set(channel._id, (own.get(channel._id) ?? 0) + interval.amount)
        }
      }
      const hourBucket = hourBuckets.get(at)
      if (hourBucket && !typed) {
        addTo(hourBucket, channel, interval.amount, interval.estimated)
      }
    }
  }

  const contracts = await siteContracts(ctx, site._id)
  const needsPrices = days.some(
    (day) => energyContractOn(contracts, day)?.kind === 'dynamic',
  )
  const prices = needsPrices
    ? await loadPrices(ctx, site._id, days, start, end)
    : NO_PRICES

  const hourlyChannels = channels.some(
    (each) => !each.manual && each.channel.kind === 'gridImport',
  )

  // When solar was measured, to tell a day before it from one with solar
  // (APP-1439). An hour without a solar row inside these is a dark hour, not
  // an unknown one, so this goes by the spans, never by a missing figure.
  const hourlySolar = channels.filter(
    (each) => each.channel.kind === 'solar' && !each.manual,
  )
  const hourlySolarSpans =
    hasSolar || options.solar ? await measuringSpans(ctx, hourlySolar) : []
  const solarMeasured = hasSolar
    ? [
        ...hourlySolarSpans,
        ...(await typedSpans(
          ctx,
          channels.filter((each) => each.channel.kind === 'solar' && each.manual),
        )),
      ]
    : []
  // A day solar measured in part, such as its first, counts as measured: a
  // history import starts grid and solar in the same hour, and that first
  // day is no day before solar.
  const solarUnmeasuredOn = (day: string, bucket: Bucket) =>
    hasSolar &&
    sum(bucket.exportKwh) > 0 &&
    shareWithin(solarMeasured, {
      from: amsterdamDayStart(day),
      to: amsterdamDayStart(addDays(day, 1)),
    }) === 0
  const gridOnlyDays = new Set(
    days.filter((day) => solarUnmeasuredOn(day, dayBuckets.get(day) ?? emptyBucket())),
  )
  // Apply the original day's solar coverage before excluding pending hours
  // or moving caught-up contributions to the day of the returning meter.
  const consumptionOn = (day: string, bucket: Bucket) =>
    consumption(bucket, hasSolar, gridOnlyDays.has(day))

  const zeroHours = await homeWizardZeroHours(ctx, hourly, start - HOUR_MS, end)
  const usage = await gridUsage(ctx, {
    channels,
    hourly,
    typedParts,
    typedGrid,
    zeroHours,
    hourBuckets,
    consumptionOn,
    start,
    end,
  })

  // Electricity alone, without gas, for what the roof sent back (APP-920).
  const electricity: (EnergyCost | null)[] = []
  const result: EnergyDay[] = days.map((day) => {
    const bucket = dayBuckets.get(day) ?? emptyBucket()
    const used = usage.day(day, bucket)
    const base = {
      day,
      hasData: bucket.hasData,
      usageMeasured: used.measured,
      // The day view and watch must explain a split even when the row
      // carrying all of this day's use is outside their one-day query.
      usageCounted: used.counted || (options.hourly === true && used.split),
      estimated: bucket.estimated,
      importKwh: sum(bucket.importKwh),
      exportKwh: sum(bucket.exportKwh),
      solarKwh: bucket.solar,
      gasM3: bucket.gas,
      batteryChargeKwh: bucket.charge,
      batteryDischargeKwh: bucket.discharge,
      consumptionKwh: used.kwh,
      solarUnmeasured: gridOnlyDays.has(day),
    }
    const contract = energyContractOn(contracts, day)
    // Fixed costs run on every day of a contract, also one without usage or
    // prices (APP-635); null when the contract has none.
    const fixed = contract ? energyDayFixedCost(day, contract) : null
    electricity.push(null)
    if (!bucket.hasData) {
      return {
        ...base,
        cost: fixed,
        costWithoutNet: fixed,
        costStatus: 'noData' as const,
      }
    }
    if (!contract) {
      return {
        ...base,
        cost: null,
        costWithoutNet: null,
        costStatus: 'noContract' as const,
      }
    }
    const dayStart = amsterdamDayStart(day)
    const dayEnd = amsterdamDayStart(addDays(day, 1))
    let hours: EnergyDayUse['hours']
    if (contract.kind === 'dynamic' && hourlyChannels && !bucket.electricityEstimated) {
      const pricedHours: NonNullable<EnergyDayUse['hours']>[number][] = []
      for (let at = dayStart; at < dayEnd; at += HOUR_MS) {
        const hour = hourBuckets.get(at)
        pricedHours.push({
          importKwh: hour ? sum(hour.importKwh) : 0,
          exportKwh: hour ? sum(hour.exportKwh) : 0,
          ...prices.electricity(at, at + HOUR_MS),
        })
      }
      hours = pricedHours
    }
    // Typed readings have no hours: such a day is priced at its average
    // market price.
    const use: EnergyDayUse = {
      day,
      importKwh: bucket.importKwh,
      exportKwh: bucket.exportKwh,
      gasM3: bucket.gas,
      hours,
      ...prices.electricity(dayStart, dayEnd),
      gasMarketEurPerM3: average(prices.gas, dayStart, dayEnd),
    }
    const priced = energyDayCost(use, contract as EnergyContractTerms)
    if (options.solar) {
      electricity[electricity.length - 1] =
        priced ??
        energyDayCost({ ...use, gasM3: null }, contract as EnergyContractTerms)
    }
    const costWithoutNet = priced ?? fixed
    return {
      ...base,
      // Net metering is applied to the whole month below.
      cost: costWithoutNet,
      costWithoutNet,
      costStatus: priced ? ('ok' as const) : ('noPrices' as const),
    }
  })
  const netted = netEachMonth(
    result.map((day) => ({
      ...day,
      cost: day.costStatus === 'ok' ? day.costWithoutNet : null,
    })),
    contracts,
  )
  result.forEach((day, index) => {
    day.cost = netted[index] ?? day.cost
  })

  const hours: EnergyHour[] = !options.hourly
    ? []
    : [...hourBuckets.entries()].map(
    ([hourStart, bucket]) => ({
      hourStart,
      hasData: bucket.hasData,
      ...usage.hour(hourStart, bucket),
      importKwh: sum(bucket.importKwh),
      exportKwh: sum(bucket.exportKwh),
      solarKwh: bucket.solar,
      batteryChargeKwh: bucket.charge,
      batteryDischargeKwh: bucket.discharge,
      // An hour of a day solar did not measure goes by the day's rule, so
      // its hours add up to the day.
      consumptionKwh: consumptionOn(amsterdamDayOf(hourStart), bucket),
      socPercent: bucket.socCount ? bucket.socSum / bucket.socCount : null,
      gasM3: bucket.gas,
      ...hourCost(
        bucket,
        zeroHours.has(hourStart),
        energyContractOn(contracts, amsterdamDayOf(hourStart)),
        prices.electricity(hourStart, hourStart + HOUR_MS),
      ),
    }),
  )

  const solarSpans = options.solar ? hourlySolarSpans : []
  const solarDays = options.solar
    ? days.map((day) =>
        energySolarDay(
          day,
          solarHours(
            day,
            hourBuckets,
            energyContractOn(contracts, day),
            prices,
            solarSpans,
          ),
        ),
      )
    : []

  const exportCents = options.solar
    ? netEachMonth(
        result.map((day, index) => ({ ...day, cost: electricity[index] ?? null })),
        contracts,
      ).map((cost) => cost?.exportCents ?? null)
    : []

  const byId = new Map(channels.map(({ channel }) => [channel._id, channel]))
  const assetKwh = options.solar
    ? days.map((day) =>
        // Every channel, also one that measured nothing that day, so an asset
        // with a channel of its own is told apart from one without.
        energyAssetShares(
          [...byId.values()].map((channel) => ({
            kind: channel.kind,
            assetId: channel.assetId,
            kwh: channelDays.get(day)?.get(channel._id) ?? 0,
          })),
        ),
      )
    : []

  return { days: result, hours, contracts, solarDays, exportCents, assetKwh }
}

type ChannelHours = {
  channel: Doc<'energyChannels'>
  intervals: readonly Doc<'energyIntervals'>[]
  /** Hours it has a row for that is left out, being switched off. */
  off?: readonly number[]
}

/** How an hour counts in what the home used; see `gridUsage`. */
type HourUse = 'measured' | 'typed' | 'caughtUp' | 'pending'

/**
 * How each hour of [start, end) counts in what the home used (APP-1513). Use
 * is import − export + solar ± battery, so it is known only where the grid's
 * import is:
 *
 * - measured: the hour has an import row, or is a HomeWizard hour of 0 kWh.
 * - typed: typed readings of the import cover it.
 * - caughtUp: no row, but one comes later. Home Assistant, Enelogic and
 *   HomeWizard put the import and export of every hour they missed in the
 *   next one they have, so that row holds this hour's import and what the
 *   other meters reported in it counts. The hour has no figure of its own.
 * - pending: no row can hold its import: after the grid meter's last row,
 *   before its first, or while its channel was switched off. What the other
 *   meters reported then is left out. When the meter comes back, the hours
 *   before its catch-up row count again.
 *
 * Every grid import channel decides together: both tariffs, a second source,
 * a retired one. A day a gap over midnight touches (missed hours on one day,
 * their catch-up row on another) still adds to a week's or month's total, but
 * has no figure of its own: the row cannot be split
 * (`designs/energy/usage_final.md`, "Partial"). The missed hours' use then
 * counts on the catch-up row's day, within a month, so a week over the gap
 * gets all of it or none.
 *
 * Reads two rows per hourly import channel, on either side of the range. Each
 * stays the same once it is there, so a past month is not run again with
 * every new hour (APP-921).
 */
async function gridUsage(
  ctx: QueryCtx,
  {
    channels,
    hourly,
    typedParts,
    typedGrid,
    zeroHours,
    hourBuckets,
    consumptionOn,
    start,
    end,
  }: {
    channels: readonly ChannelWithSource[]
    hourly: readonly ChannelHours[]
    typedParts: readonly {
      day: string
      channel: Doc<'energyChannels'>
      amount: number
      span: Span
      whole: readonly Span[]
    }[]
    typedGrid: readonly { id: Id<'energyChannels'>; whole: Span[] }[]
    zeroHours: ReadonlySet<number>
    hourBuckets: ReadonlyMap<number, Bucket>
    consumptionOn: (day: string, bucket: Bucket) => number
    start: number
    end: number
  },
) {
  const hasGrid = channels.some((each) => each.channel.kind === 'gridImport')
  const imports = channels.filter(
    ({ manual, channel }) => !manual && channel.kind === 'gridImport',
  )
  const around = await Promise.all(
    imports.map(({ channel }) =>
      Promise.all([
        ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) =>
            q.eq('channelId', channel._id).lt('hourStart', start),
          )
          .order('desc')
          .first(),
        ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) =>
            q.eq('channelId', channel._id).gte('hourStart', end),
          )
          .first(),
      ]),
    ),
  )
  // Every hour an import row is stored for, also one left out while its
  // channel was switched off: that is no gap a later row catches up.
  const rows = new Set<number>(zeroHours)
  const off = new Set<number>()
  for (const { channel, intervals, off: offHours = [] } of hourly) {
    if (channel.kind !== 'gridImport') continue
    for (const { hourStart } of intervals) rows.add(hourStart)
    for (const at of offHours) off.add(at)
  }
  // A discarded reading only interrupts its own channel. If another
  // channel brackets it while continuously enabled, keep that gap intact.
  // Include both boundary rows so a day agrees with the containing month.
  for (const [index, pair] of around.entries()) {
    const channel = imports[index]?.channel
    if (!channel) continue
    for (const row of pair) {
      if (row && channelOffAt(channel, row.hourStart)) off.add(row.hourStart)
    }
  }
  if (off.size && imports.length > 1) {
    for (const [index, { channel }] of imports.entries()) {
      const [earlier, later] = around[index] ?? []
      const inside = hourly.find((entry) => entry.channel._id === channel._id)
      const readings = [earlier, ...(inside?.intervals ?? []), later]
      let previous: number | undefined
      for (const row of readings) {
        if (!row || channelOffAt(channel, row.hourStart)) continue
        const at = row.hourStart
        if (previous !== undefined && at > previous + HOUR_MS) {
          const [on] = channelOnWithin(channel, { from: previous, to: at })
          if (on?.from === previous && on.to === at) {
            for (const excluded of off) {
              if (previous < excluded && excluded < at) off.delete(excluded)
            }
          }
        }
        previous = at
      }
    }
  }
  // The preceding hour can be a confirmed zero without a stored row. Use it
  // as the boundary so an earlier nonzero row cannot create a false split.
  const preceding = start - HOUR_MS
  let before: number | null = zeroHours.has(preceding) ? preceding : null
  rows.delete(preceding)
  let after: number | null = null
  const active = new Set(rows)
  if (before !== null) active.add(before)
  for (const [index, [earlier, later]] of around.entries()) {
    const channel = imports[index]?.channel
    if (!channel) continue
    for (const row of [earlier, later]) {
      if (!row) continue
      const at = row.hourStart
      if (channelOffAt(channel, at)) {
        if (!off.has(at)) continue
      } else active.add(at)
      if (at < start) before = Math.max(before ?? at, at)
      else after = Math.min(after ?? at, at)
    }
  }
  // An excluded row interrupts the interval between readings. It cannot
  // supply the missing import, nor can a row beyond it catch that import up.
  for (const at of off) {
    if (at >= start && at < end) rows.add(at)
  }

  // The next row must actually contribute import. Inside the range the
  // buckets already exclude a lone tariff covered by a typed total. Outside
  // it, look up only the two readings bracketing that row, even for long gaps.
  if (after !== null && active.has(after) && !rows.has(end - HOUR_MS)) {
    const at = after
    for (const { id, whole } of typedGrid) {
      if (whole.some((span) => span.from <= at && at < span.to)) continue
      const [left, right] = await Promise.all([
        ctx.db
          .query('energyReadings')
          .withIndex('by_channel_at', (q) => q.eq('channelId', id).lte('at', at))
          .order('desc')
          .first(),
        ctx.db
          .query('energyReadings')
          .withIndex('by_channel_at', (q) => q.eq('channelId', id).gt('at', at))
          .first(),
      ])
      if (left && right && right.value >= left.value) {
        active.delete(at)
        break
      }
    }
  }
  const canCatchUp = (at: number) =>
    active.has(at) && (at >= end || zeroHours.has(at) || hourBuckets.get(at)?.importMeasured)

  // The original typed amount is spread over the full span. Count only the
  // requested time that hourly sources have not already covered.
  const typedShare = (part: (typeof typedParts)[number], spans: Span[]) =>
    shareWithin([...part.whole, ...spans], part.span) -
    shareWithin(part.whole, part.span)

  // Adjacent typed readings can cover an hour together. Keep the exact
  // boundaries for typed amounts, but an hourly solar or battery row cannot
  // be divided when the last reading is only a few minutes into the hour.
  const typedImport = typedParts.flatMap(({ channel, span, whole }) =>
    channel.kind === 'gridImport' ? uncovered(span, whole) : [],
  )
  const partial = new Map<number, Span[]>()
  const typedCovers = (at: number) => {
    const hour = { from: at, to: at + HOUR_MS }
    const spans = typedImport.filter((span) => span.from < hour.to && at < span.to)
    if (!spans.length) return false
    const gaps = uncovered(hour, spans)
    if (!gaps.length) return true
    partial.set(at, gaps)
    return false
  }
  const hours: number[] = []
  for (let at = start; at < end; at += HOUR_MS) hours.push(at)
  const previous = new Map<number, number | null>()
  let last = before !== null && active.has(before) ? before : null
  for (const at of hours) {
    previous.set(at, last)
    if (rows.has(at)) last = active.has(at) ? at : null
  }
  const use = new Map<number, HourUse>()
  // The hour of the row that catches up each caught-up hour.
  const catchUpOf = new Map<number, number>()
  let next = after !== null && canCatchUp(after) ? after : null
  for (const at of [...hours].reverse()) {
    if (hourBuckets.get(at)?.importMeasured || zeroHours.has(at)) {
      use.set(at, 'measured')
    } else if (typedCovers(at)) use.set(at, 'typed')
    else if (
      !off.has(at) &&
      previous.get(at) !== null &&
      next !== null &&
      imports.some(({ channel }) => !channelOffAt(channel, at))
    ) {
      use.set(at, 'caughtUp')
      catchUpOf.set(at, next)
    } else use.set(at, 'pending')
    if (rows.has(at)) next = canCatchUp(at) ? at : null
  }

  const firstDay = amsterdamDayOf(start)
  const lastDay = amsterdamDayOf(end - HOUR_MS)

  // A missed hour's use counts on the day of the row that catches it up, in
  // the same month: that row holds its import, so what the other meters
  // reported then goes with it. A week then never has the sun of a missed
  // hour without its import, or that import without the sun (a gap from
  // Sunday into Monday). Over the end of a month it stays on its own day, as
  // the month query reads one month (`energyChannelLimit.ts`).
  const movedTo = (at: number): string | null => {
    const row = catchUpOf.get(at)
    if (row === undefined) return null
    const from = amsterdamDayOf(at)
    const to = amsterdamDayOf(row)
    return from !== to && from.slice(0, 7) === to.slice(0, 7) ? to : null
  }
  /** What each day gains (or loses) from use moved to another day. */
  const moved = new Map<string, number>()
  const shift = (day: string, kwh: number) =>
    moved.set(day, (moved.get(day) ?? 0) + kwh)
  /** The hours of each day whose use moved, and to which day. */
  const movedOut = new Map<string, { to: string; spans: Span[] }>()
  for (const at of catchUpOf.keys()) {
    const to = movedTo(at)
    if (to === null) continue
    const from = amsterdamDayOf(at)
    const hour = hourBuckets.get(at)
    const kwh = hour ? consumptionOn(from, hour) : 0
    shift(from, -kwh)
    shift(to, kwh)
    const out = movedOut.get(from) ?? { to, spans: [] }
    out.spans.push(...(partial.get(at) ?? [{ from: at, to: at + HOUR_MS }]))
    movedOut.set(from, out)
  }
  // Typed readings of the other meters spread over those hours go along.
  for (const [from, { to, spans }] of movedOut) {
    const typed = emptyBucket()
    for (const part of typedParts) {
      if (part.day !== from || part.span.to <= part.span.from) continue
      const share = typedShare(part, spans)
      if (share > 0) addTo(typed, part.channel, part.amount * share, true)
    }
    const kwh = consumptionOn(from, typed)
    shift(from, -kwh)
    shift(to, kwh)
  }
  /** Whether a caught-up hour's use is in this range's total. */
  const inRange = (at: number) => {
    const to = movedTo(at)
    return to === null || (to >= firstDay && to <= lastDay)
  }

  // The days a gap over midnight touches: from its first missed hour's day
  // to the day of the row that catches it up.
  const split = new Set<string>()
  const sorted = [
    ...(before === null ? [] : [before]),
    ...[...rows].sort((a, b) => a - b),
    ...(after === null ? [] : [after]),
  ]
  for (const [index, row] of sorted.entries()) {
    const catchUp = sorted[index + 1]
    if (catchUp === undefined || catchUp - row <= HOUR_MS) continue
    if (!active.has(row) || !canCatchUp(catchUp)) continue
    // A disabled meter may store no rows. Only an enabled hour can be
    // caught up, including when the gap began before the requested range.
    const gap = { from: row + HOUR_MS, to: catchUp }
    let firstMissed = catchUp
    for (const { channel } of imports) {
      for (const span of channelOnWithin(channel, gap)) {
        let hour = Math.ceil(span.from / HOUR_MS) * HOUR_MS
        // Only hours that need the later row can move use across midnight.
        while (hour < span.to && use.get(hour) === 'typed') hour += HOUR_MS
        if (hour < span.to) firstMissed = Math.min(firstMissed, hour)
      }
    }
    const from = amsterdamDayOf(firstMissed)
    const to = amsterdamDayOf(catchUp)
    if (from === to) continue
    for (
      let day = from < firstDay ? firstDay : from;
      day <= to && day <= lastDay;
      day = addDays(day, 1)
    ) {
      // For a day wholly inside a longer outage both bounding rows can
      // lie outside the query. Only flag it if it contributed missed hours.
      if (day === to || amsterdamDayHours(day).some((at) => catchUpOf.get(at) === catchUp)) {
        split.add(day)
      }
    }
  }

  return {
    hour(at: number, bucket: Bucket) {
      if (!hasGrid) {
        const known = hasAmount(bucket)
        return { usageMeasured: known, usageCounted: known }
      }
      const each = use.get(at) ?? 'pending'
      return {
        usageMeasured: each === 'measured',
        usageCounted: each !== 'pending',
      }
    },
    day(day: string, bucket: Bucket) {
      if (!hasGrid) {
        const known = hasAmount(bucket)
        return {
          measured: known,
          split: false,
          counted: known,
          kwh: known ? consumptionOn(day, bucket) : 0,
        }
      }
      let measured = false
      let counted = false
      let pendingKwh = 0
      const pending: Span[] = []
      for (const at of amsterdamDayHours(day)) {
        const hour = hourBuckets.get(at)
        const each = use.get(at) ?? 'pending'
        if (each === 'pending') {
          const gaps = partial.get(at)
          if (gaps) {
            measured = true
            counted = true
            pending.push(...gaps)
          } else pending.push({ from: at, to: at + HOUR_MS })
          if (hour) pendingKwh += consumptionOn(day, hour)
        } else if (each === 'caughtUp') {
          // The catch-up row holds this day's import even without solar.
          if (inRange(at)) counted = true
        } else {
          measured = true
          counted = true
        }
      }
      // What typed readings of the other meters spread over pending hours.
      const typedPending = emptyBucket()
      for (const part of typedParts) {
        if (part.day !== day || part.span.to <= part.span.from) continue
        const share = typedShare(part, pending)
        if (share > 0) addTo(typedPending, part.channel, part.amount * share, true)
      }
      const kwh =
        consumptionOn(day, bucket) -
        pendingKwh -
        consumptionOn(day, typedPending) +
        (moved.get(day) ?? 0)
      return {
        measured: measured && !split.has(day),
        split: split.has(day),
        counted,
        kwh: counted ? kwh : 0,
      }
    },
  }
}

/**
 * The day a gap of the grid meter that runs into `day` started on, when it
 * did before `day`: the day after its last import row before `day` (APP-1513).
 * A week reads from there, so the use of the missed hours goes with the row
 * that catches them up (`gridUsage`). Null without such a gap. Reads one row
 * per hourly import channel; it stays the same once there (APP-921).
 */
export async function gridGapStart(
  ctx: QueryCtx,
  channels: readonly ChannelWithSource[],
  day: string,
): Promise<string | null> {
  const at = amsterdamDayStart(day)
  const lasts = await Promise.all(
    channels
      .filter(({ manual, channel }) => !manual && channel.kind === 'gridImport')
      .map(async ({ channel }) => {
        const row = await ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) =>
            q.eq('channelId', channel._id).lt('hourStart', at),
          )
          .order('desc')
          .first()
        // A discarded row cannot shorten another channel's catch-up.
        // gridUsage checks interruptions within the extended range.
        return row && !channelOffAt(channel, row.hourStart) ? row.hourStart : -Infinity
      }),
  )
  const last = Math.max(-Infinity, ...lasts)
  if (!Number.isFinite(last) || last + HOUR_MS >= at) return null
  return amsterdamDayOf(last + HOUR_MS)
}

/** The serial of the HomeWizard meter a channel is from; null for another source. */
const homeWizardSerial = (channel: Doc<'energyChannels'>) =>
  (channel.externalRef && parseHomeWizardRef(channel.externalRef)?.serial) ||
  null

/**
 * The hours in [start, end) without a grid import row that are a real 0: a
 * HomeWizard meter stores no hour of 0 kWh (`homeWizardHours`), while the
 * other sources do. Such an hour is 0 when the meter was read after it and
 * found the same counter:
 *
 * - The same meter counted export in it.
 * - A row comes later. A read fills every hour since the one before it, so an
 *   hour that stayed empty was read already. Only a read after more than
 *   `HOMEWIZARD_SPREAD_HOURS` fills just the last of them: the hours before
 *   that many estimated rows in a row are unknown.
 * - No row comes later, and the last read was after it.
 *
 * Reads at most that many hours, or one reading, per HomeWizard channel.
 */
async function homeWizardZeroHours(
  ctx: QueryCtx,
  hourly: readonly ChannelHours[],
  start: number,
  end: number,
): Promise<Set<number>> {
  const grid = hourly.filter(
    ({ channel }) =>
      channel.kind === 'gridImport' && homeWizardSerial(channel) !== null,
  )
  const read = await Promise.all(
    grid.map(async ({ channel, intervals }) => {
      const later = () =>
        ctx.db
          .query('energyIntervals')
          .withIndex('by_channel_hour', (q) =>
            q.eq('channelId', channel._id).gte('hourStart', end),
          )
      const first = await later().first()
      // Its latest reading moves with every read: only when nothing else says
      // whether the last hours were read.
      const reading = first
        ? null
        : await ctx.db
            .query('energyReadings')
            .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
            .order('desc')
            .first()
      const after = first?.estimated
        ? await later().take(HOMEWIZARD_SPREAD_HOURS)
        : first
          ? [first]
          : []
      const exported = new Set(
        hourly
          .filter(
            (each) =>
              each.channel.kind === 'gridExport' &&
              each.channel.sourceId === channel.sourceId &&
              homeWizardSerial(each.channel) === homeWizardSerial(channel),
          )
          .flatMap((each) => each.intervals.map(({ hourStart }) => hourStart)),
      )
      const rows = new Map(
        [...intervals, ...after].map((each) => [each.hourStart, each]),
      )
      const zero = new Set<number>()
      let next: number | null = null
      // How many estimated rows follow each other from `next` on.
      let estimated = 0
      const step = (at: number) => {
        const row = rows.get(at)
        if (row) {
          estimated = row.estimated
            ? (next === at + HOUR_MS ? estimated : 0) + 1
            : 0
          next = at
        } else if (
          exported.has(at) ||
          (at >= channel._creationTime &&
            (next === null
              ? at + HOUR_MS <= (reading?.at ?? 0)
              : estimated < HOMEWIZARD_SPREAD_HOURS))
        ) {
          zero.add(at)
        }
      }
      for (const { hourStart } of [...after].reverse()) step(hourStart)
      for (let at = end - HOUR_MS; at >= start; at -= HOUR_MS) step(at)
      return { channel, rows, zero }
    }),
  )
  const hours = new Set<number>()
  for (let at = start; at < end; at += HOUR_MS) {
    // Both tariffs of a split meter, without one that was switched off.
    const on = read.filter(({ channel }) => !channelOffAt(channel, at))
    if (on.length && on.every(({ rows, zero }) => rows.has(at) || zero.has(at))) {
      hours.add(at)
    }
  }
  return hours
}

/**
 * The first day a site has any figure for: its first hour from an hourly
 * channel or its first typed reading, whichever is earlier. Null without
 * either. Reads one row per channel; for an empty period's note (APP-1313).
 */
export async function firstDataDay(
  ctx: QueryCtx,
  channels: readonly ChannelWithSource[],
): Promise<string | null> {
  const hourly = await firstHourOf(
    ctx,
    channels.filter((each) => !each.manual),
  )
  const readings = await Promise.all(
    channels
      .filter((each) => each.manual)
      .map(({ channel }) =>
        ctx.db
          .query('energyReadings')
          .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
          .first(),
      ),
  )
  const starts = [
    ...(hourly === null ? [] : [hourly]),
    ...readings.flatMap((reading) => (reading ? [reading.at] : [])),
  ]
  return starts.length ? amsterdamDayOf(Math.min(...starts)) : null
}

/** The first hour any of `channels` has a figure for. */
export async function firstHourOf(
  ctx: QueryCtx,
  channels: readonly ChannelWithSource[],
): Promise<number | null> {
  const starts = (await measuringSpans(ctx, channels)).map((each) => each.from)
  return starts.length ? Math.min(...starts) : null
}

/**
 * When each of `channels` measured: from its first hour with a figure until
 * it retired (APP-922), or on while it is in use, without each stretch it was
 * switched off (APP-1009). A channel without hours has
 * none. Reads one hour per channel.
 */
async function measuringSpans(
  ctx: QueryCtx,
  channels: readonly ChannelWithSource[],
): Promise<Span[]> {
  const spans = await Promise.all(
    channels.map(async ({ channel }) => {
      const first = await ctx.db
        .query('energyIntervals')
        .withIndex('by_channel_hour', (q) => q.eq('channelId', channel._id))
        .first()
      return first
        ? channelOnWithin(channel, {
            from: first.hourStart,
            to: Number.POSITIVE_INFINITY,
          })
        : []
    }),
  )
  return spans.flat()
}

/**
 * When each typed meter of `channels` measured: from its first reading on,
 * as `measuringSpans` does for an hourly one. Reads one reading per channel.
 */
async function typedSpans(
  ctx: QueryCtx,
  channels: readonly ChannelWithSource[],
): Promise<Span[]> {
  const spans = await Promise.all(
    channels.map(async ({ channel }) => {
      const first = await ctx.db
        .query('energyReadings')
        .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
        .first()
      return first
        ? channelOnWithin(channel, {
            from: first.at,
            to: Number.POSITIVE_INFINITY,
          })
        : []
    }),
  )
  return spans.flat()
}

/**
 * A day's hours as `energySolarDay` reads them, each with its price. An
 * inverter that is off at night reports no figure then: on a day it reported
 * at all, such an hour made nothing. Hours outside `solarSpans`, before solar
 * was measured or after its channel retired, stay unknown.
 */
function solarHours(
  day: string,
  buckets: ReadonlyMap<number, Bucket>,
  contract: Doc<'energyContracts'> | undefined,
  prices: SitePrices,
  solarSpans: readonly Span[],
): EnergySolarHour[] {
  const hours = amsterdamDayHours(day).flatMap((at) => {
    const bucket = buckets.get(at)
    return bucket ? [{ at, bucket }] : []
  })
  const reported = hours.some(({ bucket }) => bucket.solar !== null)
  const off = (at: number) =>
    reported && solarSpans.some(({ from, to }) => from <= at && at < to)
      ? 0
      : null
  // A split meter counts an hour on the tariff that applied; an hour it
  // counted nothing in has the tariff of the hour before it.
  const tariffs = hours.map(({ bucket }) => hourTariff(bucket))
  let tariff = tariffs.find((each) => each !== null) ?? 't2'
  return hours.map(({ at, bucket }, index) => {
    tariff = tariffs[index] ?? tariff
    return {
      importKwh: bucket.importMeasured ? sum(bucket.importKwh) : null,
      exportKwh: bucket.exportMeasured ? sum(bucket.exportKwh) : null,
      solarKwh: bucket.solar ?? off(at),
      chargeKwh: bucket.charge,
      dischargeKwh: bucket.discharge,
      socPercent: bucket.socCount ? bucket.socSum / bucket.socCount : null,
      importPrice: energyHourImportPrice(
        contract as EnergyContractTerms | undefined,
        prices.electricity(at, at + HOUR_MS),
        tariff,
      ),
    }
  })
}

/**
 * What one hour cost at its own price (APP-1313): import at the contract's
 * all-in price for that hour's tariff, export at what a kWh sent back earns,
 * both before net metering, which only a month settles. Null without a
 * contract or, for a dynamic one, without the hour's price.
 */
function hourCost(
  bucket: Bucket,
  /** Nothing from the grid, also without a row that says so. */
  zero: boolean,
  contract: Doc<'energyContracts'> | undefined,
  price: EnergyElectricityPrice,
): {
  importCents: number | null
  exportCents: number | null
  importEurPerKwh: number | null
} {
  const terms = contract as EnergyContractTerms | undefined
  const t1 = energyHourImportPrice(terms, price, 't1')
  const t2 = energyHourImportPrice(terms, price, 't2')
  const tariff = hourTariff(bucket) ?? 't2'
  const importEurPerKwh = tariff === 't1' ? t1 : t2
  if (!terms || !(bucket.hasData || zero) || t1 === null || t2 === null) {
    return { importCents: null, exportCents: null, importEurPerKwh }
  }
  const importEur =
    bucket.importKwh.t1 * t1 + (bucket.importKwh.t2 + bucket.importKwh.single) * t2
  const exportKwh = sum(bucket.exportKwh)
  let exportEurPerKwh: number | null
  if (terms.kind === 'fixed') {
    exportEurPerKwh = terms.fixedTariffs?.export ?? null
  } else {
    exportEurPerKwh =
      price.marketEurPerKwh === null
        ? null
        : price.marketEurPerKwh + energyExportFee(terms)
  }
  return {
    importCents: Math.round(importEur * 100),
    exportCents:
      exportKwh === 0
        ? 0
        : exportEurPerKwh === null
          ? null
          : -Math.round(exportKwh * exportEurPerKwh * 100),
    importEurPerKwh,
  }
}

function hourTariff({ importKwh, exportKwh }: Bucket): 't1' | 't2' | null {
  const t1 = importKwh.t1 + exportKwh.t1
  const t2 = importKwh.t2 + exportKwh.t2
  return t1 === t2 ? null : t1 > t2 ? 't1' : 't2'
}

/**
 * Net metering per month and contract over the days given (a month so far):
 * each day with a cost under a contract with net metering gets its share of
 * that contract's netting in the month (`energyNetMetering`). Returns each
 * day's cost with net metering, in order; a day without a cost stays null.
 */
function netEachMonth(
  days: readonly {
    day: string
    importKwh: number
    exportKwh: number
    cost: EnergyCost | null
  }[],
  contracts: readonly Doc<'energyContracts'>[],
): (EnergyCost | null)[] {
  const result = days.map((day) => day.cost)
  const months = new Map<string, number[]>()
  days.forEach((day, index) => {
    const contract = energyContractOn(contracts, day.day)
    if (!day.cost || !contract || !netMeteringOn(contract, day.day)) return
    // Each contract settles its own days: a supplier switch mid-month nets
    // the two parts apart.
    const key = `${contract._id}:${day.day.slice(0, 7)}`
    months.set(key, [...(months.get(key) ?? []), index])
  })
  for (const indexes of months.values()) {
    const first = days[indexes[0] as number] as (typeof days)[number]
    const contract = energyContractOn(contracts, first.day)
    // Only a dynamic contract's export earns its credit and pays its charge.
    const exportChargeEurPerKwh =
      contract?.kind === 'dynamic'
        ? energyExportTerms(contract).chargeEurPerKwh
        : 0
    const costs = energyNetMetering(
      indexes.map((index) => {
        const day = days[index] as (typeof days)[number]
        return {
          importKwh: day.importKwh,
          exportKwh: day.exportKwh,
          cost: day.cost as EnergyCost,
          exportChargeEurPerKwh,
        }
      }),
    )
    indexes.forEach((index, at) => {
      result[index] = costs[at] ?? result[index] ?? null
    })
  }
  return result
}

/** Sum the costs of the days that have one; null when none has. */
export function sumCosts(
  costs: readonly (EnergyCost | null)[],
): EnergyCost | null {
  let total: EnergyCost | null = null
  for (const cost of costs) {
    if (cost) total = total ? addEnergyCosts(total, cost) : cost
  }
  return total
}

/**
 * The site the Module opens on, or null while the Group has none. Every
 * Energy screen reads this one site (APP-492 shows one address).
 */
export async function primarySiteOf(ctx: QueryCtx, groupId: Id<'groups'>) {
  const sites = await ctx.db
    .query('energySites')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .collect()
  return primaryEnergySite(sites) ?? null
}
