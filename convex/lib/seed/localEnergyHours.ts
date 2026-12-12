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

/**
 * A year and ten days, so the last days have the same days a year earlier to
 * compare with. One run without a gap: Usage counts everything between a
 * channel's first and last hour as measured (`measuredSpan`), so a month
 * without hours in between would drop its typed readings and show nothing.
 */
const DAYS = 375

/** Hours one step writes, for every channel: at most 500 rows. */
export const LOCAL_ENERGY_HOURS_PER_STEP = 125

export type LocalEnergyKind = 'gridImport' | 'gridExport' | 'solar' | 'gas'
const KINDS: LocalEnergyKind[] = ['gridImport', 'gridExport', 'solar', 'gas']

/**
 * Refuses everywhere but on a backend running on this machine.
 *
 * Convex sets `CONVEX_CLOUD_URL` itself, on every deployment: a cloud one has
 * an https `.convex.cloud` address. A deployment admin can override it, for a
 * custom domain. The check stays safe: a custom domain is no loopback address
 * either, and an admin who sets one on purpose can already write any data.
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

/**
 * A channel's hours to write, oldest first, up to the last whole hour before
 * `now`. Solar starts at the first typed reading instead of `DAYS` ago: the
 * typed readings have export but no solar, and a month with only those counts
 * as less than nothing used, which the year chart shows as no bar.
 */
export function localEnergyHours(
  kind: LocalEnergyKind,
  now: number,
  firstReadingAt: number,
): number[] {
  const end = Math.floor(now / HOUR_MS) * HOUR_MS
  const from =
    kind === 'solar'
      ? Math.floor(firstReadingAt / HOUR_MS) * HOUR_MS
      : end - DAYS * DAY_MS
  return Array.from(
    { length: (end - from) / HOUR_MS },
    (_, index) => from + index * HOUR_MS,
  )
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
  // The seed inserts each meter's readings oldest first.
  const firstReading = await ctx.db
    .query('energyReadings')
    .withIndex('by_group', (q) => q.eq('groupId', source.groupId))
    .first()
  if (!firstReading) throw new Error('The Sample household has no readings')
  let rows = 0
  for (const channel of channels) {
    const kind = channel.kind as LocalEnergyKind
    const hours = localEnergyHours(kind, now, firstReading.at).slice(
      offset,
      offset + LOCAL_ENERGY_HOURS_PER_STEP,
    )
    rows += hours.length
    for (const hourStart of hours) {
      await ctx.db.insert('energyIntervals', {
        groupId: channel.groupId,
        channelId: channel._id,
        hourStart,
        amount: localEnergyAmount(kind, hourStart),
        estimated: false,
      })
    }
  }
  return rows
}
