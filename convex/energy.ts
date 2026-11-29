/**
 * Energy: what a Group's home uses, produces and pays (APP-491, ADR-0051).
 *
 * The Module's shell (APP-492): the Group's address and the source it starts
 * with, and renaming or removing that address (APP-579). Readings, usage,
 * contracts, Home Assistant and prices each have their own `energy*.ts`
 * beside this file.
 *
 * Every function is Group-scoped and authorises through the Group the caller
 * names (ADR-0031). A House or site in another Group answers like one that
 * does not exist (ADR-0009). A source's `secret` never leaves this file: the
 * shapes below name every field they return.
 */
import { checkEnergySiteName, primaryEnergySite } from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { mutation, type QueryCtx, query } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import {
  energySourceKindValidator,
  energySourceStatusValidator,
} from './lib/energy'
import { findInGroup, requireGroupBySlug } from './lib/groupAccess'
import { purgeChildrenPage } from './lib/groupCascade'
import { nextOrder } from './lib/order'

/** A source as a Member may see it: never its token. */
const sourceSummaryValidator = v.object({
  _id: v.id('energySources'),
  kind: energySourceKindValidator,
  label: v.string(),
  status: energySourceStatusValidator,
  lastSyncedAt: v.optional(v.number()),
  lastError: v.optional(v.string()),
})

/** Longest label a source is saved with ("Home Assistant thuis"). */
const SOURCE_LABEL_LIMIT = 60

/**
 * The address the Module opens on, with its sources, or `null` while the
 * Group has none, which is the empty Module's cue (ADR-0022).
 */
export const overview = query({
  args: { groupSlug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      site: v.object({
        _id: v.id('energySites'),
        name: v.string(),
        houseId: v.optional(v.id('houses')),
      }),
      sources: v.array(sourceSummaryValidator),
    }),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const sites = await ctx.db
      .query('energySites')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    const site = primaryEnergySite(sites)
    if (!site) return null
    const sources = await ctx.db
      .query('energySources')
      .withIndex('by_site', (q) => q.eq('siteId', site._id))
      .collect()
    return {
      site: { _id: site._id, name: site.name, houseId: site.houseId },
      sources: sources.map((source) => ({
        _id: source._id,
        kind: source.kind,
        label: source.label,
        status: source.status,
        lastSyncedAt: source.lastSyncedAt,
        lastError: source.lastError,
      })),
    }
  },
})

/**
 * Add an address: the empty Module's form. Meter readings are a full source
 * (ADR-0051), so choosing them saves that source at once, labelled in the
 * Member's own language. Home Assistant is only a choice until it is
 * connected (APP-495): nothing is saved for it, because a source without a
 * connection would read as one.
 */
export const createSite = mutation({
  args: {
    groupSlug: v.string(),
    name: v.string(),
    houseId: v.optional(v.id('houses')),
    source: v.union(
      v.object({ kind: v.literal('homeAssistant') }),
      v.object({ kind: v.literal('manual'), label: v.string() }),
    ),
  },
  returns: v.id('energySites'),
  handler: async (ctx, args) => {
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    const checked = checkEnergySiteName(args.name)
    if ('problem' in checked) {
      throw new ConvexError(energyRefusal(checked.problem))
    }
    if (
      args.houseId &&
      !(await findInGroup(ctx, args.groupSlug, args.houseId))
    ) {
      throw new ConvexError(energyRefusal('houseNotFound'))
    }

    // The screen always sends its own word for the source; only another
    // client could send none, and the source would have no name to show.
    const manualLabel =
      args.source.kind === 'manual'
        ? args.source.label.trim().slice(0, SOURCE_LABEL_LIMIT)
        : ''
    if (args.source.kind === 'manual' && !manualLabel) {
      throw new ConvexError(energyRefusal('needsName'))
    }

    const sites = await ctx.db
      .query('energySites')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    // One address per Group until more are designed (APP-579): two Members
    // saving at once would otherwise each add one, and the Module shows only
    // the first.
    if (sites.length > 0) throw new ConvexError(energyRefusal('siteExists'))
    const siteId = await ctx.db.insert('energySites', {
      groupId: group._id,
      name: checked.name,
      houseId: args.houseId,
      createdByUserId: user._id,
      order: nextOrder(sites),
    })

    if (args.source.kind === 'manual') {
      await ctx.db.insert('energySources', {
        groupId: group._id,
        siteId,
        kind: 'manual',
        label: manualLabel,
        status: 'ok',
        connectedByUserId: user._id,
      })
    }
    return siteId
  },
})

/**
 * The address sheet (APP-579): what it is called, the House it is linked to,
 * and whether the caller may remove it, which is for admins.
 */
export const address = query({
  args: { groupSlug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id('energySites'),
      name: v.string(),
      houseId: v.optional(v.id('houses')),
      canRemove: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const { group, role } = await requireGroupBySlug(ctx, args.groupSlug)
    const sites = await ctx.db
      .query('energySites')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    const site = primaryEnergySite(sites)
    if (!site) return null
    return {
      _id: site._id,
      name: site.name,
      houseId: site.houseId,
      canRemove: role === 'admin',
    }
  },
})

/**
 * Rename the address or change its House link; any Member may (APP-579).
 * `houseId: null` clears the link.
 */
export const updateSite = mutation({
  args: {
    groupSlug: v.string(),
    siteId: v.id('energySites'),
    name: v.string(),
    houseId: v.union(v.id('houses'), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.siteId)
    if (!found) throw new ConvexError(energyRefusal('notFound'))
    const checked = checkEnergySiteName(args.name)
    if ('problem' in checked) {
      throw new ConvexError(energyRefusal(checked.problem))
    }
    if (
      args.houseId &&
      !(await findInGroup(ctx, args.groupSlug, args.houseId))
    ) {
      throw new ConvexError(energyRefusal('houseNotFound'))
    }
    await ctx.db.patch(args.siteId, {
      name: checked.name,
      houseId: args.houseId ?? undefined,
    })
    return null
  },
})

/**
 * Hourly values and typed readings the confirmation counts exactly. Past
 * these it says "more than": a query reads at most some 32,000 rows, and a
 * year of seven hourly channels is twice that.
 */
const HOURS_COUNTED = 20_000
const READINGS_COUNTED = 5_000

async function countUpTo(
  ctx: QueryCtx,
  table: 'energyIntervals' | 'energyReadings',
  channelIds: Id<'energyChannels'>[],
  limit: number,
): Promise<{ count: number; more: boolean }> {
  let count = 0
  for (const channelId of channelIds) {
    const rows =
      table === 'energyIntervals'
        ? await ctx.db
            .query('energyIntervals')
            .withIndex('by_channel_hour', (q) => q.eq('channelId', channelId))
            .take(limit - count + 1)
        : await ctx.db
            .query('energyReadings')
            .withIndex('by_channel_at', (q) => q.eq('channelId', channelId))
            .take(limit - count + 1)
    count += rows.length
    if (count > limit) return { count: limit, more: true }
  }
  return { count, more: false }
}

/**
 * What removing the address deletes, for the confirmation to list (APP-579):
 * its sources by name, its channels with their values, contracts, the price
 * source, panels and batteries. Admins only, as removing is.
 */
export const removal = query({
  args: { groupSlug: v.string(), siteId: v.id('energySites') },
  returns: v.union(
    v.null(),
    v.object({
      name: v.string(),
      sources: v.array(v.string()),
      channels: v.number(),
      hours: v.object({ count: v.number(), more: v.boolean() }),
      readings: v.object({ count: v.number(), more: v.boolean() }),
      contracts: v.number(),
      priceFeed: v.boolean(),
      solar: v.number(),
      batteries: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const found = await findInGroup(ctx, args.groupSlug, args.siteId)
    if (!found) return null
    if (found.role !== 'admin') {
      throw new ConvexError(energyRefusal('adminOnly'))
    }
    const [sources, channels, contracts, feeds, assets] = await Promise.all([
      ctx.db
        .query('energySources')
        .withIndex('by_site', (q) => q.eq('siteId', args.siteId))
        .collect(),
      ctx.db
        .query('energyChannels')
        .withIndex('by_site', (q) => q.eq('siteId', args.siteId))
        .collect(),
      ctx.db
        .query('energyContracts')
        .withIndex('by_site_validFrom', (q) => q.eq('siteId', args.siteId))
        .collect(),
      ctx.db
        .query('energyPriceFeeds')
        .withIndex('by_site', (q) => q.eq('siteId', args.siteId))
        .collect(),
      ctx.db
        .query('energyAssets')
        .withIndex('by_site', (q) => q.eq('siteId', args.siteId))
        .collect(),
    ])
    const channelIds = channels.map((each) => each._id)
    return {
      name: found.doc.name,
      sources: sources.map((each) => each.label),
      channels: channels.length,
      hours: await countUpTo(ctx, 'energyIntervals', channelIds, HOURS_COUNTED),
      readings: await countUpTo(
        ctx,
        'energyReadings',
        channelIds,
        READINGS_COUNTED,
      ),
      contracts: contracts.length,
      priceFeed: feeds.length > 0,
      solar: assets.filter((each) => each.kind === 'solar').length,
      batteries: assets.filter((each) => each.kind === 'battery').length,
    }
  },
})

/**
 * Remove the address and all of its energy data, for everyone in the Group
 * (APP-579). Admins only, and never through a connected app: it cannot be
 * undone.
 *
 * The address goes here, with a first page of its rows; the rest follow a
 * page per step (`cascade.purgeChildren`). Every Energy read resolves the
 * address first, so nothing reaches them meanwhile, and the Module shows its
 * empty state at once.
 */
export const removeSite = mutation({
  args: { groupSlug: v.string(), siteId: v.id('energySites') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await rejectConnectedApps(ctx)
    const found = await findInGroup(ctx, args.groupSlug, args.siteId)
    if (!found) throw new ConvexError(energyRefusal('notFound'))
    if (found.role !== 'admin') {
      throw new ConvexError(energyRefusal('adminOnly'))
    }
    await ctx.db.delete(args.siteId)
    await purgeChildrenPage(ctx, { table: 'energySites', id: args.siteId }, [])
    return null
  },
})
