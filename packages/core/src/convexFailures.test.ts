import { describe, expect, it, vi } from 'vitest'

import {
  type ConvexCallClient,
  convexCallFailure,
  errorClass,
  reportConvexCallFailures,
  withholdConvexCallFailure,
  withholdMessage,
} from './convexFailures'

const SERVER = '[CONVEX A(recipeNutrition:estimateNutrition)] [Request ID: 7f] Server Error'

describe('errorClass', () => {
  it.each([
    ['Uncaught TypeError: x of undefined', 'TypeError'],
    [`${SERVER}\nUncaught TypeError: jane@example.nl`, 'TypeError'],
    [`${SERVER}\nArgumentValidationError: Value: "Bel de tandarts"`, 'ArgumentValidationError'],
    [`${SERVER}\n  Called by client`, 'Error'],
    ['[CONVEX A(x:y)] Connection lost while action was in flight', 'Error'],
    ['Uncaught TandartsAfspraakError: details', 'Error'],
    ['Uncaught Error: TypeError mentioned in the message', 'Error'],
    ['', 'Error'],
  ])('reads %j as %s', (text, expected) => {
    expect(errorClass(text)).toBe(expected)
  })

  it('withholds the message', () => {
    expect(withholdMessage('Uncaught RangeError: 42 jane')).toBe(
      'RangeError (message withheld)',
    )
  })
})

describe('convexCallFailure', () => {
  it('leaves an expected ConvexError out', () => {
    const refusal = Object.assign(new Error('{"kind":"groups:notMember"}'), {
      name: 'ConvexError',
      data: { kind: 'groups:notMember' },
    })
    expect(convexCallFailure(refusal, 'groups:get', 'query')).toBeNull()
  })

  it('leaves a dropped connection out', () => {
    const lost = new Error(
      '[CONVEX A(recipeNutrition:estimateNutrition)] Connection lost while action was in flight\n  Called by client',
    )
    expect(
      convexCallFailure(lost, 'recipeNutrition:estimateNutrition', 'action'),
    ).toBeNull()
  })

  it('keeps only the function name, kind and error class', () => {
    const failure = convexCallFailure(
      new Error(`${SERVER}\nUncaught TypeError: jane@example.nl`),
      'recipeNutrition:estimateNutrition',
      'action',
    )
    expect(failure).toEqual({
      func: 'recipeNutrition:estimateNutrition',
      kind: 'action',
      errorClass: 'TypeError',
    })
  })
})

describe('withholdConvexCallFailure', () => {
  it('replaces the message and keeps the client stack', () => {
    const stacktrace = { frames: [{ filename: 'app:///RecipeDetailPage.js' }] }
    const event = withholdConvexCallFailure(
      {
        tags: { app: 'gather-web' },
        exception: {
          values: [
            { type: 'Error', value: 'Value: "Bel de tandarts"', stacktrace },
          ],
        },
      },
      { func: 'notes:update', kind: 'mutation', errorClass: 'Error' },
    )
    expect(JSON.stringify(event)).not.toContain('tandarts')
    expect(event).toEqual({
      level: 'error',
      tags: { app: 'gather-web', func: 'notes:update', func_type: 'mutation' },
      fingerprint: ['convex-call-failure', 'notes:update'],
      exception: {
        values: [
          {
            type: 'ConvexCallFailed',
            value: 'notes:update: Error (message withheld)',
            stacktrace,
            mechanism: { type: 'convex.client', handled: true },
          },
        ],
      },
    })
  })
})

describe('reportConvexCallFailures', () => {
  function client(outcome: () => Promise<unknown>) {
    const calls = {
      query: vi.fn(outcome),
      mutation: vi.fn(outcome),
      action: vi.fn(outcome),
    }
    const report = vi.fn()
    const target = { ...calls } as unknown as ConvexCallClient
    reportConvexCallFailures(target, {
      functionName: (ref) => String(ref),
      report,
    })
    return { target, calls, report }
  }

  it.each(['query', 'mutation', 'action'] as const)(
    'reports a failed %s and still rejects with the same error',
    async (kind) => {
      const error = new Error('boom')
      const { target, calls, report } = client(() => Promise.reject(error))
      const run = target[kind] as unknown as (...a: unknown[]) => Promise<unknown>
      await expect(run('recipes:get', { id: 1 })).rejects.toBe(error)
      expect(calls[kind]).toHaveBeenCalledWith('recipes:get', { id: 1 })
      expect(report).toHaveBeenCalledWith(error, {
        func: 'recipes:get',
        kind,
        errorClass: 'Error',
      })
    },
  )

  it('reports nothing for a success or an expected ConvexError', async () => {
    const ok = client(() => Promise.resolve('fine'))
    const run = ok.target.mutation as unknown as (...a: unknown[]) => Promise<unknown>
    await expect(run('notes:update')).resolves.toBe('fine')
    expect(ok.report).not.toHaveBeenCalled()

    const refusal = Object.assign(new Error('Recipe not found'), {
      name: 'ConvexError',
    })
    const refused = client(() => Promise.reject(refusal))
    const action = refused.target.action as unknown as (
      ...a: unknown[]
    ) => Promise<unknown>
    await expect(action('recipes:x')).rejects.toBe(refusal)
    expect(refused.report).not.toHaveBeenCalled()
  })

  it('never lets a throwing reporter reach the caller', async () => {
    const error = new Error('boom')
    const target = {
      query: () => Promise.reject(error),
      mutation: () => Promise.reject(error),
      action: () => Promise.reject(error),
    } as unknown as ConvexCallClient
    reportConvexCallFailures(target, {
      functionName: () => 'x:y',
      report: () => {
        throw new Error('sdk down')
      },
    })
    const run = target.action as unknown as () => Promise<unknown>
    await expect(run()).rejects.toBe(error)
  })
})
