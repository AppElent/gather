/**
 * Typed meter readings (APP-494): the meters a Group reads itself, and the
 * cumulative counts it types for them.
 *
 * A meter counts up. A reading lower than the one before it on the same
 * channel is refused: a new meter is a new channel, not a correction. One
 * reading per channel per day; typing that day again replaces it, and a
 * reading typed by mistake can be deleted (APP-714). Usage and costs are
 * computed from these rows when they are shown (`energyUsage.ts`), so nothing
 * else is written or recomputed here.
 *
 * Group-scoped like every Energy function (ADR-0031); a channel outside the
 * Group answers like one that does not exist (ADR-0009).
 */
import { addDays, isIsoDate } from '@gather/core/civil-date'
import {
  amsterdamDayOf,
  amsterdamDayStart,
  checkEnergyReading,
  ENERGY_REPLACED_METERS_MAX,
  energyChannelCovered,
  energyChannelsOverlap,
  energyReadingMoment,
} from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, type QueryCtx, query } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import {
  energyChannelKindValidator,
  energyTariffValidator,
  energyUnitValidator,
} from './lib/energy'
import { connectedChannels, reconcileManualChannels } from './lib/energyManual'
import { primarySiteOf } from './lib/energyUsage'
import { requireGroupBySlug } from './lib/groupAccess'

/** Longest label a source is saved with ("Meterstanden"). */
const SOURCE_LABEL_LIMIT = 60

const METER_KINDS = ['gridImport', 'gridExport', 'gas'] as const

const readingValidator = v.object({ value: v.number(), at: v.number() })

/** The manual source of a site, and its channels still in use. */
async function manualChannels(ctx: QueryCtx, siteId: Id<'energySites'>) {
  const source = await ctx.db
    .query('energySources')
    .withIndex('by_site', (q) => q.eq('siteId', siteId))
    .filter((q) => q.eq(q.field('kind'), 'manual'))
    .first()
  if (!source) return { source: null, channels: [] }
  const channels = await ctx.db
    .query('energyChannels')
    .withIndex('by_source', (q) => q.eq('sourceId', source._id))
    .collect()
  return {
    source,
    channels: channels.filter((channel) => channel.retiredAt === undefined),
  }
}

/** The readings around a day: before it, on it, and after it. */
async function readingsAround(
  ctx: QueryCtx,
  channelId: Id<'energyChannels'>,
  day: string,
) {
  const start = amsterdamDayStart(day)
  const end = amsterdamDayStart(addDays(day, 1))
  const [previous, onDay, next] = await Promise.all([
    ctx.db
      .query('energyReadings')
      .withIndex('by_channel_at', (q) =>
        q.eq('channelId', channelId).lt('at', start),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('energyReadings')
      .withIndex('by_channel_at', (q) =>
        q.eq('channelId', channelId).gte('at', start).lt('at', end),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('energyReadings')
      .withIndex('by_channel_at', (q) =>
        q.eq('channelId', channelId).gte('at', end),
      )
      .first(),
  ])
  return { previous, onDay, next }
}

/** Kinds a typed meter can read and a connected source already measures whole. */
async function measuredKinds(ctx: QueryCtx, siteId: Id<'energySites'>) {
  const measured = await connectedChannels(ctx, siteId)
  return METER_KINDS.filter((kind) => energyChannelCovered({ kind }, measured))
}

const point = (reading: Doc<'energyReadings'> | null) =>
  reading ? { value: reading.value, at: reading.at } : null

/**
 * What the readings screen shows for `day`: each meter the Group reads, with
 * the reading before that day (to type against), the one already typed for
 * it and the next one, if any. `null` while the Group has no address.
 */
export const form = query({
  args: { groupSlug: v.string(), day: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      hasManualSource: v.boolean(),
      lastReadingAt: v.union(v.number(), v.null()),
      /** Kinds that need no typed meter. Installed phones do not read it. */
      measured: v.array(energyChannelKindValidator),
      channels: v.array(
        v.object({
          _id: v.id('energyChannels'),
          kind: energyChannelKindValidator,
          tariff: v.optional(energyTariffValidator),
          unit: energyUnitValidator,
          previous: v.union(readingValidator, v.null()),
          onDay: v.union(readingValidator, v.null()),
          next: v.union(readingValidator, v.null()),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    if (!isIsoDate(args.day)) throw new ConvexError(energyRefusal('notFound'))
    const site = await primarySiteOf(ctx, group._id)
    if (!site) return null
    const { source, channels } = await manualChannels(ctx, site._id)
    let lastReadingAt: number | null = null
    const rows = await Promise.all(
      channels.map(async (channel) => {
        const around = await readingsAround(ctx, channel._id, args.day)
        const latest = await ctx.db
          .query('energyReadings')
          .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
          .order('desc')
          .first()
        if (latest && (lastReadingAt === null || latest.at > lastReadingAt)) {
          lastReadingAt = latest.at
        }
        return {
          _id: channel._id,
          kind: channel.kind,
          tariff: channel.tariff,
          unit: channel.unit,
          previous: point(around.previous),
          onDay: point(around.onDay),
          next: point(around.next),
        }
      }),
    )
    return {
      hasManualSource: source !== null,
      lastReadingAt,
      measured: await measuredKinds(ctx, site._id),
      channels: rows.sort(
        (a, b) =>
          CHANNEL_ORDER.indexOf(a.kind) - CHANNEL_ORDER.indexOf(b.kind) ||
          (a.tariff ?? '').localeCompare(b.tariff ?? ''),
      ),
    }
  },
})

const CHANNEL_ORDER: Doc<'energyChannels'>['kind'][] = [
  'gridImport',
  'gridExport',
  'solar',
  'gas',
  'batteryCharge',
  'batteryDischarge',
  'batterySoc',
]

/**
 * Save the readings typed for one day. All or nothing: one refused reading
 * refuses them all, so a half-saved form never spreads half the usage.
 */
export const save = mutation({
  args: {
    groupSlug: v.string(),
    day: v.string(),
    readings: v.array(
      v.object({ channelId: v.id('energyChannels'), value: v.number() }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    const at = energyReadingMoment(args.day, Date.now())
    if (at === null) throw new ConvexError(energyRefusal('readingInFuture'))
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    const { source, channels } = await manualChannels(ctx, site._id)
    const typed = new Map(channels.map((channel) => [channel._id, channel]))
    // A replacement meter (APP-721) reads from its swap day on: an earlier
    // reading belongs to the old meter and would count across the swap.
    const startsOn = new Map<string, string>()
    if (source) {
      const all = await ctx.db
        .query('energyChannels')
        .withIndex('by_source', (q) => q.eq('sourceId', source._id))
        .collect()
      for (const each of all) {
        if (each.replacedByChannelId && each.retiredAt !== undefined) {
          startsOn.set(each.replacedByChannelId, amsterdamDayOf(each.retiredAt))
        }
      }
    }

    const writes: (() => Promise<unknown>)[] = []
    const seen = new Set<string>()
    for (const reading of args.readings) {
      if (!typed.has(reading.channelId) || seen.has(reading.channelId)) {
        throw new ConvexError(energyRefusal('notFound'))
      }
      seen.add(reading.channelId)
      if ((startsOn.get(reading.channelId) ?? '') > args.day) {
        throw new ConvexError(energyRefusal('readingBeforeSwap'))
      }
      const around = await readingsAround(ctx, reading.channelId, args.day)
      const problem = checkEnergyReading(reading.value, {
        previous: around.previous?.value,
        next: around.next?.value,
      })
      if (problem === 'lowerThanPrevious') {
        throw new ConvexError(energyRefusal('readingLower'))
      }
      if (problem === 'higherThanNext') {
        throw new ConvexError(energyRefusal('readingHigher'))
      }
      if (problem) throw new ConvexError(energyRefusal('readingInvalid'))
      const existing = around.onDay
      writes.push(() =>
        existing
          ? ctx.db.patch(existing._id, {
              value: reading.value,
              at,
              enteredByUserId: user._id,
            })
          : ctx.db.insert('energyReadings', {
              groupId: group._id,
              channelId: reading.channelId,
              at,
              value: reading.value,
              enteredByUserId: user._id,
            }),
      )
    }
    for (const write of writes) await write()
    return null
  },
})

/** How many readings `recent` lists, newest first. */
export const RECENT_READINGS_LIMIT = 30

/**
 * The readings typed lately, newest first, so one typed by mistake can be
 * found and deleted. Only the meters the Group reads itself: what a connected
 * source measures is never a reading here.
 */
export const recent = query({
  args: { groupSlug: v.string() },
  returns: v.array(
    v.object({
      _id: v.id('energyReadings'),
      kind: energyChannelKindValidator,
      tariff: v.optional(energyTariffValidator),
      unit: energyUnitValidator,
      value: v.number(),
      at: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) return []
    const { channels } = await manualChannels(ctx, site._id)
    const perChannel = await Promise.all(
      channels.map(async (channel) => {
        const readings = await ctx.db
          .query('energyReadings')
          .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
          .order('desc')
          .take(RECENT_READINGS_LIMIT)
        return readings.map((reading) => ({
          _id: reading._id,
          kind: channel.kind,
          tariff: channel.tariff,
          unit: channel.unit,
          value: reading.value,
          at: reading.at,
        }))
      }),
    )
    return perChannel
      .flat()
      .sort(
        (a, b) =>
          b.at - a.at ||
          CHANNEL_ORDER.indexOf(a.kind) - CHANNEL_ORDER.indexOf(b.kind) ||
          (a.tariff ?? '').localeCompare(b.tariff ?? ''),
      )
      .slice(0, RECENT_READINGS_LIMIT)
  },
})

/**
 * Delete one typed reading (APP-714). Usage and costs follow by themselves:
 * they are worked out from the readings that remain, and the days it spread
 * over are spread again from its neighbours. Only a reading of a meter the
 * Group reads itself and still uses: one of another Group, of a connected
 * source, of a retired meter, or that is gone answers alike, as not found
 * (ADR-0009). A retired meter can come back, and deleting its old readings
 * would change past usage (APP-956).
 */
export const remove = mutation({
  args: { groupSlug: v.string(), readingId: v.id('energyReadings') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const reading = await ctx.db.get(args.readingId)
    const channel = reading ? await ctx.db.get(reading.channelId) : null
    const source = channel ? await ctx.db.get(channel.sourceId) : null
    if (
      !reading ||
      reading.groupId !== group._id ||
      channel?.groupId !== group._id ||
      source?.groupId !== group._id ||
      source.kind !== 'manual' ||
      channel.retiredAt !== undefined
    ) {
      throw new ConvexError(energyRefusal('readingNotFound'))
    }
    await ctx.db.delete(reading._id)
    return null
  },
})

/**
 * Name the meters a Group reads itself: electricity from the grid (with or
 * without an off-peak and a normal counter), what goes back to it, and gas.
 * The address gets a meter-readings source when it has none yet. A kind a
 * connected source measures whole gets no typed meter at all (APP-723): a
 * hidden one would come back on disconnect, a meter the Member never chose.
 * Once a site has typed meters, only a kind it has none of yet is added, so
 * electricity can follow once Home Assistant stops measuring it; a replaced
 * meter is `swapMeter` under Sources (APP-721), and asking again for meters
 * the site already has is refused.
 */
export const setupChannels = mutation({
  args: {
    groupSlug: v.string(),
    split: v.boolean(),
    export: v.boolean(),
    gas: v.boolean(),
    sourceLabel: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    const existing = await manualChannels(ctx, site._id)
    const measured = await measuredKinds(ctx, site._id)
    const wanted = METER_KINDS.filter(
      (kind) =>
        (kind === 'gridImport' ||
          (kind === 'gridExport' && args.export) ||
          (kind === 'gas' && args.gas)) &&
        !measured.includes(kind) &&
        !existing.channels.some((each) => each.kind === kind),
    )
    if (existing.channels.length > 0 && wanted.length === 0) {
      throw new ConvexError(energyRefusal('channelsExist'))
    }
    let sourceId = existing.source?._id
    if (!sourceId) {
      const label = args.sourceLabel.trim().slice(0, SOURCE_LABEL_LIMIT)
      if (!label) throw new ConvexError(energyRefusal('needsName'))
      sourceId = await ctx.db.insert('energySources', {
        groupId: group._id,
        siteId: site._id,
        kind: 'manual',
        label,
        status: 'ok',
        connectedByUserId: user._id,
      })
    }
    const meters: Pick<Doc<'energyChannels'>, 'kind' | 'tariff' | 'unit'>[] =
      []
    const electricity = (kind: 'gridImport' | 'gridExport') => {
      if (args.split) {
        meters.push({ kind, tariff: 't1', unit: 'kWh' })
        meters.push({ kind, tariff: 't2', unit: 'kWh' })
      } else {
        meters.push({ kind, unit: 'kWh' })
      }
    }
    if (wanted.includes('gridImport')) electricity('gridImport')
    if (wanted.includes('gridExport')) electricity('gridExport')
    if (wanted.includes('gas')) meters.push({ kind: 'gas', unit: 'm3' })
    // A meter retired because a source measures it keeps its readings and
    // comes back; a replaced one (APP-721) never does.
    const retired = (
      await ctx.db
        .query('energyChannels')
        .withIndex('by_source', (q) => q.eq('sourceId', sourceId))
        .collect()
    ).filter((each) => each.retiredReason !== 'meterSwap')
    for (const meter of meters) {
      if (retired.some((each) => energyChannelsOverlap(each, meter))) continue
      await ctx.db.insert('energyChannels', {
        groupId: group._id,
        siteId: site._id,
        sourceId,
        ...meter,
      })
    }
    // Never active next to a connected channel of the same meter (APP-495).
    await reconcileManualChannels(ctx, site._id)
    return null
  },
})

/**
 * Replace typed meters (APP-721): each old channel retires with its readings,
 * as `meterSwap`, so connecting or disconnecting a source never brings it
 * back, and a new channel of the same counter starts with the new meter's
 * first reading. The old meter's last reading is optional and counts like
 * any reading; the new one may be lower, since it is another meter. All or
 * nothing, like `save`. Any Member, as for readings.
 */
export const swapMeter = mutation({
  args: {
    groupSlug: v.string(),
    day: v.string(),
    meters: v.array(
      v.object({
        channelId: v.id('energyChannels'),
        lastValue: v.optional(v.number()),
        firstValue: v.number(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    const at = energyReadingMoment(args.day, Date.now())
    if (at === null) throw new ConvexError(energyRefusal('readingInFuture'))
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    if (args.meters.length === 0) {
      throw new ConvexError(energyRefusal('pickChannel'))
    }
    const { source, channels } = await manualChannels(ctx, site._id)
    if (!source) throw new ConvexError(energyRefusal('notFound'))
    const typed = new Map(channels.map((channel) => [channel._id, channel]))
    const replaced = (
      await ctx.db
        .query('energyChannels')
        .withIndex('by_source', (q) => q.eq('sourceId', source._id))
        .collect()
    ).filter((each) => each.retiredReason === 'meterSwap')
    if (replaced.length + args.meters.length > ENERGY_REPLACED_METERS_MAX) {
      throw new ConvexError(energyRefusal('tooManySwaps'))
    }

    const swaps: {
      channel: Doc<'energyChannels'>
      last?: { value: number; onDay: Doc<'energyReadings'> | null }
      firstValue: number
    }[] = []
    const seen = new Set<string>()
    for (const meter of args.meters) {
      const channel = typed.get(meter.channelId)
      if (!channel || seen.has(meter.channelId)) {
        throw new ConvexError(energyRefusal('notFound'))
      }
      seen.add(meter.channelId)
      const around = await readingsAround(ctx, channel._id, args.day)
      // The old meter stops on that day: nothing it read can come after.
      if (around.next) throw new ConvexError(energyRefusal('swapBeforeReading'))
      if (checkEnergyReading(meter.firstValue) !== null) {
        throw new ConvexError(energyRefusal('readingInvalid'))
      }
      if (meter.lastValue !== undefined) {
        const problem = checkEnergyReading(meter.lastValue, {
          previous: around.previous?.value,
        })
        if (problem === 'lowerThanPrevious') {
          throw new ConvexError(energyRefusal('readingLower'))
        }
        if (problem) throw new ConvexError(energyRefusal('readingInvalid'))
      }
      swaps.push({
        channel,
        ...(meter.lastValue === undefined
          ? {}
          : { last: { value: meter.lastValue, onDay: around.onDay } }),
        firstValue: meter.firstValue,
      })
    }

    for (const { channel, last, firstValue } of swaps) {
      if (last) {
        if (last.onDay) {
          await ctx.db.patch(last.onDay._id, {
            value: last.value,
            at,
            enteredByUserId: user._id,
          })
        } else {
          await ctx.db.insert('energyReadings', {
            groupId: group._id,
            channelId: channel._id,
            at,
            value: last.value,
            enteredByUserId: user._id,
          })
        }
      }
      const replacement = await ctx.db.insert('energyChannels', {
        groupId: group._id,
        siteId: site._id,
        sourceId: source._id,
        kind: channel.kind,
        ...(channel.tariff ? { tariff: channel.tariff } : {}),
        unit: channel.unit,
      })
      await ctx.db.insert('energyReadings', {
        groupId: group._id,
        channelId: replacement,
        at,
        value: firstValue,
        enteredByUserId: user._id,
      })
      await ctx.db.patch(channel._id, {
        retiredAt: at,
        retiredReason: 'meterSwap',
        replacedByChannelId: replacement,
      })
    }
    return null
  },
})
