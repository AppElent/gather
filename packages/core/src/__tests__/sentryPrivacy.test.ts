import { describe, expect, it } from 'vitest'
import {
  type ScrubbableBreadcrumb,
  type ScrubbableEvent,
  sanitizeBreadcrumb,
  sanitizeEvent,
  sanitizeFeedbackEvent,
  sanitizeText,
  stripUrl,
} from '../sentryPrivacy'

const JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEyMyJ9.c2lnbmF0dXJlLXZhbHVl'

describe('sanitizeText', () => {
  it('redacts bearer tokens and JWTs', () => {
    expect(sanitizeText(`Authorization: Bearer ${JWT}`)).toBe(
      'Authorization: Bearer [Filtered]',
    )
    expect(sanitizeText(`session ${JWT} expired`)).toBe(
      'session [Filtered] expired',
    )
  })

  it('redacts email addresses', () => {
    expect(sanitizeText('invite sent to Jane.Doe+x@example.nl failed')).toBe(
      'invite sent to [Filtered] failed',
    )
  })

  it('redacts secret-bearing query parameters but keeps the others', () => {
    expect(
      sanitizeText('/cb?code=abc123&state=ok&__clerk_handshake=zzz&token=t'),
    ).toBe(
      '/cb?code=[Filtered]&state=ok&__clerk_handshake=[Filtered]&token=[Filtered]',
    )
  })

  it('redacts the rejected value Convex echoes back in a validation error', () => {
    const message =
      'ArgumentValidationError: Value does not match validator.\nPath: .text\nValue: "baby ran a fever of 39.4"\nValidator: v.string()'
    const out = sanitizeText(message)
    expect(out).not.toContain('fever')
    expect(out).toContain('Path: .text')
    expect(out).toContain('Validator: v.string()')
  })
})

describe('stripUrl', () => {
  it('drops query and fragment', () => {
    expect(stripUrl('https://x.dev/a/b?code=1#frag')).toBe('https://x.dev/a/b')
  })
})

describe('sanitizeBreadcrumb', () => {
  it('drops console breadcrumbs', () => {
    expect(
      sanitizeBreadcrumb({ category: 'console', message: 'args {"a":1}' }),
    ).toBeNull()
  })

  it('drops every DOM breadcrumb, whose message carries aria-label text', () => {
    const click: ScrubbableBreadcrumb = {
      category: 'ui.click',
      message:
        'body > main > button[aria-label="Delete task Baby fever 39.4"][title="Dr. Jansen"]',
    }
    expect(sanitizeBreadcrumb(click)).toBeNull()
    expect(sanitizeBreadcrumb({ ...click, category: 'ui.input' })).toBeNull()
    expect(sanitizeBreadcrumb({ category: 'ui.scroll' })).toBeNull()
    expect(sanitizeBreadcrumb({ message: 'no category' })).toBeNull()
  })

  it('drops a DOM breadcrumb nested in an event', () => {
    const event = sanitizeEvent({
      breadcrumbs: [
        {
          category: 'ui.click',
          message: 'button[aria-label="Delete task Secret"]',
        },
        { category: 'navigation', data: { from: '/a', to: '/b' } },
      ],
    })
    expect(JSON.stringify(event)).not.toContain('Secret')
    expect(event.breadcrumbs).toHaveLength(1)
  })

  it('keeps structural fields only and strips query strings', () => {
    const crumb: ScrubbableBreadcrumb = {
      category: 'fetch',
      message: 'GET for jane@example.nl',
      data: {
        url: 'https://api.dev/x?email=jane@example.nl',
        method: 'POST',
        status_code: 500,
        body: '{"note":"private"}',
        request_body_size: 42,
      },
    }
    expect(sanitizeBreadcrumb(crumb)).toEqual({
      category: 'fetch',
      message: 'GET for [Filtered]',
      data: { url: 'https://api.dev/x', method: 'POST', status_code: 500 },
    })
  })
})

describe('sanitizeEvent', () => {
  const build = () => ({
    message: `failed for jane@example.nl with ${JWT}`,
    user: { id: 'user_1', email: 'jane@example.nl', ip_address: '1.2.3.4' },
    extra: { args: { title: 'Dentist for the baby' } },
    contexts: { request: { data: 'x' }, os: { name: 'iOS' } },
    transaction: 'GET /recipes/abc?token=secret',
    request: {
      method: 'POST',
      url: 'https://gather.dev/notes?code=123#x',
      query_string: 'code=123',
      cookies: { session: 'abc' },
      headers: { authorization: `Bearer ${JWT}` },
      data: { note: 'private' },
    },
    exception: {
      values: [
        {
          type: 'Error',
          value: 'bad token=abc for jane@example.nl',
          stacktrace: {
            frames: [{ function: 'f', vars: { password: 'hunter2' } }],
          },
        },
      ],
    },
    breadcrumbs: [
      { category: 'console', message: 'secret args' },
      { category: 'navigation', data: { from: '/a?x=1', to: '/b?y=2' } },
    ],
  })

  it('keeps no request body, headers, cookies, query string, extra, or locals', () => {
    const event = sanitizeEvent(build())
    expect(event.request).toEqual({
      method: 'POST',
      url: 'https://gather.dev/notes',
    })
    expect(event.extra).toBeUndefined()
    expect(event.contexts).toEqual({ os: { name: 'iOS' } })
    expect(
      event.exception?.values?.[0]?.stacktrace?.frames?.[0],
    ).not.toHaveProperty('vars')
  })

  it('keeps only the opaque user id', () => {
    expect(sanitizeEvent(build()).user).toEqual({ id: 'user_1' })
    expect(
      sanitizeEvent({ user: { email: 'a@b.nl' } } as ScrubbableEvent).user,
    ).toBeUndefined()
  })

  it('scrubs text fields and breadcrumbs inside the event', () => {
    const event = sanitizeEvent(build())
    expect(event.message).toBe('failed for [Filtered] with [Filtered]')
    expect(event.transaction).toBe('GET /recipes/abc')
    expect(event.exception?.values?.[0]?.value).toBe(
      'bad token=[Filtered] for [Filtered]',
    )
    expect(event.breadcrumbs).toEqual([
      {
        category: 'navigation',
        message: undefined,
        data: { from: '/a', to: '/b' },
      },
    ])
  })

  it('withholds the message of a Convex server error', () => {
    const event = sanitizeEvent({
      exception: {
        values: [
          {
            type: 'Error',
            value:
              '[CONVEX M(babyEvents:update)] [Request ID: abc123] Server Error\nUncaught ConvexError: {"note":"fever 39.4 at night"}\n  at handler',
          },
        ],
      },
    })
    const value = event.exception?.values?.[0]?.value
    expect(value).toBe(
      '[CONVEX M(babyEvents:update)] [Request ID: abc123] Server Error: ConvexError (message withheld)',
    )
  })

  it('caps the length of an ordinary exception message', () => {
    const event = sanitizeEvent({
      exception: { values: [{ value: 'x'.repeat(2000) }] },
    })
    expect(event.exception?.values?.[0]?.value).toHaveLength(500)
  })

  it('leaves no sensitive string anywhere in the serialised event', () => {
    const json = JSON.stringify(sanitizeEvent(build()))
    for (const secret of [
      'jane@example.nl',
      'hunter2',
      'Dentist',
      'private',
      'eyJhbGci',
      'code=123',
      '1.2.3.4',
    ]) {
      expect(json).not.toContain(secret)
    }
  })
})

/**
 * A Loyalty card's number is a working credential at the till (APP-141): it
 * must not reach Sentry by any route the card screens open.
 */
describe('a Loyalty card number', () => {
  const NUMBER = '2620187342052'

  it('never survives in a breadcrumb', () => {
    const crumbs: ScrubbableBreadcrumb[] = [
      // Copying the number, or clicking the barcode whose alt text holds it.
      { category: 'ui.click', message: `img[alt="Barcode ${NUMBER}"]` },
      { category: 'ui.input', message: `input[value="${NUMBER}"]` },
      { category: 'console', message: `saving card ${NUMBER}` },
      // A request that carried it as a body or query parameter.
      {
        category: 'fetch',
        data: {
          url: `https://example.convex.cloud/api/mutation?cardNumber=${NUMBER}`,
          body: JSON.stringify({ cardNumber: NUMBER }),
          method: 'POST',
        },
      },
    ]
    const kept = crumbs.map((crumb) => sanitizeBreadcrumb(crumb))
    expect(JSON.stringify(kept)).not.toContain(NUMBER)
  })

  it('never survives in a Convex error about the card', () => {
    const event: ScrubbableEvent = {
      exception: {
        values: [
          {
            value: `[CONVEX M(loyaltyCards:create)] [Request ID: abc] Server Error\nUncaught ConvexError: {"kind":"loyalty:cardNumber:checkDigit","cardNumber":"${NUMBER}"}`,
          },
        ],
      },
    }
    expect(JSON.stringify(sanitizeEvent(event))).not.toContain(NUMBER)
  })
})

describe('sanitizeFeedbackEvent', () => {
  const feedback = () => ({
    type: 'feedback',
    user: { id: 'user_1', email: 'jane@example.nl' },
    request: { url: 'https://gather.app/x?code=1' },
    contexts: {
      feedback: {
        message: `Broken for jane@example.nl with ${JWT}`,
        url: 'gather://g/abc/notes?token=secret#frag',
        contact_email: 'jane@example.nl',
        name: 'Jane',
      },
    },
  })

  it('drops the contact fields and redacts the typed text and the URL', () => {
    const event = sanitizeFeedbackEvent(feedback())
    expect(event.contexts?.feedback).toEqual({
      message: 'Broken for [Filtered] with [Filtered]',
      url: 'gather://g/abc/notes',
    })
    expect(event.user).toEqual({ id: 'user_1' })
    expect(JSON.stringify(event)).not.toContain('jane@example.nl')
    expect(JSON.stringify(event)).not.toContain('code=1')
  })

  it('leaves every other event to beforeSend', () => {
    const event = { message: 'jane@example.nl' }
    expect(sanitizeFeedbackEvent(event).message).toBe('jane@example.nl')
  })
})

describe('Albert Heijn (Naar AH, APP-1092)', () => {
  it('drops every breadcrumb to an AH host or the AH redirect', () => {
    for (const url of [
      'https://api.ah.nl/mobile-services/shoppinglist/v2/items',
      'https://login.ah.nl/secure/oauth/authorize?client_id=appie',
      'api.ah.nl/mobile-auth/v1/auth/token',
      'appie://login-exit?code=secret',
    ])
      expect(
        sanitizeBreadcrumb({ category: 'fetch', data: { url, method: 'PATCH' } }),
      ).toBeNull()
    expect(
      sanitizeBreadcrumb({ category: 'navigation', data: { to: 'appie://login-exit?code=x' } }),
    ).toBeNull()
  })

  it('keeps breadcrumbs to hosts that only look like AH', () => {
    expect(
      sanitizeBreadcrumb({ category: 'fetch', data: { url: 'https://brah.nl/x' } }),
    ).not.toBeNull()
  })

  it('redacts tokens in text and quoted bodies', () => {
    expect(sanitizeText('refresh_token=abc&x=1')).toBe('refresh_token=[Filtered]&x=1')
    expect(sanitizeText('refreshToken=abc')).toBe('refreshToken=[Filtered]')
    expect(
      sanitizeText('{"access_token":"aaa","refreshToken":"bbb","expires_in":1}'),
    ).toBe('{"access_token":"[Filtered]","refreshToken":"[Filtered]","expires_in":1}')
    expect(sanitizeText('{"clientId":"appie","code":"login-code"}')).toBe(
      '{"clientId":"appie","code":"[Filtered]"}',
    )
  })

  it('removes an AH request address from an event', () => {
    const event = sanitizeEvent({
      request: { method: 'PATCH', url: 'https://api.ah.nl/mobile-services/x' },
    } as ScrubbableEvent)
    expect(event.request).toEqual({ method: 'PATCH', url: undefined })
  })
})
