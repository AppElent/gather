/**
 * The cheapest-hours push (APP-499): once tomorrow's prices are all in, each
 * Member who turned it on hears the cheapest block of hours, at most once a
 * day, and nothing on a day the prices do not arrive.
 *
 * The setting is one person's in one Group (`memberships.energyCheapestPush`;
 * absent means off). `energyPrices.storeDay` calls `announceTomorrow` in the
 * transaction that first completes tomorrow for a price source, and it decides
 * there which addresses those prices are the ones Prices shows:
 *
 * - an account feed's prices: that feed's address, while it is the address's
 *   price source;
 * - EnergyZero's: every address without an account feed, and those on
 *   ENTSO-E only while ENTSO-E has no tomorrow yet (Prices then falls back to
 *   EnergyZero);
 * - ENTSO-E's: its addresses, only while EnergyZero has no tomorrow yet.
 *
 * Because the two market sources decide in serialised transactions, an
 * ENTSO-E address hears from the first of them alone. Each send is scheduled
 * under `energyCheapest:<day>` and reads everything again when it goes out
 * (`queueDelivery`): the opt-in, the Group mute, the block length, the prices.
 */
import { addDays } from '@gather/core/civil-date'
import {
  amsterdamDayStart,
  DEFAULT_ENERGY_PRICE_PROVIDER,
  type EnergyPriceProvider,
  energyDayQuarters,
  isEnergyCheapestPush,
} from '@gather/core/energy'
import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  internalMutation,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { type MarketPriceProvider, marketPrices, priceFeedOf } from './lib/energyPriceRows'
import { primarySiteOf } from './lib/energyUsage'
import { requireGroupBySlug } from './lib/groupAccess'
import { energyCheapestPushValidator } from './lib/notificationFields'
import { schedule } from './lib/notifications'

/** Addresses or feeds handled per step of an announcement. */
const PER_STEP = 50

export const energyCheapestDedupeKey = (day: string) => `energyCheapest:${day}`

const sourceValidator = v.union(
  v.object({ kind: v.literal('feed'), feedId: v.id('energyPriceFeeds') }),
  v.object({ kind: v.literal('energyzero'), withEntsoe: v.boolean() }),
  v.object({ kind: v.literal('entsoe') }),
)

type Source = typeof sourceValidator.type

// -- The Member's setting -----------------------------------------------------------

/** The caller's setting in this Group, or null while it is off. */
export const mine = query({
  args: { groupSlug: v.string() },
  returns: v.union(v.null(), energyCheapestPushValidator),
  handler: async (ctx, args) => {
    const { membership } = await requireGroupBySlug(ctx, args.groupSlug)
    return membership.energyCheapestPush ?? null
  },
})

/** Turn it on with these settings, or off with null. For the caller only. */
export const setMine = mutation({
  args: {
    groupSlug: v.string(),
    setting: v.union(v.null(), energyCheapestPushValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // A personal notification setting stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { membership } = await requireGroupBySlug(ctx, args.groupSlug)
    if (args.setting && !isEnergyCheapestPush(args.setting))
      throw new ConvexError('The block is 1 to 4 hours')
    await ctx.db.patch(membership._id, {
      energyCheapestPush: args.setting ?? undefined,
    })
    return null
  },
})

// -- Announcing tomorrow --------------------------------------------------------------

async function marketDayWhole(
  ctx: QueryCtx,
  provider: MarketPriceProvider,
  day: string,
) {
  const rows = await marketPrices(
    ctx,
    provider,
    'electricity',
    amsterdamDayStart(day),
    amsterdamDayStart(addDays(day, 1)),
  )
  return rows.length === energyDayQuarters(day)
}

/**
 * Called by `storeDay` when `provider` has just completed tomorrow's
 * electricity. Decides here, in that transaction, which addresses hear of it.
 */
export async function announceTomorrow(
  ctx: MutationCtx,
  provider: EnergyPriceProvider,
  feedId: Id<'energyPriceFeeds'> | undefined,
  day: string,
): Promise<void> {
  let source: Source | null = null
  if (feedId) source = { kind: 'feed', feedId }
  else if (provider === DEFAULT_ENERGY_PRICE_PROVIDER)
    source = {
      kind: 'energyzero',
      withEntsoe: !(await marketDayWhole(ctx, 'entsoe', day)),
    }
  else if (
    provider === 'entsoe' &&
    !(await marketDayWhole(ctx, DEFAULT_ENERGY_PRICE_PROVIDER, day))
  )
    source = { kind: 'entsoe' }
  if (!source) return
  await ctx.scheduler.runAfter(0, internal.energyCheapestPush.announce, {
    day,
    source,
  })
}

/** Schedule the push for each opted-in Member of the site's Group. */
async function announceSite(
  ctx: MutationCtx,
  site: Doc<'energySites'>,
  day: string,
) {
  // One address per Group; the push is about the one Prices shows.
  const primary = await primarySiteOf(ctx, site.groupId)
  if (primary?._id !== site._id) return
  const members = await ctx.db
    .query('memberships')
    .withIndex('by_group', (q) => q.eq('groupId', site.groupId))
    .collect()
  for (const member of members) {
    if (!member.energyCheapestPush) continue
    await schedule(
      ctx,
      member.userId,
      Date.now(),
      {
        kind: 'energyCheapestHours',
        groupId: site.groupId,
        target: { type: 'energyPrices', day },
      },
      energyCheapestDedupeKey(day),
    )
  }
}

/** Whether the prices of `source` are what Prices shows for this address. */
function showsPricesOf(
  source: Source,
  feed: Doc<'energyPriceFeeds'> | null,
): boolean {
  if (source.kind === 'feed') return feed?._id === source.feedId
  if (source.kind === 'entsoe') return feed?.provider === 'entsoe'
  if (!feed || feed.provider === DEFAULT_ENERGY_PRICE_PROVIDER) return true
  return feed.provider === 'entsoe' && source.withEntsoe
}

export const announce = internalMutation({
  args: {
    day: v.string(),
    source: sourceValidator,
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { day, source } = args
    if (source.kind === 'feed') {
      const feed = await ctx.db.get(source.feedId)
      const site = feed ? await ctx.db.get(feed.siteId) : null
      if (site && showsPricesOf(source, await priceFeedOf(ctx, site._id)))
        await announceSite(ctx, site, day)
      return null
    }
    // ENTSO-E's addresses are found by their feeds; EnergyZero's are all others.
    const page =
      source.kind === 'entsoe'
        ? await ctx.db
            .query('energyPriceFeeds')
            .withIndex('by_provider', (q) => q.eq('provider', 'entsoe'))
            .paginate({ numItems: PER_STEP, cursor: args.cursor ?? null })
        : await ctx.db
            .query('energySites')
            .paginate({ numItems: PER_STEP, cursor: args.cursor ?? null })
    for (const row of page.page) {
      const site =
        source.kind === 'entsoe'
          ? await ctx.db.get((row as Doc<'energyPriceFeeds'>).siteId)
          : (row as Doc<'energySites'>)
      if (!site) continue
      const feed = await priceFeedOf(ctx, site._id)
      // An address's older ENTSO-E feed is not its source, and not a second push.
      if (source.kind === 'entsoe' && feed?._id !== row._id) continue
      if (showsPricesOf(source, feed)) await announceSite(ctx, site, day)
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.energyCheapestPush.announce, {
        day,
        source,
        cursor: page.continueCursor,
      })
    }
    return null
  },
})
