/**
 * Gather on the Apple Watch (APP-646, APP-654): a SwiftUI watchOS app, the
 * companion of the iOS app. `@bacons/apple-targets` links this folder into the
 * Xcode project at prebuild; nothing here is generated.
 *
 * Variant-aware like `targets/widgets/` (ADR 0045): the bundle ID is the app's
 * plus `.watchkitapp` (`com.appelent.gather.dev.watchkitapp`, …), its name is
 * the app's, and `@bacons/apple-targets` sets `WKCompanionAppBundleIdentifier`
 * to the variant's app, so each variant's watch app pairs only with its own
 * phone app. Its build number comes from the app (`plugins/with-extension-versions.js`).
 *
 * `Core/` is Foundation only, so its unit tests run on the Mac as a Swift
 * package (`targets/Package.swift`, `pnpm --filter @gather/mobile watch:test`).
 *
 * No `entitlements`: the watch keeps its device key in its own Keychain
 * (default access group, its own App ID) and joins no App Group.
 */

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'watch',
  name: 'watch',
  displayName: config.name,
  bundleIdentifier: '.watchkitapp',
  deploymentTarget: '11.0',
  frameworks: ['SwiftUI', 'WatchConnectivity', 'Security', 'Network'],
})
