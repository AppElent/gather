import { describe, expect, test, vi } from 'vitest'

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: {} } } }))

const { clerkIssuerFromPublishableKey, convexSiteUrl, tvConfig } = await import(
  './config'
)

const key = `pk_test_${btoa('calm-cricket-82.clerk.accounts.dev$')}`

describe('the TV build config', () => {
  test('reads Clerk’s Frontend API from the publishable key', () => {
    expect(clerkIssuerFromPublishableKey(key)).toBe(
      'https://calm-cricket-82.clerk.accounts.dev',
    )
    expect(clerkIssuerFromPublishableKey('sk_test_abc')).toBeNull()
  })

  test('finds HTTP actions on the .convex.site origin', () => {
    expect(convexSiteUrl('https://basic-ibex-235.convex.cloud/')).toBe(
      'https://basic-ibex-235.convex.site',
    )
    expect(convexSiteUrl('http://127.0.0.1:3210')).toBeNull()
  })

  test('is missing until every value is there', () => {
    const extra = {
      convexUrl: 'https://basic-ibex-235.convex.cloud',
      clerkPublishableKey: key,
      tvClientId: 'tv_client',
    }
    expect(tvConfig(extra)).toEqual({
      convexUrl: extra.convexUrl,
      convexSiteUrl: 'https://basic-ibex-235.convex.site',
      clerkIssuer: 'https://calm-cricket-82.clerk.accounts.dev',
      clientId: 'tv_client',
    })
    expect(tvConfig({ ...extra, tvClientId: undefined })).toBeNull()
    expect(tvConfig({ ...extra, tvClientId: '' })).toBeNull()
    expect(tvConfig(undefined)).toBeNull()
  })
})
