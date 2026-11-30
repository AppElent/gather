/**
 * One place that reports a caught error, whichever runtime it is on. The
 * router and error boundaries call `reportError`; the Convex client calls
 * `reportConvexCallFailure` (APP-1044). The browser entry and the Worker entry
 * each register the SDK that applies to them. Keeping the SDK out of shared
 * modules is what stops the Worker bundle pulling the browser SDK and the
 * browser bundle pulling the Worker one.
 */
import type { ConvexCallFailure } from '@gather/core/convex-failures'

type Sink = (error: Error, failure?: ConvexCallFailure) => void

let sink: Sink | undefined
const reported = new WeakSet<Error>()

export function setErrorSink(next: Sink | undefined) {
  sink = next
}

/** Reports once per error object; never throws, never swallows the original. */
export function reportError(error: unknown) {
  send(error)
}

/**
 * Reports a failed Convex call as its function name and error class only. The
 * error object counts as reported, so an error boundary that later catches the
 * same error does not send it again with its message.
 */
export function reportConvexCallFailure(
  error: unknown,
  failure: ConvexCallFailure,
) {
  send(error, failure)
}

function send(error: unknown, failure?: ConvexCallFailure) {
  if (!sink) return
  const value =
    error instanceof Error ? error : new Error('Non-Error value thrown')
  if (reported.has(value)) return
  reported.add(value)
  try {
    if (failure) sink(value, failure)
    else sink(value)
  } catch {
    // Reporting must never break the UI path that called it.
  }
}
