import { reportConvexCallFailures } from '@gather/core/convex-failures'
import { renderHook } from '@testing-library/react'
import { ConvexProvider, ConvexReactClient, useAction } from 'convex/react'
import { getFunctionName } from 'convex/server'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '../../../convex/_generated/api'
import { reportConvexCallFailure, setErrorSink } from '../../lib/observability/report'

afterEach(() => setErrorSink(undefined))

// The real client and hook, with the wire replaced: a caught `useAction`
// failure, as RecipeDetailPage catches `estimateNutrition`, still reaches the sink.
it('reports a failed useAction call the UI catches', async () => {
  const error = new Error(
    '[CONVEX A(recipeNutrition:estimateNutrition)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl',
  )
  const client = new ConvexReactClient('https://example-123.convex.cloud')
  Object.assign(client, {
    cachedSync: { action: vi.fn(() => Promise.reject(error)) },
  })
  reportConvexCallFailures(client, {
    functionName: getFunctionName,
    report: reportConvexCallFailure,
  })
  const sink = vi.fn()
  setErrorSink(sink)

  const wrapper = ({ children }: { children: ReactNode }) => (
    <ConvexProvider client={client}>{children}</ConvexProvider>
  )
  const { result } = renderHook(
    () => useAction(api.recipeNutrition.estimateNutrition),
    { wrapper },
  )
  const caught = await result.current({} as never).catch((e: unknown) => e)
  expect(caught).toBe(error)
  expect(sink).toHaveBeenCalledWith(error, {
    func: 'recipeNutrition:estimateNutrition',
    kind: 'action',
    errorClass: 'TypeError',
  })
})
