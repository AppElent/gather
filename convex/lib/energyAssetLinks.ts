/**
 * Which panels or battery a channel measures (`energyChannels.assetId`,
 * APP-922). A site with one asset of a kind ties every channel of that kind
 * to it. With two or more, the Asset row under Sources says which channel is
 * whose (APP-1011): channels keep the asset they have and a new one stays
 * untied until somebody picks one.
 */
import { ENERGY_ASSET_KIND_OF } from '@gather/core/energy'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** Tie a site's channels to its assets. Call it after either changes. */
export async function linkChannelsToAssets(
  ctx: MutationCtx,
  siteId: Id<'energySites'>,
) {
  const [assets, channels] = await Promise.all([
    ctx.db
      .query('energyAssets')
      .withIndex('by_site', (q) => q.eq('siteId', siteId))
      .collect(),
    ctx.db
      .query('energyChannels')
      .withIndex('by_site', (q) => q.eq('siteId', siteId))
      .collect(),
  ])
  await Promise.all(
    channels.map((channel) => {
      const kind = ENERGY_ASSET_KIND_OF[channel.kind]
      const ofKind = assets.filter((asset) => asset.kind === kind)
      const own = ofKind.find((asset) => asset._id === channel.assetId)
      const assetId = own?._id ?? (ofKind.length === 1 ? ofKind[0]?._id : undefined)
      return assetId === channel.assetId
        ? null
        : ctx.db.patch(channel._id, { assetId })
    }),
  )
}
