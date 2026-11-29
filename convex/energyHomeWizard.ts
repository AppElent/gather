/**
 * HomeWizard as an Energy source (APP-498): the phone reads the meters on the
 * home network and hands Convex their counters. HomeWizard has only a local
 * API, so Convex never talks to a device; it keeps what a phone needs to.
 *
 * - `pair`: an admin's phone found the meters and got a token from each (a
 *   button press on the device). Stores the tokens in the source's `secret`,
 *   a row per meter, the channels they offer, and their first counters as the
 *   baseline.
 * - `localDevices`: any Member's phone gets the tokens and where the meters
 *   were last found, for its own Group only. A token reaches nothing outside
 *   the home network.
 * - `ingestLocal`: any Member's phone at home sends the counters it read. The
 *   difference from the last counter is spread over the hours in between
 *   (`homeWizardHours`): a gap loses the hourly detail, never the total.
 *
 * Data model: `designs/energy/APP-579-634-data-model.md`. All three stay in
 * the app (ADR-0046): a connected app neither pairs nor sees a token.
 */
import {
  checkHomeWizardKey,
  energyChannelsOverlap,
  HOMEWIZARD_FIELDS,
  type HomeWizardCounters,
  type HomeWizardKey,
  homeWizardChannels,
  homeWizardHours,
  homeWizardProduct,
  isHomeNetworkAddress,
  isHomeWizardSerial,
  parseHomeWizardRef,
  readHomeWizardKeys,
  writeHomeWizardKeys,
} from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, type Infer, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { type MutationCtx, mutation, query } from './_generated/server'
import { applyChannels, checkChoices, sourceOfKind } from './energySources'
import { rejectConnectedApps } from './lib/connectedApps'
import { connectedChannels } from './lib/energyManual'
import { primarySiteOf } from './lib/energyUsage'
import { requireGroupBySlug } from './lib/groupAccess'

const HOUR_MS = 3_600_000
/** A brand, so the same in every language. */
const LABEL = 'HomeWizard'
/** A P1 meter, a few kWh meters and a battery. */
const MAX_DEVICES = 8
/** Two phones at home read the same meter once: the second waits this long. */
const READ_EVERY_MS = 60_000

const countersValidator = v.object(
  Object.fromEntries(
    HOMEWIZARD_FIELDS.map((field) => [field, v.optional(v.number())]),
  ) as Record<
    (typeof HOMEWIZARD_FIELDS)[number],
    ReturnType<typeof v.optional<ReturnType<typeof v.number>>>
  >,
)

const pairedDeviceValidator = v.object({
  serial: v.string(),
  productType: v.string(),
  ip: v.string(),
  token: v.string(),
  /** SHA-256 of the certificate the device showed, lowercase hex. */
  certificate: v.string(),
  counters: countersValidator,
})

/** Only what a measurement can hold: no NaN, no negative counter. */
function cleanCounters(
  counters: Infer<typeof countersValidator>,
): HomeWizardCounters {
  const clean: HomeWizardCounters = {}
  for (const field of HOMEWIZARD_FIELDS) {
    const value = counters[field]
    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      (field !== 'state_of_charge_pct' || value <= 100)
    ) {
      clean[field] = value
    }
  }
  return clean
}

/**
 * Pair the meters a phone found: an admin only, as for every connected
 * source. Pairing again adds meters and renews their tokens; meters paired
 * before keep theirs. A channel another connected source (Home Assistant,
 * Enelogic) already measures is left out, so nothing counts twice.
 */
export const pair = mutation({
  args: { groupSlug: v.string(), devices: v.array(pairedDeviceValidator) },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { user, group, role } = await requireGroupBySlug(ctx, args.groupSlug)
    if (role !== 'admin') throw new ConvexError(energyRefusal('adminOnly'))
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    if (args.devices.length === 0 || args.devices.length > MAX_DEVICES) {
      throw new ConvexError(energyRefusal('homeWizardInvalid'))
    }
    const devices = args.devices.map((device) => {
      const serial = device.serial.toLowerCase()
      if (
        !isHomeWizardSerial(serial) ||
        !homeWizardProduct(device.productType) ||
        !isHomeNetworkAddress(device.ip) ||
        !checkHomeWizardKey(device)
      ) {
        throw new ConvexError(energyRefusal('homeWizardInvalid'))
      }
      return { ...device, serial, counters: cleanCounters(device.counters) }
    })
    if (new Set(devices.map((each) => each.serial)).size < devices.length) {
      throw new ConvexError(energyRefusal('homeWizardInvalid'))
    }

    const existing = await sourceOfKind(ctx, site._id, 'homeWizard')
    const keys: Record<string, HomeWizardKey> = {
      ...readHomeWizardKeys(existing?.secret),
    }
    for (const device of devices) {
      keys[device.serial] = {
        token: device.token,
        certificate: device.certificate,
      }
    }
    const account = {
      secret: writeHomeWizardKeys(keys),
      status: 'ok' as const,
      lastError: undefined,
      connectedByUserId: user._id,
    }
    const sourceId =
      existing?._id ??
      (await ctx.db.insert('energySources', {
        groupId: group._id,
        siteId: site._id,
        kind: 'homeWizard',
        label: LABEL,
        ...account,
      }))
    if (existing) await ctx.db.patch(existing._id, account)

    // The channels: those of meters paired before, and what the new ones
    // offer, less what another connected source measures.
    const paired = new Set(devices.map((each) => each.serial))
    const own = (
      await ctx.db
        .query('energyChannels')
        .withIndex('by_source', (q) => q.eq('sourceId', sourceId))
        .collect()
    ).filter((channel) => {
      const ref = channel.externalRef && parseHomeWizardRef(channel.externalRef)
      return (
        channel.retiredAt === undefined &&
        ref &&
        keys[ref.serial] &&
        !paired.has(ref.serial)
      )
    })
    const others = (await connectedChannels(ctx, site._id)).filter(
      (each) => each.sourceId !== sourceId,
    )
    const choices = [
      ...own.map(({ kind, tariff, externalRef }) => ({
        kind,
        tariff,
        statisticId: externalRef ?? '',
      })),
      ...devices.flatMap((device) =>
        homeWizardChannels(device.productType, device.serial, device.counters),
      ),
    ].filter(
      (choice) => !others.some((other) => energyChannelsOverlap(other, choice)),
    )
    if (choices.length === 0) {
      throw new ConvexError(energyRefusal('homeWizardCovered'))
    }
    checkChoices(choices)
    await applyChannels(ctx, {
      groupId: group._id,
      siteId: site._id,
      sourceId,
      channels: choices,
    })

    const now = Date.now()
    for (const device of devices) {
      const row = await deviceRow(ctx, sourceId, device.serial)
      const fields = { productType: device.productType, lastIp: device.ip }
      if (row) await ctx.db.patch(row._id, fields)
      else {
        await ctx.db.insert('energyHomeWizardDevices', {
          groupId: group._id,
          sourceId,
          serial: device.serial,
          ...fields,
        })
      }
    }
    // The first counters are the baseline the next read counts from.
    await storeCounters(ctx, {
      sourceId,
      userId: user._id,
      now,
      devices: devices.map(({ serial, ip, counters }) => ({
        serial,
        ip,
        counters,
      })),
      rebase: true,
    })
    // Read just now, so Sources says so and the reader's first read waits.
    await ctx.db.patch(sourceId, { lastSyncedAt: now })
    return null
  },
})

const localDeviceValidator = v.object({
  serial: v.string(),
  productType: v.string(),
  lastIp: v.union(v.string(), v.null()),
  token: v.string(),
  certificate: v.string(),
})

/**
 * What a Member's phone needs to read the Group's meters at home: per meter
 * its token, its certificate and where it was last found. Empty when the
 * address has no paired HomeWizard. The token only opens the meter on the
 * home network, which is why every Member's phone may hold it.
 */
export const localDevices = query({
  args: { groupSlug: v.string() },
  returns: v.array(localDeviceValidator),
  handler: async (ctx, args) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) return []
    const source = await sourceOfKind(ctx, site._id, 'homeWizard')
    const keys = readHomeWizardKeys(source?.secret)
    if (!source || Object.keys(keys).length === 0) return []
    const rows = await ctx.db
      .query('energyHomeWizardDevices')
      .withIndex('by_source_serial', (q) => q.eq('sourceId', source._id))
      .collect()
    return rows.flatMap((row) => {
      const key = keys[row.serial]
      if (!key) return []
      return [
        {
          serial: row.serial,
          productType: row.productType,
          lastIp: row.lastIp ?? null,
          token: key.token,
          certificate: key.certificate,
        },
      ]
    })
  },
})

/**
 * Counters a Member's phone read at home, now. The server's clock says when,
 * so a phone with its clock off cannot move hours around. A meter read less
 * than a minute ago (another phone at home) is left alone.
 */
export const ingestLocal = mutation({
  args: {
    groupSlug: v.string(),
    devices: v.array(
      v.object({ serial: v.string(), ip: v.string(), counters: countersValidator }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    const source = await sourceOfKind(ctx, site._id, 'homeWizard')
    const keys = readHomeWizardKeys(source?.secret)
    if (!source || Object.keys(keys).length === 0) {
      throw new ConvexError(energyRefusal('homeWizardNotPaired'))
    }
    if (args.devices.length > MAX_DEVICES) {
      throw new ConvexError(energyRefusal('homeWizardInvalid'))
    }
    const now = Date.now()
    const devices = []
    for (const device of args.devices) {
      const serial = device.serial.toLowerCase()
      if (!keys[serial] || !isHomeNetworkAddress(device.ip)) continue
      const row = await deviceRow(ctx, source._id, serial)
      if (!row || (row.lastReadAt ?? 0) > now - READ_EVERY_MS) continue
      devices.push({ serial, ip: device.ip, counters: cleanCounters(device.counters) })
    }
    if (devices.length === 0) return null
    await storeCounters(ctx, {
      sourceId: source._id,
      userId: user._id,
      now,
      devices,
      rebase: false,
    })
    await ctx.db.patch(source._id, {
      status: 'ok',
      lastSyncedAt: now,
      lastError: undefined,
    })
    return null
  },
})

async function deviceRow(
  ctx: MutationCtx,
  sourceId: Id<'energySources'>,
  serial: string,
) {
  return await ctx.db
    .query('energyHomeWizardDevices')
    .withIndex('by_source_serial', (q) =>
      q.eq('sourceId', sourceId).eq('serial', serial),
    )
    .first()
}

/**
 * Per channel of these meters: the hours since its last counter, and the new
 * counter as the next baseline. A channel keeps one reading, its latest: the
 * hours hold the history. A battery's charge is a level, so its hour holds
 * the latest one.
 */
async function storeCounters(
  ctx: MutationCtx,
  args: {
    sourceId: Id<'energySources'>
    userId: Id<'users'>
    now: number
    devices: { serial: string; ip: string; counters: HomeWizardCounters }[]
    /** Pairing may set a lower counter (a replaced meter); a read may not. */
    rebase: boolean
  },
) {
  const channels = (
    await ctx.db
      .query('energyChannels')
      .withIndex('by_source', (q) => q.eq('sourceId', args.sourceId))
      .collect()
  ).filter((each) => each.retiredAt === undefined)
  for (const device of args.devices) {
    let read = false
    for (const channel of channels) {
      const ref = channel.externalRef && parseHomeWizardRef(channel.externalRef)
      if (!ref || ref.serial !== device.serial) continue
      const value = device.counters[ref.field]
      if (value === undefined) continue
      read = true
      if (channel.kind === 'batterySoc') {
        await addToHour(ctx, channel, {
          hourStart: Math.floor(args.now / HOUR_MS) * HOUR_MS,
          amount: value,
          estimated: false,
          replace: true,
        })
        continue
      }
      const last = await ctx.db
        .query('energyReadings')
        .withIndex('by_channel_at', (q) => q.eq('channelId', channel._id))
        .order('desc')
        .first()
      if (last && last.at >= args.now) continue
      // A lower counter is a late or garbled read: keep the baseline, or the
      // next read counts the same stretch again.
      if (last && value < last.value && !args.rebase) continue
      if (last) {
        const spread = homeWizardHours(last, { at: args.now, value })
        for (const hour of spread.hours) {
          await addToHour(ctx, channel, {
            ...hour,
            estimated: spread.estimated,
            replace: false,
          })
        }
        await ctx.db.patch(last._id, { at: args.now, value })
      } else {
        await ctx.db.insert('energyReadings', {
          groupId: channel.groupId,
          channelId: channel._id,
          at: args.now,
          value,
        })
      }
    }
    const row = await deviceRow(ctx, args.sourceId, device.serial)
    if (row) {
      await ctx.db.patch(row._id, {
        lastIp: device.ip,
        ...(read ? { lastReadAt: args.now, lastReadByUserId: args.userId } : {}),
      })
    }
  }
}

async function addToHour(
  ctx: MutationCtx,
  channel: Doc<'energyChannels'>,
  hour: { hourStart: number; amount: number; estimated: boolean; replace: boolean },
) {
  const row = await ctx.db
    .query('energyIntervals')
    .withIndex('by_channel_hour', (q) =>
      q.eq('channelId', channel._id).eq('hourStart', hour.hourStart),
    )
    .first()
  if (!row) {
    await ctx.db.insert('energyIntervals', {
      groupId: channel.groupId,
      channelId: channel._id,
      hourStart: hour.hourStart,
      amount: hour.amount,
      estimated: hour.estimated,
    })
    return
  }
  await ctx.db.patch(row._id, {
    amount: hour.replace
      ? hour.amount
      : Math.round((row.amount + hour.amount) * 1e6) / 1e6,
    estimated: hour.replace ? false : row.estimated || hour.estimated,
  })
}
