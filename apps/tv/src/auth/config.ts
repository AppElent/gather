/**
 * What the TV connects to, from `app.config.ts` `extra`. Null when a build
 * lacks a value; the app then shows that it cannot sign in.
 */
import Constants from 'expo-constants'

export type TvConfig = {
  convexUrl: string
  convexSiteUrl: string
  clerkIssuer: string
  clientId: string
}

/** Clerk's Frontend API, which the publishable key encodes. */
export function clerkIssuerFromPublishableKey(key: string): string | null {
  const encoded = key.replace(/^pk_(test|live)_/, '')
  if (encoded === key) return null
  try {
    const host = atob(encoded).replace(/\$$/, '')
    return host && !/[/\s]/.test(host) ? `https://${host}` : null
  } catch {
    return null
  }
}

/** HTTP actions live on the deployment's `.convex.site` origin. */
export function convexSiteUrl(convexUrl: string): string | null {
  const url = convexUrl.replace(/\/$/, '')
  return /\.convex\.cloud$/.test(url)
    ? url.replace(/\.convex\.cloud$/, '.convex.site')
    : null
}

export function tvConfig(
  extra: Record<string, unknown> | undefined = Constants.expoConfig?.extra,
): TvConfig | null {
  const { convexUrl, clerkPublishableKey, tvClientId } = extra ?? {}
  if (
    typeof convexUrl !== 'string' ||
    typeof clerkPublishableKey !== 'string' ||
    typeof tvClientId !== 'string' ||
    !tvClientId
  )
    return null
  const siteUrl = convexSiteUrl(convexUrl)
  const clerkIssuer = clerkIssuerFromPublishableKey(clerkPublishableKey)
  if (!siteUrl || !clerkIssuer) return null
  return { convexUrl, convexSiteUrl: siteUrl, clerkIssuer, clientId: tvClientId }
}
