import { beforeEach, describe, expect, it, vi } from 'vitest'

const captureException = vi.hoisted(() => vi.fn())
const processors = vi.hoisted(
  () => [] as Array<(event: Record<string, unknown>) => unknown>,
)
const withScope = vi.hoisted(() =>
  vi.fn((callback: (scope: unknown) => void) =>
    callback({
      addEventProcessor: (processor: (typeof processors)[number]) =>
        processors.push(processor),
    }),
  ),
)
const captureMessage = vi.hoisted(() => vi.fn())
vi.mock('@sentry/react-native', () => ({
  captureException,
  captureMessage,
  withScope,
}))

import { sanitizeEvent } from '@gather/core/sentry-privacy'
import { buildSentryOptions } from './options'
import { reportAhLogin, reportConvexCallFailure, reportError } from './report'

describe('reportError', () => {
  beforeEach(() => captureException.mockReset())

  it('reports an error once, with its original stack', () => {
    const error = new Error('boom')
    reportError(error)
    reportError(error)
    expect(captureException).toHaveBeenCalledTimes(1)
    expect(captureException).toHaveBeenCalledWith(error)
  })

  it('wraps a non-Error value without its content', () => {
    reportError('jane@example.nl')
    const sent = captureException.mock.calls[0]?.[0] as Error
    expect(sent).toBeInstanceOf(Error)
    expect(sent.message).not.toContain('jane')
  })

  it('never throws into the UI path', () => {
    captureException.mockImplementationOnce(() => {
      throw new Error('sdk down')
    })
    expect(() => reportError(new Error('x'))).not.toThrow()
  })
})

describe('reportConvexCallFailure', () => {
  beforeEach(() => {
    captureException.mockReset()
    withScope.mockClear()
  })

  it('sends the function name and error class, never the message', () => {
    const error = new Error(
      '[CONVEX A(recipeNutrition:estimateNutrition)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl',
    )
    reportConvexCallFailure(error, {
      func: 'recipeNutrition:estimateNutrition',
      kind: 'action',
      errorClass: 'TypeError',
    })
    reportError(error)
    expect(captureException).toHaveBeenCalledTimes(1)
    expect(captureException).toHaveBeenCalledWith(error)
    const event = processors[0]?.({
      exception: { values: [{ type: 'Error', value: error.message }] },
    })
    expect(JSON.stringify(event)).not.toContain('jane')
    expect(event).toMatchObject({
      tags: { func: 'recipeNutrition:estimateNutrition', func_type: 'action' },
      exception: {
        values: [
          {
            type: 'ConvexCallFailed',
            value:
              'recipeNutrition:estimateNutrition: TypeError (message withheld)',
          },
        ],
      },
    })
  })
})

describe('reportAhLogin', () => {
  beforeEach(() => captureMessage.mockReset())

  it('sends the stage and the HTTP status only', () => {
    reportAhLogin('refused', 400)
    expect(captureMessage).toHaveBeenCalledWith('Naar AH login: refused 400', {
      level: 'warning',
      tags: { feature: 'naar-ah', ah_stage: 'refused', ah_status: '400' },
    })
  })

  it('a dismissed browser is info, without a status', () => {
    reportAhLogin('dismissed')
    expect(captureMessage).toHaveBeenCalledWith('Naar AH login: dismissed', {
      level: 'info',
      tags: { feature: 'naar-ah', ah_stage: 'dismissed' },
    })
  })

  it('never throws into the login', () => {
    captureMessage.mockImplementationOnce(() => {
      throw new Error('sdk down')
    })
    expect(() => reportAhLogin('offline')).not.toThrow()
  })

  it('the scrubber withholds a code, token or AH address that reached an event', () => {
    const event = sanitizeEvent({
      message:
        'Naar AH login: no-code appie://login-exit?code=SECRETCODE {"access_token":"SECRETTOKEN"} Bearer SECRETBEARER',
      request: {
        method: 'POST',
        url: 'https://api.ah.nl/mobile-auth/v1/auth/token?code=SECRETCODE',
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: { url: 'https://api.ah.nl/mobile-auth/v1/auth/token' },
        },
        { category: 'navigation', data: { to: 'appie://login-exit?code=SECRETCODE' } },
      ],
    })
    const sent = JSON.stringify(event)
    expect(sent).not.toMatch(/SECRET/)
    expect(sent).not.toContain('api.ah.nl')
    expect(event.breadcrumbs).toEqual([])
    // The phone's options run that scrubber on every event.
    const options = buildSentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', environment: 'preview' })
    expect(JSON.stringify(options.beforeSend({ message: 'code=SECRETCODE' } as never))).not.toMatch(/SECRET/)
  })
})
