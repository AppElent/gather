import { describe, expect, test } from 'vitest'
import { convexSiteOrigin } from './handler'

// The recipe card loads a photo from `/recipes/photo` on the deployment's HTTP
// origin (APP-1039), so that is the origin its CSP allows.
describe('convexSiteOrigin', () => {
  test('a cloud deployment serves HTTP routes on .convex.site', () => {
    expect(convexSiteOrigin('https://happy-otter-123.convex.cloud')).toBe(
      'https://happy-otter-123.convex.site',
    )
    expect(
      convexSiteOrigin('https://happy-otter-123.eu-west-1.convex.cloud/'),
    ).toBe('https://happy-otter-123.eu-west-1.convex.site')
  })

  test('a local deployment serves them one port up', () => {
    expect(convexSiteOrigin('http://127.0.0.1:3210')).toBe(
      'http://127.0.0.1:3211',
    )
  })
})
