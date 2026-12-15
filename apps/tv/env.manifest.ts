// Run the shared writer with --path apps/tv. Its EAS provider resolves the
// project from the manifest root and keeps ownership separate from the phone.
import type { EnvironmentEntry } from '../../scripts/lib/env/types.ts'

export const ENV_CONFIG = {
  appName: 'gather-tv',
  source: { paths: ['/', '/gather'] },
} as const

export const ENVIRONMENTS = ['staging', 'production'] as const

function eas(key: string, infisicalKey: string, name: string, secret = false): EnvironmentEntry {
  const consumer = name.startsWith('EXPO_PUBLIC_') ? 'expo-build' : 'eas-tooling'
  return {
    key,
    infisicalKey,
    secret,
    lands: { [consumer]: { name, environments: ENVIRONMENTS } },
  }
}

export const ENTRIES = [
  eas('convexUrl', 'convex-url', 'EXPO_PUBLIC_CONVEX_URL'),
  eas('clerkPublishableKey', 'clerk-publishable-key', 'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY'),
  eas('tvClerkClientId', 'tv-clerk-client-id', 'EXPO_PUBLIC_TV_CLERK_CLIENT_ID'),
  eas('sentryDsn', 'sentry-dsn', 'EXPO_PUBLIC_SENTRY_DSN'),
  eas('sentryOrg', 'sentry-org', 'SENTRY_ORG'),
  eas('sentryProject', 'sentry-project', 'SENTRY_PROJECT'),
  eas('sentryAuthToken', 'sentry-auth-token', 'SENTRY_AUTH_TOKEN', true),
]
