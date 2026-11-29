import { describe, expect, it } from 'vitest'
import { legalPageUrl } from '../legal'

describe('legalPageUrl', () => {
  it("points at Gather's section of the shared policy per language", () => {
    expect(legalPageUrl('privacy', 'nl')).toBe(
      'https://appelent.nl/privacy#app-gather',
    )
    expect(legalPageUrl('privacy', 'en')).toBe(
      'https://appelent.nl/en/privacy#app-gather',
    )
    expect(legalPageUrl('support', 'nl')).toBe('https://appelent.nl/support')
    expect(legalPageUrl('support', 'en')).toBe('https://appelent.nl/en/support')
  })
})
