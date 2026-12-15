/**
 * Energy usage and costs per day and per month (APP-494).
 *
 * Totals are computed here from readings and hourly intervals, never stored
 * (`designs/energy/APP-491-data-model.md`): a month reads its own rows, and
 * the year view asks for its months one by one, so no query reads a year of
 * hours. Days that come from typed readings are estimated; such a site has days
 * and months, never hours.
 *
 * A week (APP-1313) reads like a month: its days in one month. The screens
 * ask for both months of a week over two and add them up.
 *
 * Group-scoped like every Energy function (ADR-0031). `today` is the caller's
 * Amsterdam day, so a cached answer never goes stale at midnight.
 */
import { isIsoDate } from '@gather/core/civil-date'
import {
  energyContractOn,
  energyMonthDays,
  energyWeekDays,
  isEnergyMonth,
  isEnergyWeek,
  netMeteringOn,
  netMeteringPossibleIn,
} from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import { query } from './_generated/server'
import { energyContractKindValidator } from './lib/energy'
import { computeEnergyDay } from './lib/energyDay'
import {
  channelsPresent,
  computeEnergyRange,
  type EnergyDay,
  type EnergyHour,
  energyChannelsPresentValidator,
  energyCostStatusValidator,
  energyCostValidator,
  energyDayValidator,
  energyHourValidator,
  firstDataDay,
  gridGapStart,
  hasHourlySource,
  primarySiteOf,
  siteChannels,
  siteContracts,
  sumCosts,
} from './lib/energyUsage'
import { requireGroupBySlug } from './lib/groupAccess'

const contractSummaryValidator = v.object({
  kind: energyContractKindValidator,
  supplierName: v.optional(v.string()),
  validFrom: v.string(),
  netMetering: v.boolean(),
})

const totalsValidator = v.object({
  importKwh: v.number(),
  exportKwh: v.number(),
  solarKwh: v.union(v.number(), v.null()),
  gasM3: v.union(v.number(), v.null()),
  consumptionKwh: v.number(),
  /** Whether any day in it is `solarUnmeasured`: grid import alone (APP-1439). */
  solarUnmeasured: v.boolean(),
  estimated: v.boolean(),
  daysWithData: v.number(),
  /**
   * Days whose use adds to `consumptionKwh` (APP-1513): those with a grid
   * import row, or covered by a later one. Fewer than `daysWithData` while
   * the grid meter is silent. Older clients read `daysWithData`.
   */
  usageDays: v.number(),
  firstDay: v.union(v.string(), v.null()),
  lastDay: v.union(v.string(), v.null()),
  cost: v.union(energyCostValidator, v.null()),
  costWithoutNet: v.union(energyCostValidator, v.null()),
  /** Days with usage but no cost yet: no contract, or prices not in. */
  costMissingDays: v.number(),
  /** Why the costs are missing, when every day with usage lacks them. */
  costStatus: energyCostStatusValidator,
})

const periodValidator = v.union(
  v.null(),
  v.object({
    siteName: v.string(),
    hasHourly: v.boolean(),
    channels: energyChannelsPresentValidator,
    contract: v.union(contractSummaryValidator, v.null()),
    /** Whether the screen offers "with / without net metering". */
    netMeteringChoice: v.boolean(),
    days: v.array(energyDayValidator),
    hours: v.array(energyHourValidator),
    totals: totalsValidator,
    /**
     * The first day the site has any figure, only when this period has
     * none: what an empty period's note says (APP-1313). Null otherwise.
     */
    dataSince: v.union(v.string(), v.null()),
  }),
)

/** A day still to come: part of the period, with nothing in it yet. */
function emptyDay(day: string): EnergyDay {
  return {
    day,
    hasData: false,
    usageMeasured: false,
    usageCounted: false,
    estimated: false,
    importKwh: 0,
    exportKwh: 0,
    solarKwh: null,
    gasM3: null,
    batteryChargeKwh: null,
    batteryDischargeKwh: null,
    consumptionKwh: 0,
    solarUnmeasured: false,
    cost: null,
    costWithoutNet: null,
    costStatus: 'noData' as const,
  }
}

function emptyHour(hourStart: number): EnergyHour {
  return {
    hourStart,
    hasData: false,
    usageMeasured: false,
    usageCounted: false,
    importKwh: 0,
    exportKwh: 0,
    solarKwh: null,
    batteryChargeKwh: null,
    batteryDischargeKwh: null,
    consumptionKwh: 0,
    socPercent: null,
    gasM3: null,
    importCents: null,
    exportCents: null,
    importEurPerKwh: null,
  }
}

function totalsOf(days: EnergyDay[]) {
  const withData = days.filter((day) => day.hasData)
  const nullableSum = (pick: (day: (typeof withData)[number]) => number | null) => {
    const values = withData.map(pick).filter((value) => value !== null)
    return values.length ? values.reduce((a, b) => a + b, 0) : null
  }
  const missing = withData.filter((day) => day.costStatus !== 'ok')
  const statuses = new Set(missing.map((day) => day.costStatus))
  const costStatus =
    withData.length === 0
      ? ('noData' as const)
      : missing.length < withData.length
        ? ('ok' as const)
        : statuses.has('noContract')
          ? ('noContract' as const)
          : ('noPrices' as const)
  return {
    importKwh: withData.reduce((total, day) => total + day.importKwh, 0),
    exportKwh: withData.reduce((total, day) => total + day.exportKwh, 0),
    solarKwh: nullableSum((day) => day.solarKwh),
    gasM3: nullableSum((day) => day.gasM3),
    consumptionKwh: withData.reduce(
      (total, day) => total + day.consumptionKwh,
      0,
    ),
    solarUnmeasured: withData.some((day) => day.solarUnmeasured),
    estimated: withData.some((day) => day.estimated),
    daysWithData: withData.length,
    usageDays: days.filter((day) => day.usageCounted).length,
    firstDay: withData[0]?.day ?? null,
    lastDay: withData[withData.length - 1]?.day ?? null,
    // Unless `costStatus` is `ok`, only the fixed costs of the elapsed days.
    cost: sumCosts(days.map((day) => day.cost)),
    costWithoutNet: sumCosts(days.map((day) => day.costWithoutNet)),
    costMissingDays: missing.length,
    costStatus,
  }
}

type Ctx = Parameters<typeof requireGroupBySlug>[0]

/**
 * Consecutive days of one `month` (all of it, or a week's days in it), day by
 * day: usage, export, solar, gas and what each day cost with and without net
 * metering. Days after `today` are left without data. Net metering is settled
 * over the month, so when a day's contract nets, the month is read up to
 * `today` instead, as `day` does, and a week's days get the same share as in
 * their month. Never more than that month: see `energyChannelLimit.ts`.
 */
async function daysPeriod(
  ctx: Ctx,
  groupSlug: string,
  month: string,
  allDays: readonly string[],
  today: string,
) {
  const { group } = await requireGroupBySlug(ctx, groupSlug)
  const site = await primarySiteOf(ctx, group._id)
  if (!site) return null
  const channels = await siteChannels(ctx, site._id)
  const days = allDays.filter((day) => day <= today)
  const contracts = await siteContracts(ctx, site._id)
  const netted = days.some((day) => {
    const contract = energyContractOn(contracts, day)
    return contract !== undefined && netMeteringOn(contract, day)
  })
  // A gap of the grid meter that runs into the period from earlier in the
  // month is read from its start: its row's day takes the missed hours' use.
  const gapStart =
    netted || !days[0] ? null : await gridGapStart(ctx, channels, days[0])
  const read = netted
    ? energyMonthDays(month).filter((day) => day <= today)
    : gapStart === null
      ? days
      : energyMonthDays(month).filter(
          (day) => day >= gapStart && day <= (days[days.length - 1] as string),
        )
  const range = await computeEnergyRange(ctx, site, channels, read)
  const inPeriod = new Set(days)
  const measured = range.days.filter((day) => inPeriod.has(day.day))
  // Days still to come are part of the period, with nothing in them yet.
  const future = allDays.filter((day) => day > today).map(emptyDay)
  const lastDay = days[days.length - 1] ?? allDays[0] ?? today
  const contract = energyContractOn(range.contracts, lastDay) ?? null
  const totals = totalsOf(measured)
  return {
    siteName: site.name,
    hasHourly: hasHourlySource(channels),
    channels: channelsPresent(channels),
    contract: contract && {
      kind: contract.kind,
      supplierName: contract.supplierName,
      validFrom: contract.validFrom,
      netMetering: contract.netMetering,
    },
    netMeteringChoice: allDays.some(
      (day) =>
        netMeteringPossibleIn(month) &&
        energyContractOn(range.contracts, day)?.netMetering === true,
    ),
    days: [...measured, ...future],
    hours: [] as EnergyHour[],
    totals,
    dataSince:
      totals.daysWithData === 0 ? await firstDataDay(ctx, channels) : null,
  }
}

/**
 * A month, day by day: usage, export, solar, gas and what each day cost with
 * and without net metering. Days after `today` are left without data.
 */
export const month = query({
  args: { groupSlug: v.string(), month: v.string(), today: v.string() },
  returns: periodValidator,
  handler: async (ctx, args) => {
    if (!isEnergyMonth(args.month) || !isIsoDate(args.today)) {
      await requireGroupBySlug(ctx, args.groupSlug)
      throw new ConvexError(energyRefusal('notFound'))
    }
    return daysPeriod(
      ctx,
      args.groupSlug,
      args.month,
      energyMonthDays(args.month),
      args.today,
    )
  },
})

/**
 * The days an ISO week (`YYYY-Www`, Monday to Sunday) has in `month`, day by
 * day, as `month` (APP-1313). Days after `today` are left without data. A
 * week over two months is asked for once per month (`energyWeekMonths`,
 * `mergeEnergyPeriods`), so no query reads two months.
 */
export const week = query({
  args: {
    groupSlug: v.string(),
    week: v.string(),
    month: v.string(),
    today: v.string(),
  },
  returns: periodValidator,
  handler: async (ctx, args) => {
    const days = isEnergyWeek(args.week)
      ? energyWeekDays(args.week).filter(
          (day) => day.slice(0, 7) === args.month,
        )
      : []
    if (!days.length || !isIsoDate(args.today)) {
      await requireGroupBySlug(ctx, args.groupSlug)
      throw new ConvexError(energyRefusal('notFound'))
    }
    return daysPeriod(ctx, args.groupSlug, args.month, days, args.today)
  },
})

/**
 * One day, hour by hour from hourly sources (with the state of charge when
 * the site has a battery), plus the day's own totals. A site with only typed
 * readings gets the day's estimate and no hours. With net metering the day
 * gets its share of its month so far (up to `today`), as in `month`.
 */
export const day = query({
  args: { groupSlug: v.string(), day: v.string(), today: v.string() },
  returns: periodValidator,
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    if (!isIsoDate(args.day) || !isIsoDate(args.today)) {
      throw new ConvexError(energyRefusal('notFound'))
    }
    const site = await primarySiteOf(ctx, group._id)
    if (!site) return null
    const computed = await computeEnergyDay(ctx, site, args.day, args.today)
    const { contract, hasHourly } = computed
    let { days, hours } = computed
    // A day still to come has nothing in it, as in `month`.
    if (args.day > args.today) {
      days = [emptyDay(args.day)]
      hours = hours.map(({ hourStart }) => emptyHour(hourStart))
    }
    const totals = totalsOf(days)
    return {
      siteName: site.name,
      hasHourly,
      channels: computed.channels,
      contract: contract && {
        kind: contract.kind,
        supplierName: contract.supplierName,
        validFrom: contract.validFrom,
        netMetering: contract.netMetering,
      },
      netMeteringChoice: Boolean(
        contract?.netMetering && netMeteringPossibleIn(args.day.slice(0, 7)),
      ),
      days,
      hours,
      totals,
      dataSince:
        totals.daysWithData === 0
          ? await firstDataDay(ctx, await siteChannels(ctx, site._id))
          : null,
    }
  },
})
