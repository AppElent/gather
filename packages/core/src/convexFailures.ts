/**
 * What a failed Convex call may tell Sentry: the function's name and the
 * error's class, never its message, stack text or arguments. Convex puts
 * argument keys, IDs and rejected values in validation messages, and a thrown
 * message can hold household content anywhere. One shape for the backend's
 * failed crons and scheduled jobs (`convex/jobFailures.ts`, APP-1032) and for
 * the calls a client makes (APP-1044).
 *
 * Dependency-free (ADR-0016): a client passes in `getFunctionName` and its own
 * reporter, and errors are read structurally rather than through `ConvexError`.
 */

/** Error classes named in a report; any other name could be app text. */
const KNOWN_ERRORS = new Set([
  'ArgumentValidationError',
  'ReturnsValidationError',
  'ConvexError',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
])

/**
 * The class of an error's text when it is a known one, else `Error`. Reads a
 * scheduled job's `Uncaught TypeError: …` and a client's
 * `[CONVEX M(fn)] [Request ID: …] Server Error\nUncaught TypeError: …` alike.
 */
export function errorClass(text: string): string {
  const body = text
    .replace(/^\[CONVEX [^\]]*\]\s*/, '')
    .replace(/^\[Request ID: [^\]]*\]\s*/, '')
    .replace(/^Server Error\s*/, '')
  const name = /^(?:Uncaught )?([A-Za-z]+)\b/.exec(body)?.[1] ?? ''
  return KNOWN_ERRORS.has(name) ? name : 'Error'
}

/** The text a report carries in place of an error's message. */
export function withholdMessage(text: string): string {
  return `${errorClass(text)} (message withheld)`
}

export type ConvexCallKind = 'query' | 'mutation' | 'action'

/** A client's failed Convex call, as much of it as may leave the device. */
export type ConvexCallFailure = {
  func: string
  kind: ConvexCallKind
  errorClass: string
}

/**
 * The failure to report, or `null` for an expected one: a `ConvexError` is a
 * refusal the server meant to send (a keyed refusal, "List not found"), which
 * the UI shows and nobody needs to fix, and a dropped connection fails an
 * in-flight action on the device (a phone going to the background), not the
 * function.
 */
export function convexCallFailure(
  error: unknown,
  func: string,
  kind: ConvexCallKind,
): ConvexCallFailure | null {
  if (isConvexError(error)) return null
  const text =
    error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (text.includes(CONNECTION_LOST)) return null
  return { func, kind, errorClass: errorClass(text) }
}

/** The client's own rejection of an action whose connection dropped. */
const CONNECTION_LOST = 'Connection lost while action was in flight'

function isConvexError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'ConvexError'
  )
}

/** The slice of a Sentry event `withholdConvexCallFailure` writes. */
export type ConvexFailureEvent = {
  level?: string
  tags?: Record<string, unknown>
  fingerprint?: string[]
  exception?: {
    values?: Array<{
      type?: string
      value?: string
      stacktrace?: unknown
      mechanism?: unknown
    }>
  }
}

/**
 * Rewrites the event Sentry built from the caught error so it carries the
 * function name and error class only. The client-side stack stays: it names
 * the code that made the call, and holds no message text. Failures of one
 * function group into one Sentry issue.
 */
export function withholdConvexCallFailure<E extends ConvexFailureEvent>(
  event: E,
  failure: ConvexCallFailure,
): E {
  const original = event.exception?.values?.at(-1)
  return {
    ...event,
    level: 'error',
    tags: { ...event.tags, func: failure.func, func_type: failure.kind },
    fingerprint: ['convex-call-failure', failure.func],
    exception: {
      values: [
        {
          type: 'ConvexCallFailed',
          value: `${failure.func}: ${failure.errorClass} (message withheld)`,
          ...(original?.stacktrace ? { stacktrace: original.stacktrace } : {}),
          mechanism: { type: 'convex.client', handled: true },
        },
      ],
    },
  }
}

type Call = (ref: never, ...rest: never[]) => Promise<unknown>

/** The calls of a `ConvexReactClient` this module watches. */
export type ConvexCallClient = {
  query: Call
  mutation: Call
  action: Call
}

const KINDS: readonly ConvexCallKind[] = ['query', 'mutation', 'action']

/**
 * Makes every query, mutation and action the client runs report an unexpected
 * failure, including one the UI catches and only shows (a form's error state).
 * `useMutation` and `useAction` call through these methods. The caller still
 * gets the same rejection; reporting never throws into it.
 */
export function reportConvexCallFailures(
  client: ConvexCallClient,
  options: {
    functionName: (ref: never) => string
    report: (error: unknown, failure: ConvexCallFailure) => void
  },
): void {
  for (const kind of KINDS) {
    const call = client[kind].bind(client) as Call
    client[kind] = ((ref: never, ...rest: never[]) => {
      const result = call(ref, ...rest)
      result.catch((error: unknown) => {
        try {
          const failure = convexCallFailure(error, options.functionName(ref), kind)
          if (failure) options.report(error, failure)
        } catch {
          // Reporting must never break the call it watches.
        }
      })
      return result
    }) as Call
  }
}
