import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import appConfig from '../app.config'

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  existsSync: () => true,
  readFileSync: vi.fn(
    () =>
      'EXPO_PUBLIC_CONVEX_URL="https://file.convex.cloud"\nEXPO_PUBLIC_TV_CLERK_CLIENT_ID=from_file\n',
  ),
}))

const original = process.env
afterEach(() => {
  process.env = original
})

const extra = () =>
  appConfig({ config: {} } as Parameters<typeof appConfig>[0]).extra

test('a local build reads the phone env file in the Xcode build phase (APP-1761)', () => {
  // expo-constants does this there, so writes to the original are never read.
  process.env = {
    EXPO_PUBLIC_TV_CLERK_CLIENT_ID: 'already_set',
  } as unknown as typeof process.env
  expect(extra()).toMatchObject({
    convexUrl: 'https://file.convex.cloud',
    tvClientId: 'already_set',
  })
  expect(readFileSync).toHaveBeenCalledWith(
    path.resolve(__dirname, '../../mobile/.env.local'),
    'utf8',
  )
})

test('a store build never reads the phone env file', () => {
  process.env = { APP_VARIANT: 'production' } as unknown as typeof process.env
  expect(extra()?.convexUrl).toBeUndefined()
})
