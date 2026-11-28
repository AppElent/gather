import { describe, expect, it } from 'vitest'
import { legalRedirect } from './legalRedirect'

const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`https://gather.appelent.nl${path}`, { headers })

describe('legalRedirect', () => {
  it('answers 301 to appelent.nl for /privacy and /support', () => {
    const privacy = legalRedirect(get('/privacy'))
    expect(privacy?.status).toBe(301)
    expect(privacy?.headers.get('location')).toBe(
      'https://appelent.nl/en/privacy#app-gather',
    )
    expect(legalRedirect(get('/support/'))?.headers.get('location')).toBe(
      'https://appelent.nl/en/support',
    )
  })

  it('follows the lang cookie, then Accept-Language', () => {
    expect(
      legalRedirect(
        get('/privacy', { 'accept-language': 'nl-NL,nl;q=0.9' }),
      )?.headers.get('location'),
    ).toBe('https://appelent.nl/privacy#app-gather')
    expect(
      legalRedirect(
        get('/support', { cookie: 'a=1; lang=en', 'accept-language': 'nl' }),
      )?.headers.get('location'),
    ).toBe('https://appelent.nl/en/support')
  })

  it('leaves every other request to the app', () => {
    expect(legalRedirect(get('/'))).toBeNull()
    expect(legalRedirect(get('/privacy-settings'))).toBeNull()
    expect(
      legalRedirect(
        new Request('https://gather.appelent.nl/privacy', { method: 'POST' }),
      ),
    ).toBeNull()
  })
})
