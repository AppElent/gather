const { SourceSkips } = require('expo/fingerprint')

// The OTA gate has no EAS environment. The three public auth settings in
// extra are JS inputs, so resolving without them must give the build runtime.
module.exports = {
  // sourceSkips replaces the preset. Keep the phone's balanced skips too.
  preset: 'balanced',
  sourceSkips:
    SourceSkips.PackageJsonAndroidAndIosScriptsIfNotContainRun |
    SourceSkips.ExpoConfigVersions |
    SourceSkips.ExpoConfigRuntimeVersionIfString |
    SourceSkips.EasJson |
    SourceSkips.Easignore |
    SourceSkips.AutolinkingConfigPaths |
    SourceSkips.PackageJsonScriptsAll |
    SourceSkips.ExpoConfigExtraSection,
  extraSources: [
    { type: 'dir', filePath: `assets/images/${process.env.APP_VARIANT || 'development'}`, reasons: ['tv-brand-assets'] },
  ],
}
