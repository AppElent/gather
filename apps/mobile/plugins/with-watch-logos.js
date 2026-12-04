/**
 * Ships the Catalog's small logos in the watch's widget extension (APP-1194),
 * so the loyalty-card widget shows a card's logo with no network call.
 *
 * At prebuild it converts the 96 px files of
 * `packages/core/assets/retailer-logos/` (`<seedKey>-96.webp`) to PNG in
 * `targets/watch-widgets/RetailerLogos/` (`<seedKey>-96.png`, about 6 KB
 * each). WebP does not decode on watchOS: ImageIO there returns no image for
 * it, so the watch gets PNG. `@bacons/apple-targets` links the target folder
 * as a synchronized group, so Xcode bundles every file in it as a resource;
 * `targets/watch-core/RetailerLogo.swift` finds one by the card's
 * `catalogKey`.
 *
 * The copy is generated and git-ignored: the committed logos in core stay the
 * one source, and the runtime fingerprint reads them there
 * (`fingerprint.config.js`). `sharp` is the workspace root's, the same one
 * `scripts/prepare-retailer-logos.mjs` prepares the logos with.
 *
 * Each prebuild replaces the folder, so a logo removed from core leaves the
 * watch too.
 */
const fs = require('node:fs')
const path = require('node:path')
const { withDangerousMod } = require('expo/config-plugins')

const SIZE = 96
const SOURCE = path.resolve(__dirname, '../../../packages/core/assets/retailer-logos')
const DESTINATION = path.join('targets', 'watch-widgets', 'RetailerLogos')

/**
 * Converts every `-96.webp` file in `source` to a PNG in a fresh
 * `destination`. Returns the names written.
 */
async function writeWatchLogos(source, destination) {
  const sharp = require('sharp')
  const files = fs
    .readdirSync(source)
    .filter((file) => file.endsWith(`-${SIZE}.webp`))
    .sort()
  if (files.length === 0) throw new Error(`with-watch-logos: no ${SIZE} px logos in ${source}`)
  fs.rmSync(destination, { recursive: true, force: true })
  fs.mkdirSync(destination, { recursive: true })
  const written = []
  for (const file of files) {
    const name = file.replace(/\.webp$/, '.png')
    await sharp(path.join(source, file)).png({ compressionLevel: 9 }).toFile(path.join(destination, name))
    written.push(name)
  }
  return written
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withWatchLogos = (config) =>
  withDangerousMod(config, [
    'ios',
    async (modConfig) => {
      await writeWatchLogos(SOURCE, path.join(modConfig.modRequest.projectRoot, DESTINATION))
      return modConfig
    },
  ])

module.exports = withWatchLogos
module.exports.writeWatchLogos = writeWatchLogos
module.exports.SOURCE = SOURCE
module.exports.DESTINATION = DESTINATION
