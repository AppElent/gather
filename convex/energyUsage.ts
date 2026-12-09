/**
 * Energy usage and costs per day and per month (APP-494).
 *
 * Totals are computed here from readings and hourly intervals, never stored
 * (`designs/energy/APP-491-data-model.md`): a month reads its own rows, and
 * the year view asks for its months one by one, so no query reads a year of
 * hours. Days that come from typed readings are estimated; such a site has days
 * and months, never hours.
 *
 * A week (APP-1313) reads like a month: its seven days.
 *
 * Group-scoped like every Energy function (ADR-0031). `today` is the caller's
 * Amsterdam day, so a cached answer never goes stale at midnight.
 */
import { isIsoDate } from '@gather/core/civil-date'
import {
  amsterdamDayOf,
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
  estimated: v.boolean(),
  daysWithData: v.number(),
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
    estimated: false,
    importKwh: 0,
    exportKwh: 0,
    solarKwh: null,
    gasM3: null,
    batteryChargeKwh: null,
    batteryDischargeKwh: null,
    consumptionKwh: 0,
    cost: null,
    costWithoutNet: null,
    costStatus: 'noData' as const,
  }
}

function emptyHour(hourStart: number): EnergyHour {
  return {
    hourStart,
    hasData: false,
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
    estimated: withData.some((day) => day.estimated),
    daysWithData: withData.length,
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
 * Consecutive days (a month or a week), day by day: usage, export, solar,
 * gas and what each day cost with and without net metering. Days after
 * `today` are left without data. Net metering is settled per month, so when
 * a day's contract nets, each month the days touch is read up to `today`,
 * as `day` does, and a week's days get the same share as in their month.
 */
async function daysPeriod(
  ctx: Ctx,
  groupSlug: string,
  allDays: readonly string[],
  today: string,
) {
  const { group } = await requireGroupBySlug(ctx, groupSlug)
  const site = await primarySiteOf(ctx, group._id)
  if (!site) return null
  const channels = await siteChannels(ctx, site._id)
  const days = allDays.filter((day) => day <= today)
  const contracts = await siteContracts(ctx, site._id)
  const months = [...new Set(allDays.map((day) => day.slice(0, 7)))]
  const wholeMonths = months.flatMap(energyMonthDays)
  const netted = days.some((day) => {
    const contract = energyContractOn(contracts, day)
    return contract !== undefined && netMeteringOn(contract, day)
  })
  // A month reads only its own days; a week that nets reads its months.
  const read =
    netted && wholeMonths.length !== allDays.length
      ? wholeMonths.filter((day) => day <= today)
      : days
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
        netMeteringPossibleIn(day.slice(0, 7)) &&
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
    return daysPeriod(ctx, args.groupSlug, energyMonthDays(args.month), args.today)
  },
})

/**
 * An ISO week (`YYYY-Www`, Monday to Sunday), day by day, as `month`
 * (APP-1313). Days after `today` are left without data.
 */
export const week = query({
  args: { groupSlug: v.string(), week: v.string(), today: v.string() },
  returns: periodValidator,
  handler: async (ctx, args) => {
    if (!isEnergyWeek(args.week) || !isIsoDate(args.today)) {
      await requireGroupBySlug(ctx, args.groupSlug)
      throw new ConvexError(energyRefusal('notFound'))
    }
    return daysPeriod(ctx, args.groupSlug, energyWeekDays(args.week), args.today)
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
    const channels = await siteChannels(ctx, site._id)
    const hourly = hasHourlySource(channels)
    const contract =
      energyContractOn(await siteContracts(ctx, site._id), args.day) ?? null
    // Net metering is settled over the month, which holds the day too: read
    // instead of it, so a day never reads more than a month does.
    const netted =
      args.day <= args.today &&
      contract !== null &&
      netMeteringOn(contract, args.day)
    const range = await computeEnergyRange(
      ctx,
      site,
      channels,
      netted
        ? energyMonthDays(args.day.slice(0, 7)).filter(
            (each) => each <= args.today,
          )
        : [args.day],
      { hourly },
    )
    range.days = range.days.filter((each) => each.day === args.day)
    range.hours = range.hours.filter(
      ({ hourStart }) => amsterdamDayOf(hourStart) === args.day,
    )
    // A day still to come has nothing in it, as in `month`.
    if (args.day > args.today) {
      range.days = [emptyDay(args.day)]
      range.hours = range.hours.map(({ hourStart }) => emptyHour(hourStart))
    }
    const totals = totalsOf(range.days)
    return {
      siteName: site.name,
      hasHourly: hourly,
      channels: channelsPresent(channels),
      contract: contract && {
        kind: contract.kind,
        supplierName: contract.supplierName,
        validFrom: contract.validFrom,
        netMetering: contract.netMetering,
      },
      netMeteringChoice: Boolean(
        contract?.netMetering && netMeteringPossibleIn(args.day.slice(0, 7)),
      ),
      days: range.days,
      hours: hourly ? range.hours : [],
      totals,
      dataSince:
        totals.daysWithData === 0 ? await firstDataDay(ctx, channels) : null,
    }
  },
})
