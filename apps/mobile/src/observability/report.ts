import {
  type ConvexCallFailure,
  withholdConvexCallFailure,
} from '@gather/core/convex-failures'
import type { AhLoginStage } from '@gather/core/grocery-ah'
import * as Sentry from '@sentry/react-native'

const reported = new WeakSet<Error>()

/**
 * Reports a caught error once per error object and keeps its stack. For the
 * error boundaries, which swallow what the global handler would otherwise see.
 * Never throws; the caller still renders its own error UI.
 */
export function reportError(error: unknown) {
  send(error)
}

/**
 * Reports a failed Convex call as its function name and error class only
 * (APP-1044). The error object counts as reported, and the SDK marks it as
 * captured, so neither an error boundary nor the global handler sends it again
 * with its message.
 */
export function reportConvexCallFailure(
  error: unknown,
  failure: ConvexCallFailure,
) {
  send(error, failure)
}

function send(error: unknown, failure?: ConvexCallFailure) {
  const value =
    error instanceof Error ? error : new Error('Non-Error value thrown')
  if (reported.has(value)) return
  reported.add(value)
  try {
    if (!failure) {
      Sentry.captureException(value)
      return
    }
    Sentry.withScope((scope) => {
      scope.addEventProcessor((event) =>
        withholdConvexCallFailure(event, failure),
      )
      Sentry.captureException(value)
    })
  } catch {
    // Reporting must never break the UI path that called it.
  }
}

/**
 * Where a Naar AH login stopped (APP-1092): the stage and AH's HTTP status,
 * nothing else. The code, the token, AH's addresses and headers stay on the
 * phone; the message is a fixed string, so nothing typed or returned can be
 * in it. A dismissed browser is a breadcrumb-weight `info`; the rest warn.
 */
export function reportAhLogin(stage: AhLoginStage, status?: number) {
  try {
    // The status is in the text too: Sentry's Dedupe compares messages, not
    // tags, so a 503 right after a 400 would otherwise be dropped.
    const text =
      typeof status === 'number' ? `${stage} ${status}` : stage
    Sentry.captureMessage(`Naar AH login: ${text}`, {
      level: stage === 'dismissed' ? 'info' : 'warning',
      tags: {
        feature: 'naar-ah',
        ah_stage: stage,
        ...(typeof status === 'number' ? { ah_status: String(status) } : {}),
      },
    })
  } catch {
    // Reporting must never break the login it describes.
  }
}
