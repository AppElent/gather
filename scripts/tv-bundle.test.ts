/**
 * The Apple TV bundle must hold `react-native-tvos` and not the phone's
 * `react-native`: without the fork the remote cannot move focus, and nothing
 * fails until someone picks it up (APP-1761). The lockfile cannot show it
 * (`tv-isolation.test.ts`), because Metro chooses the copy
 * (`apps/tv/metro.config.js`), so this builds the production bundle.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'

const tv = path.resolve(__dirname, '../apps/tv')

/** Every package in the bundle, with the folders its modules come from. */
async function bundledCopies() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-bundle-'))
  try {
    await promisify(execFile)(
      path.join(tv, 'node_modules/.bin/expo'),
      // biome-ignore format: one flag with its value per line
      [
        'export',
        '--platform', 'ios',
        '--source-maps', 'true',
        '--no-bytecode',
        '--max-workers', '2',
        '--output-dir', out,
      ],
      {
        cwd: tv,
        maxBuffer: 64 * 1024 * 1024,
        env: {
          ...process.env,
          CI: '1',
          EXPO_NO_TELEMETRY: '1',
          EXPO_OFFLINE: '1',
          EXPO_TV: '1',
          NODE_ENV: 'production',
        },
      },
    )
    const maps = fs
      .readdirSync(out, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.map'))
    if (maps.length === 0) throw new Error('expo export wrote no source map')
    const sources = maps.flatMap((file) => {
      const { sections } = JSON.parse(fs.readFileSync(path.join(out, file), 'utf8')) as {
        sections: { map: { sources: string[] } }[]
      }
      return sections.flatMap((section) => section.map.sources)
    })
    const copies = new Map<string, Set<string>>()
    for (const source of sources) {
      // Greedy, so the folder is the innermost one, inside pnpm's store or not.
      const [, folder, name] =
        /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(source) ?? []
      if (name) copies.set(name, (copies.get(name) ?? new Set()).add(folder))
    }
    return copies
  } finally {
    fs.rmSync(out, { recursive: true, force: true })
  }
}

test('the TV bundle holds the tvOS fork, not the phone’s react-native, and no package twice', async () => {
  const copies = await bundledCopies()
  expect([...copies.keys()]).toContain('react-native-tvos')
  expect([...copies.keys()]).not.toContain('react-native')
  const twice = [...copies].filter(([, found]) => found.size > 1)
  expect(twice.map(([name, found]) => [name, ...found])).toEqual([])
}, 300_000)

// The production bundle reaches neither the Fast Refresh client nor the names
// Expo sends past the config, so these ask the resolver itself.
const fork = path.dirname(fs.realpathSync(path.join(tv, 'node_modules/react-native/package.json')))
const { resolver } = createRequire(import.meta.url)(path.join(tv, 'metro.config.js'))

/** The config's answer for `name`, with Node standing in for Metro's own lookup. */
function resolveInTv(name: string, dev: boolean): string {
  const resolveRequest = (_context: unknown, asked: string) => ({
    type: 'sourceFile',
    filePath: asked.startsWith('react-native-tvos/')
      ? path.join(fork, asked.slice('react-native-tvos/'.length))
      : asked,
  })
  return resolver.resolveRequest({ dev, resolveRequest }, name, 'ios').filePath
}

test.each([
  '@react-native/assets-registry/registry',
  'react-native/Libraries/Image/AssetRegistry',
  'react-native/Libraries/Image/AssetRegistry.js',
])('%s is the fork’s asset registry', (name) => {
  expect(resolveInTv(name, false)).toBe(path.join(fork, 'asset-registry'))
})

test('Fast Refresh is Expo’s client in development and a stub in production', () => {
  const client = 'react-native/Libraries/Utilities/HMRClient.js'
  expect(resolveInTv(client, true)).toBe('expo/src/async-require/hmr.ts')
  expect(resolveInTv(client, false)).toBe(
    path.join(fork, 'Libraries/Utilities/HMRClientProdShim.js'),
  )
})
