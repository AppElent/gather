const path = require('node:path')
// Sentry's wrapper around Expo's default config: it stamps every bundle with a
// debug ID, which is how an uploaded source map finds the stack it belongs to —
// for the embedded bundle and for each over-the-air update alike.
const { getSentryExpoConfig } = require('@sentry/react-native/metro')

const config = getSentryExpoConfig(__dirname)

/**
 * `react-native` here is an alias of `react-native-tvos` (ADR 0052). Expo looks
 * the name `react-native` up from inside the fork's real folder, which pnpm
 * calls `react-native-tvos`, so the lookup falls through to the phone's hoisted
 * copy, and without the fork's focus code the remote selects nothing. Asking for
 * the fork by its own name finds it and leaves Expo's deduplication of the other
 * packages on. `scripts/tv-bundle.test.ts` checks the bundle.
 */
const appOrigin = path.join(__dirname, 'package.json')
const forkOrigin = require.resolve('react-native/package.json')
const HMR_CLIENT = path.join(path.dirname(forkOrigin), 'Libraries/Utilities/HMRClient.js')
const HMR_CLIENT_PROD_SHIM = HMR_CLIENT.replace(/\.js$/, 'ProdShim.js')

const { resolveRequest } = config.resolver

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = resolveRequest ?? context.resolveRequest
  if (/^react-native(\/|$)/.test(moduleName)) {
    return resolve(
      { ...context, originModulePath: forkOrigin },
      moduleName.replace('react-native', 'react-native-tvos'),
      platform,
    )
  }
  const result = resolve(context, moduleName, platform)
  if (result.type !== 'sourceFile' || result.filePath !== HMR_CLIENT) return result
  // Expo swaps React Native's Fast Refresh client for its own, or for a stub in
  // production, but recognises it only in a folder named `react-native`.
  return context.dev
    ? resolve(
        { ...context, originModulePath: appOrigin },
        'expo/src/async-require/hmr.ts',
        platform,
      )
    : { ...result, filePath: HMR_CLIENT_PROD_SHIM }
}

module.exports = config
