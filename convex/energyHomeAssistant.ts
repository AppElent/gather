'use node'

/**
 * The actions that talk to a Group's Home Assistant (APP-495): test and save
 * a connection, and read its hourly statistics.
 *
 * In Node, because Home Assistant gives statistics over a WebSocket only and
 * Convex's default runtime has no client for one; Node's also lets the
 * connection refuse a private address at the moment it resolves.
 *
 * Read-only: see `lib/homeAssistant.ts`. The token never leaves the server:
 * no action returns it, and it is in no scheduled argument.
 */
import {
  ENERGY_CHANNEL_ORDER,
  energyChannelsOverlap,
  energyProposals,
  energyStatisticStale,
  haStatisticFits,
  hourlyAmountsFromSums,
  hourlyLevels,
  readHaHours,
  readHaStatistics,
} from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, type Infer, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { action, internalAction } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { energyChannelKindValidator, energyTariffValidator } from './lib/energy'
import { HISTORY_MS } from './lib/energyChannelLimit'
import { pacedWrite } from './lib/energyWritePace'
import { connectHomeAssistant, HomeAssistantError } from './lib/homeAssistant'
import { homeAssistantOrigin } from './lib/homeAssistantUrl'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const sumsValidator = v.array(
  v.object({ statisticId: v.string(), sum: v.number() }),
)
/** No more than a month of hours per question. */
const WINDOW_MS = 31 * DAY_MS
/** Rows per mutation: far under Convex's limits, and quick to retry. */
const ROWS_PER_WRITE = 500
/** A Node action has ten minutes; a longer import goes on in a new run. */
const RUN_MS = 5 * 60_000
const TOKEN_LIMIT = 1000
/** Sensors offered to pick from; a large home has a few hundred. */
const STATISTICS_LIMIT = 1000

const proposalValidator = v.object({
  kind: energyChannelKindValidator,
  tariff: v.optional(energyTariffValidator),
  statisticId: v.string(),
  available: v.boolean(),
  /** What the switch starts at. */
  on: v.boolean(),
  /** Another source's label, when it already supplies this channel. */
  suppliedBy: v.union(v.string(), v.null()),
  /** Not on Home Assistant's Energy dashboard: an admin added it (APP-720). */
  added: v.boolean(),
})

const testedValidator = v.object({
  version: v.string(),
  /** False while Home Assistant has no Energy dashboard set up. */
  hasDashboard: v.boolean(),
  proposals: v.array(proposalValidator),
  statistics: v.array(
    v.object({
      id: v.string(),
      name: v.union(v.string(), v.null()),
      measure: v.union(
        v.literal('energy'),
        v.literal('volume'),
        v.literal('percent'),
      ),
    }),
  ),
})

const connectionArgs = {
  groupSlug: v.string(),
  address: v.string(),
  /** Left out to keep the stored token, for an unchanged address only. */
  token: v.optional(v.string()),
}

type Stored = { baseUrl: string | null; secret: string | null }

/**
 * The address and token to use. The stored token goes only to the address it
 * was stored for: otherwise anyone who may edit the address could point it at
 * a server of their own and read the token there.
 */
function connectionOf(
  args: { address: string; token?: string },
  stored: Stored,
): { origin: string; token: string } {
  const checked = homeAssistantOrigin(args.address)
  if ('problem' in checked) {
    throw new ConvexError(energyRefusal(checked.problem))
  }
  const typed = args.token?.trim()
  if (typed) {
    if (typed.length > TOKEN_LIMIT || /\s/.test(typed)) {
      throw new ConvexError(energyRefusal('sourceBadToken'))
    }
    return { origin: checked.origin, token: typed }
  }
  if (!stored.secret || stored.baseUrl !== checked.origin) {
    throw new ConvexError(energyRefusal('tokenNeeded'))
  }
  return { origin: checked.origin, token: stored.secret }
}

function connectRefusal(error: unknown): unknown {
  if (!(error instanceof HomeAssistantError)) return error
  const code = {
    unreachable: 'sourceUnreachable',
    notHomeAssistant: 'sourceNotHomeAssistant',
    badToken: 'sourceBadToken',
    syncFailed: 'sourceRefused',
  } as const
  return new ConvexError(energyRefusal(code[error.problem]))
}

/** Step 1: whether it answers, and the channels it proposes. Saves nothing. */
export const test = action({
  args: connectionArgs,
  returns: testedValidator,
  handler: async (ctx, args): Promise<Infer<typeof testedValidator>> => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const context = await ctx.runQuery(internal.energySources.connectContext, {
      groupSlug: args.groupSlug,
    })
    const { origin, token } = connectionOf(args, context)
    try {
      const client = await connectHomeAssistant(origin, token)
      try {
        const preferences = await client.energyPreferences()
        const statistics = readHaStatistics(await client.statistics())
        const proposals = energyProposals(preferences, statistics).map(
          (proposal) => ({ ...proposal, existing: false, added: false }),
        )
        // Editing: what is connected now wins from what is proposed. A
        // dashboard row matches its own statistic first, then one of its kind
        // and tariff (another sensor was picked); what matches no dashboard
        // row was added by an admin (APP-720).
        const taken = new Set<number>()
        const matched = new Map<(typeof context.own)[number], number>()
        const claim = (
          match: (
            proposal: (typeof proposals)[number],
            own: (typeof context.own)[number],
          ) => boolean,
        ) => {
          for (const own of context.own) {
            if (!own.externalRef || matched.has(own)) continue
            const at = proposals.findIndex(
              (each, index) =>
                !taken.has(index) &&
                each.kind === own.kind &&
                each.tariff === own.tariff &&
                match(each, own),
            )
            if (at < 0) continue
            taken.add(at)
            matched.set(own, at)
          }
        }
        claim((each, own) => each.statisticId === own.externalRef)
        claim(() => true)
        for (const own of context.own) {
          if (!own.externalRef) continue
          const available = statistics.some(
            (each) =>
              each.id === own.externalRef && haStatisticFits(each, own.kind),
          )
          const at = matched.get(own)
          const row = {
            kind: own.kind,
            ...(own.tariff ? { tariff: own.tariff } : {}),
            statisticId: own.externalRef,
            available,
            fromDashboard: true,
            existing: true,
            added: at === undefined,
          }
          if (at === undefined) proposals.push(row)
          else proposals[at] = row
        }
        proposals.sort(
          (a, b) =>
            ENERGY_CHANNEL_ORDER.indexOf(a.kind) -
              ENERGY_CHANNEL_ORDER.indexOf(b.kind) ||
            (a.tariff ?? '').localeCompare(b.tariff ?? ''),
        )
        const editing = context.own.length > 0
        return {
          version: client.version,
          hasDashboard: preferences !== null,
          proposals: proposals.map(
            ({ kind, tariff, statisticId, available, added, ...each }) => {
              const supplier = context.others.find((other) =>
                energyChannelsOverlap(other, { kind, tariff }),
              )
              return {
                kind,
                ...(tariff ? { tariff } : {}),
                statisticId,
                available,
                added,
                on: editing
                  ? each.existing
                  : available && each.fromDashboard && !supplier,
                suppliedBy: supplier?.label ?? null,
              }
            },
          ),
          statistics: statistics
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, STATISTICS_LIMIT),
        }
      } finally {
        client.close()
      }
    } catch (error) {
      throw connectRefusal(error)
    }
  },
})

/** Step 2: save the connection and its channels, and start reading. */
export const connect = action({
  args: {
    ...connectionArgs,
    channels: v.array(
      v.object({
        kind: energyChannelKindValidator,
        tariff: v.optional(energyTariffValidator),
        statisticId: v.string(),
      }),
    ),
    history: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const context = await ctx.runQuery(internal.energySources.connectContext, {
      groupSlug: args.groupSlug,
    })
    const { origin, token } = connectionOf(args, context)
    try {
      const client = await connectHomeAssistant(origin, token)
      try {
        const known = new Map(
          readHaStatistics(await client.statistics()).map((each) => [
            each.id,
            each,
          ]),
        )
        for (const channel of args.channels) {
          const statistic = known.get(channel.statisticId)
          if (!statistic || !haStatisticFits(statistic, channel.kind)) {
            throw new ConvexError(energyRefusal('statisticNotFound'))
          }
        }
      } finally {
        client.close()
      }
    } catch (error) {
      throw connectRefusal(error)
    }
    await ctx.runMutation(internal.energySources.saveConnection, {
      groupSlug: args.groupSlug,
      baseUrl: origin,
      secret: token,
      channels: args.channels,
      storedToken: !args.token?.trim(),
      ...(args.history
        ? {
            historyFrom:
              Math.floor(Date.now() / HOUR_MS) * HOUR_MS - HISTORY_MS,
          }
        : {}),
    })
    return null
  },
})

type Plan = {
  channelId: Id<'energyChannels'>
  kind: (typeof ENERGY_CHANNEL_ORDER)[number]
  statisticId: string
  from: number
}

/**
 * Read one source's new hours. With `historyFrom` every channel is read from
 * there instead of from its last stored hour, and what does not finish is tried
 * again (`beginSync`). `readFrom` is how far an earlier run of it came.
 */
export const syncSource = internalAction({
  args: {
    sourceId: v.id('energySources'),
    historyFrom: v.optional(v.number()),
    /** Statistics that still need `historyFrom`; omitted means every channel. */
    historyFor: v.optional(v.array(v.string())),
    /** Statistics that were missing in an earlier continuation of this run. */
    missed: v.optional(v.array(v.string())),
    attempt: v.optional(v.number()),
    /** The import this run belongs to (`IMPORT_MS`). */
    importId: v.optional(v.id('_scheduled_functions')),
    readFrom: v.optional(v.number()),
    /** The last sums an earlier run read, to carry on from. */
    sums: v.optional(sumsValidator),
    incomplete: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const plan = await ctx.runMutation(internal.energySources.beginSync, {
      sourceId: args.sourceId,
      ...(args.historyFrom === undefined || !args.importId
        ? {}
        : {
            history: {
              from: args.historyFrom,
              attempt: args.attempt ?? 0,
              importId: args.importId,
              ...(args.historyFor !== undefined
                ? { historyFor: args.historyFor }
                : {}),
            },
          }),
    })
    if (!plan) return null
    const startedAt = Date.now()
    const { retryId } = plan
    let incomplete = args.incomplete ?? false
    const finish = (
      problem: HomeAssistantError['problem'] | 'statisticMissing' | 'syncFailed' | null,
      missing: string[] = [],
      options: {
        retry?: { historyFrom: number; attempt: number; historyFor: string[] }
        done?: boolean
        stale?: string[]
      } = {},
    ) =>
      ctx.runMutation(internal.energySources.finishSync, {
        sourceId: args.sourceId,
        baseUrl: plan.baseUrl,
        secret: plan.secret,
        problem,
        missing,
        ...(options.stale?.length ? { stale: options.stale } : {}),
        ...(args.importId ? { importId: args.importId } : {}),
        ...(retryId ? { retryId } : {}),
        ...(options.retry ? { retry: options.retry } : {}),
        done: options.done ?? (problem === null && !incomplete),
      })

    // The hour still running has no statistic yet.
    const end = Math.floor(Date.now() / HOUR_MS) * HOUR_MS
    let client: Awaited<ReturnType<typeof connectHomeAssistant>> | null = null
    try {
      client = await connectHomeAssistant(plan.baseUrl, plan.secret)
      const known = new Map(
        readHaStatistics(await client.statistics()).map((each) => [
          each.id,
          each,
        ]),
      )
      const missing: string[] = []
      const channels: (Plan & { baseline: number | null; newest: number })[] =
        []
      for (const channel of plan.channels) {
        const statistic = known.get(channel.statisticId)
        if (!statistic || !haStatisticFits(statistic, channel.kind)) {
          missing.push(channel.statisticId)
          continue
        }
        const historyFrom =
          args.historyFrom !== undefined &&
          (args.historyFor === undefined ||
            args.historyFor.includes(channel.statisticId))
            ? args.historyFrom
            : undefined
        // The hour before is the baseline of the first one asked for.
        channels.push({
          ...channel,
          from:
            historyFrom !== undefined
              ? (args.readFrom ?? historyFrom - HOUR_MS)
              : channel.from,
          baseline:
            args.sums?.find((each) => each.statisticId === channel.statisticId)
              ?.sum ?? null,
          // The last stored hour, until Home Assistant answers a newer one.
          newest: channel.from,
        })
      }

      let write: { channel: Plan; hour: { hourStart: number; amount: number } }[] = []
      const flush = async (): Promise<boolean> => {
        if (write.length === 0) return true
        const batches = new Map<
          string,
          {
            channelId: Id<'energyChannels'>
            statisticId: string
            hours: { hourStart: number; amount: number }[]
          }
        >()
        for (const { channel, hour } of write) {
          const batch = batches.get(channel.channelId) ?? {
            channelId: channel.channelId,
            statisticId: channel.statisticId,
            hours: [],
          }
          batch.hours.push(hour)
          batches.set(channel.channelId, batch)
        }
        const rows = write.length
        write = []
        const stored = await pacedWrite(rows, () =>
          ctx.runMutation(internal.energySources.storeIntervals, {
            sourceId: args.sourceId,
            baseUrl: plan.baseUrl,
            batches: [...batches.values()],
            ...(args.importId ? { importId: args.importId } : {}),
          }),
        )
        if (stored === 'partly') incomplete = true
        return stored !== 'stop'
      }

      let from = Math.min(end, ...channels.map((each) => each.from))
      while (from < end) {
        const to = Math.min(end, from + WINDOW_MS)
        const asked = channels.filter((each) => each.from < to)
        const answer = await client.hourly(
          asked.map((each) => each.statisticId),
          from,
          to,
        )
        for (const channel of asked) {
          const hours = readHaHours(answer[channel.statisticId]).filter(
            (each) => each.hourStart >= channel.from && each.hourStart < to,
          )
          let amounts: { hourStart: number; amount: number }[]
          if (channel.kind === 'batterySoc') {
            amounts = hourlyLevels(hours)
          } else {
            const read = hourlyAmountsFromSums(hours, channel.baseline)
            amounts = read.amounts
            channel.baseline = read.baseline
          }
          for (const hour of amounts) {
            channel.newest = Math.max(channel.newest, hour.hourStart)
            write.push({ channel, hour })
            if (write.length >= ROWS_PER_WRITE && !(await flush())) return null
          }
        }
        if (!(await flush())) return null
        from = to
        const allMissing = [...new Set([...(args.missed ?? []), ...missing])]
        if (
          retryId &&
          args.importId &&
          args.historyFrom !== undefined &&
          from < end &&
          Date.now() - startedAt > RUN_MS
        ) {
          await ctx.runMutation(internal.energySources.continueImport, {
            sourceId: args.sourceId,
            importId: args.importId,
            retryId,
            historyFrom: args.historyFrom,
            attempt: args.attempt ?? 0,
            readFrom: from,
            sums: channels.flatMap(({ statisticId, baseline }) =>
              baseline === null ? [] : [{ statisticId, sum: baseline }],
            ),
            incomplete,
            ...(args.historyFor !== undefined
              ? { historyFor: args.historyFor }
              : {}),
            ...(allMissing.length > 0 ? { missed: allMissing } : {}),
          })
          return null
        }
      }
      // Every present channel finished its history read, so the retry only
      // needs `historyFrom` for statistics missing in this or an earlier slice.
      const allMissing = [...new Set([...(args.missed ?? []), ...missing])]
      const nextHistoryFor =
        args.historyFor !== undefined
          ? allMissing.filter((id) => args.historyFor?.includes(id))
          : allMissing
      const narrowed =
        !incomplete &&
        allMissing.length > 0 &&
        retryId !== undefined &&
        args.importId !== undefined &&
        args.historyFrom !== undefined &&
        (args.historyFor === undefined ||
          nextHistoryFor.length < args.historyFor.length)
      // A sensor that stopped reporting keeps its statistic, so it is not
      // missing; the source stays `ok` and says so (APP-728).
      const stale = channels
        .filter((each) => energyStatisticStale(each.kind, each.newest, end))
        .map((each) => each.statisticId)
      await finish(missing.length ? 'statisticMissing' : null, missing, {
        stale,
        done: missing.length === 0 && !incomplete && allMissing.length === 0,
        retry:
          narrowed && args.historyFrom !== undefined
            ? {
                historyFrom: args.historyFrom,
                attempt: args.attempt ?? 0,
                historyFor: nextHistoryFor,
              }
            : undefined,
      })
    } catch (error) {
      // Not Home Assistant's doing: a failed write. Convex reports it, and
      // the next sync, or the import's next try, starts again.
      const problem =
        error instanceof HomeAssistantError ? error.problem : 'syncFailed'
      await finish(problem)
      if (!(error instanceof HomeAssistantError)) throw error
    } finally {
      client?.close()
    }
    return null
  },
})

/**
 * Read one source's last days again and write what Home Assistant corrected
 * (`LOOKBACK_MS`). It says nothing about the connection: a problem here is the
 * hourly sync's to report, and the next day's pass reads the same days.
 */
export const lookbackSource = internalAction({
  args: { sourceId: v.id('energySources') },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const plan = await ctx.runQuery(internal.energySources.beginLookback, {
      sourceId: args.sourceId,
      now: Math.floor(Date.now() / HOUR_MS) * HOUR_MS,
    })
    if (!plan) return null
    let client: Awaited<ReturnType<typeof connectHomeAssistant>> | null = null
    try {
      client = await connectHomeAssistant(plan.baseUrl, plan.secret)
      const known = new Map(
        readHaStatistics(await client.statistics()).map((each) => [
          each.id,
          each,
        ]),
      )
      const channels = plan.channels.filter((channel) => {
        const statistic = known.get(channel.statisticId)
        return statistic && haStatisticFits(statistic, channel.kind)
      })
      if (channels.length === 0) return null
      const answer = await client.hourly(
        channels.map((each) => each.statisticId),
        Math.min(...channels.map((each) => each.from)),
        Math.max(...channels.map((each) => each.to)),
      )
      for (const channel of channels) {
        const read = readHaHours(answer[channel.statisticId]).filter(
          (each) =>
            each.hourStart >= channel.from && each.hourStart < channel.to,
        )
        let hours: { hourStart: number; amount: number; after: number }[]
        if (channel.kind === 'batterySoc') {
          // A level counts from nothing.
          hours = hourlyLevels(read).map((each) => ({
            ...each,
            after: each.hourStart,
          }))
        } else {
          const sums = read.filter((each) => each.sum !== null)
          // The first is the baseline, so each amount follows its own index.
          hours = hourlyAmountsFromSums(sums, null).amounts.map(
            (each, index) => ({
              ...each,
              after: sums[index]?.hourStart ?? each.hourStart,
            }),
          )
        }
        if (hours.length === 0) continue
        await pacedWrite(hours.length, () =>
          ctx.runMutation(internal.energySources.storeCorrections, {
            sourceId: args.sourceId,
            baseUrl: plan.baseUrl,
            channelId: channel.channelId,
            statisticId: channel.statisticId,
            hours,
          }),
        )
      }
    } catch (error) {
      if (!(error instanceof HomeAssistantError)) throw error
    } finally {
      client?.close()
    }
    return null
  },
})
