/**
 * One day of a site's usage and costs: what the phone's and the web's day view
 * (`energyUsage.day`) and the watch's (`watchReads.energy`, APP-1316) both
 * show, so they never differ.
 */
import {
  amsterdamDayOf,
  energyContractOn,
  energyMonthDays,
  netMeteringOn,
} from '@gather/core/energy'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import {
  channelsPresent,
  computeEnergyRange,
  hasHourlySource,
  siteChannels,
  siteContracts,
} from './energyUsage'

/**
 * `day` hour by hour from hourly sources, plus the day's own totals. A site
 * with only typed readings gets the day's estimate and no hours. With net
 * metering the day gets its share of its month so far (up to `today`).
 */
export async function computeEnergyDay(
  ctx: QueryCtx,
  site: Doc<'energySites'>,
  day: string,
  today: string,
) {
  const channels = await siteChannels(ctx, site._id)
  const hasHourly = hasHourlySource(channels)
  const contract =
    energyContractOn(await siteContracts(ctx, site._id), day) ?? null
  // Net metering is settled over the month, which holds the day too: read
  // instead of it, so a day never reads more than a month does.
  const netted =
    day <= today && contract !== null && netMeteringOn(contract, day)
  const range = await computeEnergyRange(
    ctx,
    site,
    channels,
    netted
      ? energyMonthDays(day.slice(0, 7)).filter((each) => each <= today)
      : [day],
    { hourly: hasHourly },
  )
  return {
    hasHourly,
    channels: channelsPresent(channels),
    contract,
    days: range.days.filter((each) => each.day === day),
    hours: range.hours.filter(
      ({ hourStart }) => amsterdamDayOf(hourStart) === day,
    ),
  }
}

/**
 * The source behind the site's electricity import: the one that measured the
 * newest hour, so beside a source that only fills in history it is the live
 * one. Without any hours the first one added. Null without an import channel.
 * Server-only: the row holds the source's secret.
 */
export async function importSourceOf(
  ctx: QueryCtx,
  site: Doc<'energySites'>,
): Promise<Doc<'energySources'> | null> {
  const channels = (
    await ctx.db
      .query('energyChannels')
      .withIndex('by_site', (q) => q.eq('siteId', site._id))
      .collect()
  ).filter((channel) => channel.kind === 'gridImport')
  const measured = await Promise.all(
    channels.map(async ({ _id, sourceId }) => {
      const newest = await ctx.db
        .query('energyIntervals')
        .withIndex('by_channel_hour', (q) => q.eq('channelId', _id))
        .order('desc')
        .first()
      return { sourceId, at: newest?.hourStart ?? Number.NEGATIVE_INFINITY }
    }),
  )
  const [live] = measured.sort((a, b) => (a.at === b.at ? 0 : b.at - a.at))
  return live ? await ctx.db.get(live.sourceId) : null
}
