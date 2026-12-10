/**
 * The watch widget's logos (APP-1194): the plugin writes exactly the 96 px
 * logo of every logo core ships, and nothing else, as PNG (WebP does not
 * decode on watchOS), so a card with a Catalog logo always finds one on the
 * watch.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { RETAILER_LOGOS, retailerLogoFileName } from '@gather/core/retailer-logos'
import sharp from 'sharp'
import { expect, test } from 'vitest'

import appJson from '../app.json'

const require = createRequire(import.meta.url)
const { writeWatchLogos, SOURCE, DESTINATION } = require('./with-watch-logos.js') as {
  writeWatchLogos: (source: string, destination: string) => Promise<string[]>
  SOURCE: string
  DESTINATION: string
}

test('writes the 96 px logo of every Catalog logo as PNG, and only those', async () => {
  const destination = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-logos-')), 'RetailerLogos')
  fs.mkdirSync(destination)
  fs.writeFileSync(path.join(destination, 'stale-96.png'), '')

  const written = await writeWatchLogos(SOURCE, destination)

  const wanted = Object.keys(RETAILER_LOGOS)
    .map((key) => retailerLogoFileName(key, 96).replace(/\.webp$/, '.png'))
    .sort()
  expect(written).toEqual(wanted)
  // A logo removed from core leaves the watch too.
  expect(fs.readdirSync(destination).sort()).toEqual(wanted)
  const logo = await sharp(path.join(destination, 'albert-heijn-96.png')).metadata()
  expect(logo).toMatchObject({ format: 'png', width: 96, height: 96 })
})

test('writes into the widget extension, which git and the fingerprint skip', () => {
  expect(DESTINATION).toBe(path.join('targets', 'watch-widgets', 'RetailerLogos'))
  const gitignore = fs.readFileSync(path.join(import.meta.dirname, '../.gitignore'), 'utf8')
  expect(gitignore).toContain('/targets/watch-widgets/RetailerLogos/')
  const fingerprint = require('../fingerprint.config.js') as {
    ignorePaths: string[]
    extraSources: { filePath: string }[]
  }
  expect(fingerprint.ignorePaths).toContain('targets/watch-widgets/RetailerLogos/**')
  expect(fingerprint.extraSources.map((source) => source.filePath)).toContain(
    '../../packages/core/assets/retailer-logos',
  )
})

test('is registered after the watch core', () => {
  const plugins = appJson.expo.plugins.filter((plugin): plugin is string => typeof plugin === 'string')
  expect(plugins.indexOf('./plugins/with-watch-logos')).toBeGreaterThan(plugins.indexOf('./plugins/with-watch-core'))
})

test('the watch app looks for the logos in the widget extension by its target name', () => {
  const { name } = require('../targets/watch-widgets/expo-target.config.js')({
    name: 'Gather',
    ios: { bundleIdentifier: 'com.appelent.gather' },
  }) as { name: string }
  const swift = fs.readFileSync(path.join(import.meta.dirname, '../targets/watch-core/RetailerLogo.swift'), 'utf8')
  expect(swift).toContain(`widgetExtension = "${name}.appex"`)
})
