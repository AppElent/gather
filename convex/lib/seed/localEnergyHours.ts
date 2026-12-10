/**
 * Hourly energy for a local backend (APP-1395).
 *
 * The Sample household has monthly readings only, so Usage has no hours to
 * draw. This adds a connected source with four hourly channels beside them, for
 * a runtime check on a developer's own machine. Deployments that people can
 * reach never get it: `requireLocalBackend` refuses there.
 */
import { ConvexError } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** The last two and a half months, and the same weeks a year earlier. */
const STRETCHES = [
  { fromDaysAgo: 375, toDaysAgo: 335 },
  { fromDaysAgo: 75, toDaysAgo: 0 },
] as const

/** Hours one step writes, for every channel: 500 rows. */
export const LOCAL_ENERGY_HOURS_PER_STEP = 125

export type LocalEnergyKind = 'gridImport' | 'gridExport' | 'solar' | 'gas'
const KINDS: LocalEnergyKind[] = ['gridImport', 'gridExport', 'solar', 'gas']

/**
 * Refuses everywhere but on a backend running on this machine.
 *
 * Convex sets `CONVEX_CLOUD_URL` itself, on every deployment, and it cannot be
 * overridden there: a cloud deployment has an https `.convex.cloud` address.
 * `ENABLE_SAMPLE_DATA` would not do, since shared dev and previews set it.
 * A missing or unreadable address refuses too.
 */
export function requireLocalBackend() {
  let url: URL | null = null
  try {
    url = new URL(process.env.CONVEX_CLOUD_URL ?? '')
  } catch {
    // Refused below.
  }
  if (url?.protocol !== 'http:' || url.hostname !== '127.0.0.1') {
    throw new ConvexError(
      'This seed only runs on a local Convex backend (http://127.0.0.1).',
    )
  }
}

/** The hours to write, oldest first, up to the last whole hour before `now`. */
export function localEnergyHours(now: number): number[] {
  const end = Math.floor(now / HOUR_MS) * HOUR_MS
  return STRETCHES.flatMap(({ fromDaysAgo, toDaysAgo }) => {
    const from = end - fromDaysAgo * DAY_MS
    return Array.from(
      { length: (fromDaysAgo - toDaysAgo) * 24 },
      (_, index) => from + index * HOUR_MS,
    )
  })
}

/** A plausible amount: evening use, sun at midday, some days busier. */
export function localEnergyAmount(kind: LocalEnergyKind, at: number): number {
  const hour = (new Date(at).getUTCHours() + 1) % 24
  const busy = 0.8 + 0.4 * Math.abs(Math.sin(at / DAY_MS))
  const sun =
    hour > 8 && hour < 17
      ? Math.sin(((hour - 8) / 9) * Math.PI) * 1.4 * busy
      : 0
  const use = (hour > 16 && hour < 23 ? 0.9 : hour > 6 ? 0.45 : 0.2) * busy
  const amount = {
    solar: sun,
    gridImport: Math.max(0, use - sun),
    gridExport: Math.max(0, sun - use),
    gas: hour > 5 && hour < 23 ? 0.25 * busy : 0.03,
  }[kind]
  return Math.round(amount * 1000) / 1000
}

/**
 * The connected source and its channels on the Sample household's address. It
 * has no address or token, so the hourly sync passes it by. Nothing is recorded
 * in `seedRuns`: a reset destroys the Group, and these go with it.
 */
export async function addLocalEnergySource(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  now: number,
): Promise<Id<'energySources'>> {
  const site = await ctx.db
    .query('energySites')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .first()
  if (!site) throw new Error('The Sample household has no energy address')
  const sourceId = await ctx.db.insert('energySources', {
    groupId,
    siteId: site._id,
    kind: 'homeAssistant',
    label: 'Home Assistant',
    status: 'ok',
    lastSyncedAt: now,
    connectedByUserId: site.createdByUserId,
  })
  for (const kind of KINDS) {
    await ctx.db.insert('energyChannels', {
      groupId,
      siteId: site._id,
      sourceId,
      kind,
      unit: kind === 'gas' ? 'm3' : 'kWh',
    })
  }
  return sourceId
}

/**
 * Write one step of hours and say how many rows it was. Zero when there is
 * nothing left to do, also because the household was reset meanwhile: its
 * hours are being purged, and one written now would outlive it.
 */
export async function writeLocalEnergyHours(
  ctx: MutationCtx,
  sourceId: Id<'energySources'>,
  now: number,
  offset: number,
): Promise<number> {
  const source = await ctx.db.get(sourceId)
  if (!source || !(await ctx.db.get(source.groupId))) return 0
  const channels: Doc<'energyChannels'>[] = await ctx.db
    .query('energyChannels')
    .withIndex('by_source', (q) => q.eq('sourceId', sourceId))
    .collect()
  const hours = localEnergyHours(now).slice(
    offset,
    offset + LOCAL_ENERGY_HOURS_PER_STEP,
  )
  for (const channel of channels) {
    for (const hourStart of hours) {
      await ctx.db.insert('energyIntervals', {
        groupId: channel.groupId,
        channelId: channel._id,
        hourStart,
        amount: localEnergyAmount(channel.kind as LocalEnergyKind, hourStart),
        estimated: false,
      })
    }
  }
  return channels.length * hours.length
}
