/**
 * The watch app's icon (APP-1100): each variant's watch target takes that
 * variant's phone icon. `@bacons/apple-targets` resolves `icon` against the
 * target folder and only warns when the file is missing, so a wrong path ships
 * a watch app with the blank default icon instead of failing the build. These
 * tests pin the path and that it reaches a real file.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { ExpoConfig } from 'expo/config'
import { afterEach, describe, expect, test, vi } from 'vitest'

import appJson from '../app.json'
import appConfig from '../app.config'

const require = createRequire(import.meta.url)
const watchTarget: (config: ExpoConfig) => { icon?: string } = require('../targets/watch/expo-target.config.js')

const projectRoot = path.resolve(__dirname, '..')
/** Where the plugin puts the target folder: relative to the project root. */
const watchDirectory = 'targets/watch'

function configFor(variant: string): ExpoConfig {
  vi.stubEnv('APP_VARIANT', variant)
  return appConfig({ config: appJson.expo as ExpoConfig } as Parameters<typeof appConfig>[0])
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('watch target icon', () => {
  test.each([
    ['production', 'icon.png'],
    ['preview', 'icon-preview.png'],
    ['development', 'icon-dev.png'],
  ])('%s uses %s', (variant, file) => {
    const { icon } = watchTarget(configFor(variant))

    expect(icon).toBe(`../../assets/images/${file}`)
    // The plugin's own resolution: `path.join(props.directory, props.icon)`, read from the project root.
    const resolved = path.join(projectRoot, path.join(watchDirectory, icon ?? ''))
    expect(resolved).toBe(path.join(projectRoot, 'assets/images', file))
    expect(existsSync(resolved)).toBe(true)
  })
})
