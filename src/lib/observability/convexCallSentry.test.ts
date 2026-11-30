import { withholdConvexCallFailure } from '@gather/core/convex-failures'
import * as Sentry from '@sentry/react'
import { afterAll, expect, it } from 'vitest'

// The real browser SDK with the scope `instrument.client.ts` builds: what
// would leave the browser for a caught Convex call failure (APP-1044).
const sent: Sentry.ErrorEvent[] = []
Sentry.init({
  dsn: 'https://public@o0.ingest.sentry.io/0',
  defaultIntegrations: false,
  beforeSend: (event) => {
    sent.push(event)
    return null
  },
})
afterAll(() => Sentry.close())

it('sends the function and error class once, never the message', async () => {
  const error = new Error(
    '[CONVEX A(recipeNutrition:estimateNutrition)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl',
  )
  Sentry.withScope((scope) => {
    scope.addEventProcessor((event) =>
      withholdConvexCallFailure(event, {
        func: 'recipeNutrition:estimateNutrition',
        kind: 'action',
        errorClass: 'TypeError',
      }),
    )
    Sentry.captureException(error)
  })
  // What the unhandled-rejection handler would do if the UI had not caught it.
  Sentry.captureException(error)
  await Sentry.flush(100)

  expect(sent).toHaveLength(1)
  expect(JSON.stringify(sent[0])).not.toContain('jane')
  expect(sent[0]).toMatchObject({
    tags: { func: 'recipeNutrition:estimateNutrition', func_type: 'action' },
    fingerprint: ['convex-call-failure', 'recipeNutrition:estimateNutrition'],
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
  expect(sent[0].exception?.values?.[0]?.stacktrace?.frames?.length).toBeGreaterThan(0)
})
