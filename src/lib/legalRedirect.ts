// The Worker's 301 for the old /privacy and /support (APP-630): the pages live
// on appelent.nl now, in the visitor's language (the `lang` cookie, then
// Accept-Language, like the app itself).
import { resolveLocale, SUPPORTED_LOCALES } from '@gather/core/i18n'
import { type LegalPage, legalPageUrl } from '@gather/core/legal'

const LEGAL_PATHS: Record<string, LegalPage> = {
  '/privacy': 'privacy',
  '/support': 'support',
}

export function legalRedirect(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const path = new URL(request.url).pathname.replace(/\/+$/, '')
  const page = LEGAL_PATHS[path]
  if (!page) return null
  const cookie = request.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((entry) => entry.startsWith('lang='))
    ?.slice('lang='.length)
  const locale = resolveLocale(
    SUPPORTED_LOCALES,
    'en',
    cookie,
    request.headers.get('accept-language') ?? undefined,
  )
  return new Response(null, {
    status: 301,
    headers: {
      Location: legalPageUrl(page, locale),
      'Cache-Control': 'private, max-age=86400',
      Vary: 'Cookie, Accept-Language',
    },
  })
}
