import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))
vi.mock('node:fs', async (original) => ({ ...(await original()), appendFileSync: vi.fn() }))

const originalArgs = process.argv
afterEach(() => {
  process.argv = originalArgs
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  vi.resetModules()
})

test.each([
  ['preview', false, ''],
  ['production', true, 'tvos'],
])('TV %s checks only its own iOS runtime and tag', async (channel, built, result) => {
  process.argv = ['node', 'ota-gate.mjs', channel, '--tv']
  vi.stubEnv('GITHUB_OUTPUT', 'output')
  const calls = []
  spawnSync.mockImplementation((cmd, args, options) => {
    if (cmd === 'git') {
      expect(args.at(-1)).toBe(`refs/tags/ota-${channel}-tvos`)
      return { status: 1 }
    }
    expect(options.cwd).toMatch(/apps[\\/]tv$/)
    expect(options.env).toMatchObject({ APP_VARIANT: channel, EXPO_TV: '1' })
    calls.push(args)
    const response = args.includes('expo-updates')
      ? { runtimeVersion: 'tv-runtime' }
      : args.includes('update:list')
        ? { currentPage: [] }
        : built ? [{}] : []
    return { status: 0, stdout: JSON.stringify(response) }
  })
  await import('../apps/mobile/scripts/ota-gate.mjs')
  expect(calls[0]).toEqual(['exec', 'expo-updates', 'runtimeversion:resolve', '--platform', 'ios'])
  expect(calls[1]).toContain(channel)
  for (const args of calls.slice(2)) {
    expect(args).toContain('tv-runtime')
    expect(args[args.indexOf('--platform') + 1]).toBe('ios')
  }
  expect(appendFileSync).toHaveBeenCalledWith('output', `platforms=${result}\n`)
})

test('TV publishing and source maps use the same export in the TV project', async () => {
  process.argv = ['node', 'publish-update.mjs', 'production', '--tv', '--platform', 'ios']
  vi.stubEnv('SENTRY_AUTH_TOKEN', 'fixture')
  vi.stubEnv('SENTRY_ORG', 'example')
  vi.stubEnv('SENTRY_PROJECT', 'gather')
  spawnSync.mockReturnValue({ status: 0, stdout: '123abcd' })
  await import('../apps/mobile/scripts/publish-update.mjs')
  const [, publish, maps] = spawnSync.mock.calls
  expect(publish[1]).toEqual([
    'exec', 'eas', 'update', '--channel', 'production', '--environment', 'production',
    '--platform', 'ios', '--message', expect.stringContaining('123abcd'),
  ])
  expect(maps[1]).toEqual(['exec', 'sentry-expo-upload-sourcemaps', 'dist'])
  for (const call of [publish, maps]) {
    expect(call[2].cwd).toMatch(/apps[\\/]tv$/)
    expect(call[2].env).toMatchObject({ APP_VARIANT: 'production', EXPO_TV: '1' })
  }
})

test.each([
  [['--defer-upload'], ['eas']],
  [['--upload-only'], ['sentry-expo-upload-sourcemaps']],
])('production CI publishes with %s, so the receipt is preserved before the maps (APP-2373)', async (flags, commands) => {
  process.argv = ['node', 'publish-update.mjs', 'production', ...flags, '--platform', 'ios']
  vi.stubEnv('SENTRY_AUTH_TOKEN', 'fixture')
  vi.stubEnv('SENTRY_ORG', 'example')
  vi.stubEnv('SENTRY_PROJECT', 'gather')
  spawnSync.mockReturnValue({ status: 0, stdout: '123abcd' })
  await import('../apps/mobile/scripts/publish-update.mjs')
  const run = spawnSync.mock.calls.filter(([cmd]) => cmd === 'pnpm').map(([, args]) => args[1])
  expect(run).toEqual(commands)
  for (const [, args] of spawnSync.mock.calls) expect(args).not.toContain('--defer-upload')
  for (const [, args, options] of spawnSync.mock.calls.filter(([cmd]) => cmd === 'pnpm')) {
    expect(options.env.SENTRY_AUTH_TOKEN).toBe(args[1] === 'eas' ? undefined : 'fixture')
  }
})

test('a deferred production publish needs no Sentry token and passes none to eas', async () => {
  process.argv = ['node', 'publish-update.mjs', 'production', '--defer-upload', '--platform', 'ios']
  vi.stubEnv('SENTRY_AUTH_TOKEN', '')
  spawnSync.mockReturnValue({ status: 0, stdout: '123abcd' })
  await import('../apps/mobile/scripts/publish-update.mjs')
  const calls = spawnSync.mock.calls.filter(([cmd]) => cmd === 'pnpm')
  expect(calls.map(([, args]) => args[1])).toEqual(['eas'])
  expect(calls[0][2].env.SENTRY_AUTH_TOKEN).toBeUndefined()
})
