import type { Locale } from './i18n'

// The privacy policy and support page live on appelent.nl, one for every
// AppElent app (APP-630). The web's old /privacy and /support answer 301
// there (src/lib/legalRedirect.ts); the web and the phone link there directly.
//
// When a Module starts storing a new kind of data, or a new service starts
// receiving any, update Gather's rows of that policy in AppElent/appelent-site
// (apps/www/src/i18n/en.ts and nl.ts) in the same change.

export type LegalPage = 'privacy' | 'support'

const SITE = 'https://appelent.nl'
/** Gather's section in the shared policy. */
const APP_SECTION = 'app-gather'

/** appelent.nl's page in the given language: Dutch at the root, English under /en. */
export function legalPageUrl(page: LegalPage, locale: Locale): string {
  const prefix = locale === 'nl' ? '' : '/en'
  const hash = page === 'privacy' ? `#${APP_SECTION}` : ''
  return `${SITE}${prefix}/${page}${hash}`
}
