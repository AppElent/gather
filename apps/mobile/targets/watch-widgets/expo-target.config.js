/**
 * Gather's Apple Watch widgets and complications (APP-1102,
 * `designs/watch/widgets_final.md`): a WidgetKit extension embedded in the
 * watch app (`targets/watch/`). `@bacons/apple-targets` links this folder into
 * the Xcode project at prebuild.
 *
 * Variant-aware like the watch app (ADR 0045): the bundle ID is the watch
 * app's plus `.widgets`, its build number comes from the app
 * (`plugins/with-extension-versions.js`). It shares `targets/watch-core/`
 * with the watch app (`plugins/with-watch-core.js`).
 *
 * The widgets make no network call and never read the key: they draw the
 * copies the watch app writes to the variant's App Group,
 * `group.<phone app>.watch`, which both targets grant.
 */
module.exports = (config) => ({
  type: 'watch-widget',
  // The Xcode target's name. EAS finds a target's credentials by its
  // sanitized product name, so this keeps to letters and digits: a
  // hyphen here made EAS look for a `watchwidgets` target that the
  // project did not have, and every build failed.
  name: 'watchwidgets',
  displayName: config.name,
  bundleIdentifier: '.watchkitapp.widgets',
  deploymentTarget: '11.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'AppIntents'],
  entitlements: { 'com.apple.security.application-groups': [`group.${config.ios.bundleIdentifier}.watch`] },
})
