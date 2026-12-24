// The runtime fingerprint (ADR 0029): the toolkit's template
// (docs/standards/mobile-baseline/templates/fingerprint.config.js), plus the
// native code under `targets/` (APP-654) and the Swift a plugin copies in
// (`plugins/headless-react-native/`, APP-1902).
const { SourceSkips } = require('expo/fingerprint')

// Keep Expo's default `balanced` preset, and also ignore package.json scripts:
// they never reach the native binary, and editing one would otherwise strand
// installed builds from OTA updates. `sourceSkips` replaces the preset's
// skips, so they are repeated here. Revisit if an `eas-build-*` hook script
// ever changes the native build.
//
// `@bacons/apple-targets` links `targets/*` into the Xcode project at
// prebuild, but Expo fingerprints only their config files, so a Swift-only
// edit to the watch app or the widget kept the runtime version: an update
// could reach a build with other native code. The whole folder is a source,
// except the Mac-only Swift package that tests the watch's core
// (`targets/Package.swift`, `targets/watch-core-tests/`) and its build output,
// which never ship.
/** @type {import('expo/fingerprint').Config} */
module.exports = {
  preset: 'balanced',
  sourceSkips:
    SourceSkips.PackageJsonAndroidAndIosScriptsIfNotContainRun |
    SourceSkips.ExpoConfigVersions |
    SourceSkips.ExpoConfigRuntimeVersionIfString |
    SourceSkips.EasJson |
    SourceSkips.Easignore |
    SourceSkips.AutolinkingConfigPaths |
    SourceSkips.PackageJsonScriptsAll,
  extraSources: [
    { type: 'dir', filePath: 'targets', reasons: ['apple-targets'] },
    // The Catalog logos the watch widget bundles (APP-1194, `plugins/with-watch-logos.js`).
    { type: 'dir', filePath: '../../packages/core/assets/retailer-logos', reasons: ['watch-logos'] },
    // Swift the app target compiles, copied in at prebuild (APP-1902, `plugins/with-headless-react-native.js`).
    { type: 'dir', filePath: 'plugins/headless-react-native', reasons: ['headless-react-native'] },
  ],
  ignorePaths: [
    'targets/Package.swift',
    'targets/watch-core-tests/**',
    'targets/.build/**',
    'targets/.swiftpm/**',
    // Generated at prebuild from the target's `icon` (APP-1100); the source icon is fingerprinted already.
    'targets/*/Assets.xcassets/AppIcon.appiconset/**',
    // Copied at prebuild from the core logos above (APP-1194).
    'targets/watch-card/RetailerLogos/**',
  ],
}
