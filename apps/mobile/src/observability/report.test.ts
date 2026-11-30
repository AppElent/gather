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
vi.mock('@sentry/react-native', () => ({ captureException, withScope }))

import { reportConvexCallFailure, reportError } from './report'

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
