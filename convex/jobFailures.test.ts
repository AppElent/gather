import { getFunctionName } from 'convex/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { testConvex } from '../test/convexHarness'
import { internal } from './_generated/api'
import crons from './crons'
import {
  jobFailureEvent,
  LOOKBACK_MS,
  REPORT_EVERY_MS,
  sanitizeText,
  sentryTarget,
} from './jobFailures'

/**
 * Failed crons and scheduled jobs reach Sentry from the deployment itself
 * (APP-1032), through the real functions and a stubbed Sentry endpoint.
 */

const DSN = 'https://publickey@o1.ingest.de.sentry.io/42'
const NOW = new Date('2026-11-30T12:00:00Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('SENTRY_DSN', DSN)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function stubSentry() {
  const sent: { url: string; init: RequestInit }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, init })
      return new Response('{}', { status: 200 })
    }),
  )
  return sent
}

/** A job that fails: `report` refuses an argument it does not take. */
async function failJob(t: ReturnType<typeof testConvex>) {
  await t.mutation(internal.jobFailures.runCron, {
    fn: getFunctionName(internal.jobFailures.report),
    args: { unexpected: true },
  })
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

describe('every cron', () => {
  test('runs its target as a scheduled job, except the report itself', () => {
    const all = Object.entries(
      (crons as unknown as { crons: Record<string, { name: string; args: unknown[] }> })
        .crons,
    )
    expect(all.map(([cron]) => cron)).toContain('report failed jobs to Sentry')
    for (const [cron, job] of all) {
      if (cron === 'report failed jobs to Sentry') {
        expect(job.name).toBe('jobFailures:report')
        continue
      }
      expect(job.name, cron).toBe('jobFailures:runCron')
      expect(job.args[0], cron).toMatchObject({ fn: expect.stringMatching(/^\w+:\w+$/) })
    }
  })
})

describe('report', () => {
  test('sends a failed job to Sentry once, without its arguments', async () => {
    const t = testConvex()
    const sent = stubSentry()
    await failJob(t)

    expect(await t.action(internal.jobFailures.report, {})).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/')
    const lines = String(sent[0].init.body).split('\n')
    const event = JSON.parse(lines[2])
    expect(event).toMatchObject({
      environment: 'production',
      fingerprint: ['convex-job-failure', 'jobFailures:report'],
      tags: { app: 'gather-convex', func: 'jobFailures:report' },
    })
    expect(JSON.stringify(event)).not.toContain('unexpected')
  })

  test('sends nothing without SENTRY_DSN', async () => {
    vi.stubEnv('SENTRY_DSN', '')
    const t = testConvex()
    const sent = stubSentry()
    await failJob(t)

    expect(await t.action(internal.jobFailures.report, {})).toBe(0)
    expect(sent).toHaveLength(0)
  })

  test('skips failures an earlier run already read', async () => {
    const t = testConvex()
    const sent = stubSentry()
    await failJob(t)
    vi.setSystemTime(Date.now() + REPORT_EVERY_MS + 11 * 60 * 1000)

    expect(await t.action(internal.jobFailures.report, {})).toBe(0)
    expect(sent).toHaveLength(0)
  })

  test('reads only jobs created within the lookback', async () => {
    const t = testConvex()
    stubSentry()
    await failJob(t)
    const page = await t.query(internal.jobFailures.failedJobs, {
      createdAfter: Date.now() + 1,
      failedAfter: 0,
      cursor: null,
    })
    expect(page.failures).toEqual([])
    expect(LOOKBACK_MS).toBeGreaterThan(24 * 60 * 60 * 1000)
  })

  test('fails the run when Sentry refuses the event', async () => {
    const t = testConvex()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 429 })),
    )
    await failJob(t)
    await expect(t.action(internal.jobFailures.report, {})).rejects.toThrow('HTTP 429')
  })
})

describe('the Sentry event', () => {
  test('has a stable event ID per job and redacted text', async () => {
    const failure = {
      id: 'job1',
      name: 'energySources:syncSource',
      error: 'Uncaught Error: fetch https://x.test/?token=abc for a@b.nl failed',
      completedTime: NOW,
    }
    const a = await jobFailureEvent(failure, 'production')
    const b = await jobFailureEvent(failure, 'production')
    expect(a.event_id).toMatch(/^[0-9a-f]{32}$/)
    expect(a.event_id).toBe(b.event_id)
    expect(a.exception.values[0].value).toBe(
      'energySources:syncSource: Uncaught Error: fetch https://x.test/?token=[Filtered] for [Filtered] failed',
    )
    expect(a.timestamp).toBe(NOW / 1000)
  })

  test('the DSN gives the envelope endpoint and key', () => {
    expect(sentryTarget(DSN).headers['X-Sentry-Auth']).toContain('sentry_key=publickey')
    expect(sentryTarget('https://k@sentry.example.com/sub/7').url).toBe(
      'https://sentry.example.com/sub/api/7/envelope/',
    )
    expect(() => sentryTarget('https://sentry.example.com/7')).toThrow()
  })

  test('sanitizes logged values', () => {
    expect(sanitizeText('Value: {"secret":1}')).toBe('Value: [Filtered]')
  })
})
