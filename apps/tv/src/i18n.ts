import { type Locale, resolveLocale, SUPPORTED_LOCALES } from '@gather/core/i18n'
import { en, nl } from '@gather/core/messages'
import { useLocales } from 'expo-localization'

const MESSAGES = { en, nl }

/** Development only: the sample screens' language (`src/preview`). */
let previewLocale: Locale | null = null
export function setPreviewLocale(locale: Locale) {
  if (__DEV__) previewLocale = locale
}

/** The Apple TV's language, English when Gather does not speak it. */
export function useLocale(): Locale {
  const requested = useLocales()
    .map((locale) => locale.languageTag)
    .join(',')
  return previewLocale ?? resolveLocale(SUPPORTED_LOCALES, 'en', undefined, requested)
}

/** The message tree in the Apple TV's language. */
export function useMessages() {
  return MESSAGES[useLocale()]
}
