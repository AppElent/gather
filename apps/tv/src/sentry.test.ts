import { afterEach, expect, test, vi } from 'vitest'

const { init, captureException } = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }))
vi.mock('@sentry/react-native', () => ({ init, captureException }))
vi.mock('expo-updates', () => ({ channel: 'preview' }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.resetAllMocks()
})

test('development builds and missing DSNs stay silent', async () => {
  vi.stubGlobal('__DEV__', true)
  vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'test')
  await import('./sentry')
  vi.resetModules()
  vi.stubGlobal('__DEV__', false)
  vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', '')
  await import('./sentry')
  expect(init).not.toHaveBeenCalled()
})

test('TV errors carry the channel and platform but drop credentials and UI content', async () => {
  vi.stubGlobal('__DEV__', false)
  vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'test')
  await import('./sentry')
  const options = init.mock.calls[0]?.[0]
  expect(options).toMatchObject({
    environment: 'preview',
    initialScope: { tags: { app: 'gather-tv', platform: 'tvos' } },
    enableAutoBreadcrumbTracking: false,
    enableNetworkBreadcrumbs: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    sendDefaultPii: false,
  })
  expect(options.beforeBreadcrumb({ category: 'ui.click', message: 'Household' })).toBeNull()
  const event = options.beforeSend({ message: 'Bearer sensitive', extra: { title: 'Private' } })
  expect(JSON.stringify(event)).not.toMatch(/sensitive|Private/)
})

test('router errors keep their stack and are reported once even if capture fails', async () => {
  vi.stubGlobal('__DEV__', false)
  vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'test')
  const { reportRenderError } = await import('./sentry')
  const error = new Error('render')
  captureException.mockImplementationOnce(() => { throw new Error('SDK unavailable') })
  reportRenderError(error)
  reportRenderError(error)
  expect(captureException).toHaveBeenCalledExactlyOnceWith(error)
})
