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
 * Its Foundation-only core is `targets/watch-core/`, shared with the widget
 * extension (`plugins/with-watch-core.js`); its unit tests run on the Mac as a
 * Swift package (`targets/Package.swift`, `pnpm --filter @gather/mobile watch:test`).
 *
 * The watch keeps its device key in its own Keychain (default access group,
 * its own App ID). It joins one App Group per variant,
 * `group.<phone app>.watch`, with its widgets (`targets/watch-widgets/` and `targets/watch-card/`,
 * APP-1102): it writes each Module's last answer there, the widgets read it.
 * The key never goes there.
 *
 * Its icon is the variant's phone icon (`app.config.ts`, APP-1100), from which
 * the plugin writes `Assets.xcassets/AppIcon.appiconset` here at prebuild
 * (generated, git-ignored). The plugin resolves `icon` against this folder, not
 * the project root, so the app's `./assets/…` path is rebased two levels up.
 */
const path = require('node:path')

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'watch',
  name: 'watch',
  displayName: config.name,
  icon: path.posix.join('../..', config.icon),
  bundleIdentifier: '.watchkitapp',
  deploymentTarget: '11.0',
  frameworks: ['SwiftUI', 'WatchConnectivity', 'Security', 'Network', 'WidgetKit'],
  entitlements: {
    'com.apple.security.application-groups': [`group.${config.ios.bundleIdentifier}.watch`],
  },
})
