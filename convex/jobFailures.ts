import {
  type FunctionArgs,
  type FunctionReference,
  getFunctionName,
  makeFunctionReference,
  type SchedulableFunctionReference,
} from 'convex/server'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { internalAction, internalMutation, internalQuery } from './_generated/server'

/**
 * Reports failed crons and scheduled jobs to Sentry from the deployment itself
 * (APP-1032), so no always-on forwarder is needed. Crons run their target
 * through `runCron`, which makes every run a scheduled job; the hourly
 * `report` cron reads the failed ones from `_scheduled_functions` and posts
 * each to the deployment's `SENTRY_DSN`. Without that variable it reports
 * nothing. Only the function name and the error text leave the deployment:
 * never arguments, return values, or who scheduled the job.
 *
 * Toolkit source: developer-home `standards/sentry-monitoring/examples/convex-job-failures.ts`.
 */

/** Sentry surface tag of this backend. */
export const SENTRY_APP = 'gather-convex'
/** How often `crons.ts` runs `report`. */
export const REPORT_EVERY_MS = 60 * 60 * 1000
/** Failures that completed this long ago are still read, so a late run misses none. */
const OVERLAP_MS = 10 * 60 * 1000
/**
 * Jobs created longer ago than this are not read, which bounds each run's
 * reads. A job scheduled further ahead than this is not reported when it fails.
 */
export const LOOKBACK_MS = 25 * 60 * 60 * 1000
const PAGE_SIZE = 500
const MAX_VALUE_LENGTH = 4000

/** A cron target's arguments for `runCron`, which schedules it at once. */
export function viaScheduler<
  Ref extends FunctionReference<'mutation' | 'action', 'internal'>,
>(ref: Ref, args: FunctionArgs<Ref>) {
  return { fn: getFunctionName(ref), args }
}

/** Runs a cron's target as a scheduled job, so its failure is recorded. */
export const runCron = internalMutation({
  args: { fn: v.string(), args: v.any() },
  handler: async (ctx, { fn, args }) => {
    const ref = makeFunctionReference(fn) as unknown as SchedulableFunctionReference
    await ctx.scheduler.runAfter(0, ref, args)
  },
})

export type JobFailure = {
  id: string
  name: string
  error: string
  completedTime: number
}

/** One page of the jobs created after `createdAfter` that failed after `failedAfter`. */
export const failedJobs = internalQuery({
  args: {
    createdAfter: v.number(),
    failedAfter: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { createdAfter, failedAfter, cursor }) => {
    const page = await ctx.db.system
      .query('_scheduled_functions')
      .withIndex('by_creation_time', (q) => q.gt('_creationTime', createdAfter))
      .paginate({ cursor, numItems: PAGE_SIZE })
    const failures: JobFailure[] = []
    for (const job of page.page) {
      if (job.state.kind !== 'failed') continue
      const completedTime = job.completedTime ?? job.scheduledTime
      if (completedTime <= failedAfter) continue
      failures.push({
        id: job._id,
        name: job.name,
        error: job.state.error ?? 'Unknown error',
        completedTime,
      })
    }
    return { failures, isDone: page.isDone, cursor: page.continueCursor }
  },
})

/** Posts the jobs that failed since the previous run to Sentry. */
export const report = internalAction({
  args: {},
  handler: async (ctx): Promise<number> => {
    const dsn = process.env.SENTRY_DSN
    if (!dsn) return 0
    const target = sentryTarget(dsn)
    const now = Date.now()
    const environment = process.env.SENTRY_ENVIRONMENT || 'production'
    let cursor: string | null = null
    let sent = 0
    for (;;) {
      const page: { failures: JobFailure[]; isDone: boolean; cursor: string } =
        await ctx.runQuery(internal.jobFailures.failedJobs, {
          createdAfter: now - LOOKBACK_MS,
          failedAfter: now - REPORT_EVERY_MS - OVERLAP_MS,
          cursor,
        })
      for (const failure of page.failures) {
        const event = await jobFailureEvent(failure, environment)
        const response = await fetch(target.url, {
          method: 'POST',
          headers: target.headers,
          body: envelope(event),
        })
        if (!response.ok) {
          throw new Error(`Sentry refused ${failure.name}: HTTP ${response.status}`)
        }
        sent++
      }
      if (page.isDone) return sent
      cursor = page.cursor
    }
  },
})

/** The envelope endpoint and auth header of a Sentry DSN. */
export function sentryTarget(dsn: string) {
  const url = new URL(dsn)
  const projectId = url.pathname.split('/').filter(Boolean).pop()
  if (!url.username || !projectId) throw new Error('SENTRY_DSN is not a Sentry DSN.')
  const path = url.pathname.slice(0, url.pathname.lastIndexOf('/'))
  return {
    url: `${url.protocol}//${url.host}${path}/api/${projectId}/envelope/`,
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${url.username}, sentry_client=convex-job-failures/1.0`,
    },
  }
}

/** Strips credentials, email addresses, and logged values from error text. */
export function sanitizeText(value: string) {
  return value
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [Filtered]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '[Filtered]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[Filtered]')
    .replace(
      /([?&](?:token|key|password|secret|email|code|authorization)=)[^&#\s]*/gi,
      '$1[Filtered]',
    )
    .replace(/^(\s*(?:Object|Value):).*$/gm, '$1 [Filtered]')
}

/**
 * A failed job as a Sentry event. The job ID fixes the event ID, so a failure
 * read by two overlapping runs is one event; failures of one function group
 * into one issue.
 */
export async function jobFailureEvent(failure: JobFailure, environment: string) {
  const text = sanitizeText(failure.error)
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${SENTRY_APP}:${failure.id}`),
  )
  const eventId = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32)
  return {
    event_id: eventId,
    timestamp: failure.completedTime / 1000,
    platform: 'javascript',
    level: 'error',
    logger: 'convex.scheduler',
    environment,
    fingerprint: ['convex-job-failure', failure.name],
    tags: { app: SENTRY_APP, func: failure.name, func_type: 'scheduled' },
    exception: {
      values: [
        {
          type: 'ScheduledJobFailed',
          value: `${failure.name}: ${text}`.slice(0, MAX_VALUE_LENGTH),
          mechanism: { type: 'convex.scheduler', handled: false },
        },
      ],
    },
  }
}

function envelope(event: { event_id: string }) {
  return [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n')
}
