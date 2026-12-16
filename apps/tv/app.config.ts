/**
 * One identity per EAS profile, with the phone app's bundle IDs (ADR 0052), so
 * the tvOS app can join the iPhone app's App Store record. Keep the IDs, names
 * and team equal to `apps/mobile/app.config.ts`.
 *
 * `APP_VARIANT` is set per profile in `eas.json`. Unset means a local
 * development build.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'
import type { ConfigContext, ExpoConfig } from 'expo/config'

const APPLE_TEAM_ID = 'D8AMB5N29A'

const APP_VARIANTS = {
  production: { suffix: '', name: 'Gather', scheme: 'gather' },
  preview: {
    suffix: '.preview',
    name: 'Gather Preview',
    scheme: 'gather-preview',
  },
  development: { suffix: '.dev', name: 'Gather Dev', scheme: 'gather-dev' },
} as const

type AppVariant = keyof typeof APP_VARIANTS

function appVariant(value = process.env.APP_VARIANT): AppVariant {
  if (!value) return 'development'
  if (Object.hasOwn(APP_VARIANTS, value)) return value as AppVariant
  throw new Error(`Unknown APP_VARIANT "${value}"`)
}

/**
 * A development build signs in against the phone's development backend and
 * Clerk instance, so it reads the phone's local env file (`pnpm env:apply
 * local` writes it; env.manifest.ts). A value already set wins. Store builds
 * get theirs from EAS (APP-648).
 *
 * Not `process.loadEnvFile`: Xcode's build phase (expo-constants) swaps
 * `process.env` for a copy, and that call writes to the original.
 */
function loadPhoneLocalEnv() {
  const file = path.join(__dirname, '../mobile/.env.local')
  if (!existsSync(file)) return
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8'))))
    process.env[key] ??= value
}

function appleTVImages(variant: AppVariant) {
  const dir = `./assets/images/${variant}`
  const layers = (size: string) => ({
    back: `${dir}/back-${size}.png`,
    middle: `${dir}/middle-${size}.png`,
    front: `${dir}/front-${size}.png`,
  })
  return {
    iconLayers: layers('1280x768'),
    iconSmallLayers: layers('400x240'),
    iconSmall2xLayers: layers('800x480'),
    topShelf: `${dir}/shelf-1920x720.png`,
    topShelf2x: `${dir}/shelf-3840x1440.png`,
    topShelfWide: `${dir}/shelf-2320x720.png`,
    topShelfWide2x: `${dir}/shelf-4640x1440.png`,
  }
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = appVariant()
  const { suffix, name, scheme } = APP_VARIANTS[variant]
  if (variant === 'development') loadPhoneLocalEnv()
  return {
    ...config,
    name,
    plugins: [
      ...(config.plugins ?? []),
      [
        '@react-native-tvos/config-tv',
        {
          isTV: true,
          tvosDeploymentTarget: '16.4',
          appleTVImages: appleTVImages(variant),
        },
      ],
    ],
    extra: {
      ...config.extra,
      // Public values: the Convex URL, Clerk's publishable key and the TV's
      // OAuth client ID all travel in the TV's requests (src/auth/config.ts).
      convexUrl: process.env.EXPO_PUBLIC_CONVEX_URL,
      clerkPublishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
      tvClientId: process.env.EXPO_PUBLIC_TV_CLERK_CLIENT_ID,
    },
    // ExpoConfig requires it; `config` types every field as optional. Not the
    // phone's slug: the TV app has its own EAS project (APP-860).
    slug: 'gather-tv',
    scheme,
    ios: {
      ...config.ios,
      bundleIdentifier: `com.appelent.gather${suffix}`,
      appleTeamId: APPLE_TEAM_ID,
    },
  }
}
