/**
 * The Apple TV bundle must hold `react-native-tvos` and not the phone's
 * `react-native`: without the fork the remote cannot move focus, and nothing
 * fails until someone picks it up (APP-1761). The lockfile cannot show it
 * (`tv-isolation.test.ts`), because Metro chooses the copy
 * (`apps/tv/metro.config.js`), so this builds the production bundle.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'

const tv = path.resolve(__dirname, '../apps/tv')

/** Every package in the bundle, with the pnpm copies its modules come from. */
async function bundledCopies() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-bundle-'))
  try {
    await promisify(execFile)(
      path.join(tv, 'node_modules/.bin/expo'),
      // biome-ignore format: one flag with its value per line
      [
        'export',
        '--platform', 'ios',
        '--dump-sourcemap',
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
    const map = fs
      .readdirSync(out, { recursive: true, encoding: 'utf8' })
      .find((file) => file.endsWith('.map'))
    if (!map) throw new Error('expo export wrote no source map')
    const { sections } = JSON.parse(fs.readFileSync(path.join(out, map), 'utf8')) as {
      sections: { map: { sources: string[] } }[]
    }
    const copies = new Map<string, Set<string>>()
    for (const source of sections.flatMap((section) => section.map.sources)) {
      const [, copy, name] =
        /\/\.pnpm\/([^/]+)\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(source) ?? []
      if (name) copies.set(name, (copies.get(name) ?? new Set()).add(copy))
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
