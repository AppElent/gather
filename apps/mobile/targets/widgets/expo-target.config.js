/**
 * The widget extension: the iOS 18 control that opens the quick-actions sheet
 * from Control Center, the Lock Screen or the Action Button (APP-207), and
 * the Home Screen and Lock Screen widgets Tonight, Groceries and Today
 * (APP-1256). `@bacons/apple-targets` links this folder into the Xcode project at
 * prebuild; nothing here is generated.
 *
 * The config is a function of the resolved app config, so the extension takes
 * the variant from `app.config.ts` (ADR 0045): its bundle ID is the app's plus
 * `.widgets` and its name is the app's ("Gather", "Gather Preview",
 * "Gather Dev"), from which the control takes the variant it names in
 * brackets: "Quick actions (Preview)" (APP-443).
 *
 * The widgets draw the snapshot the app writes to the variant's App Group,
 * `group.<app bundle id>`, which the app already has for its share extension
 * (`withVariantAppGroup` in `app.config.ts`), so a Preview app never feeds the
 * production widgets. `core/` is the widgets' Foundation-only part, which
 * `targets/Package.swift` also tests on the Mac.
 */

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'widgets',
  displayName: config.name,
  bundleIdentifier: '.widgets',
  deploymentTarget: '18.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'AppIntents'],
  entitlements: {
    'com.apple.security.application-groups': [`group.${config.ios.bundleIdentifier}`],
  },
})
