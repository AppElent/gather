import { afterEach, expect, test, vi } from 'vitest'

const init = vi.hoisted(() => vi.fn())
vi.mock('@sentry/react-native', () => ({ init }))
vi.mock('expo-updates', () => ({ channel: 'preview' }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  init.mockReset()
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
    enableNetworkBreadcrumbs: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    sendDefaultPii: false,
  })
  expect(options.beforeBreadcrumb({ category: 'ui.click', message: 'Household' })).toBeNull()
  const event = options.beforeSend({ message: 'Bearer sensitive', extra: { title: 'Private' } })
  expect(JSON.stringify(event)).not.toMatch(/sensitive|Private/)
})
