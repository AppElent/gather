import { type Locale, resolveLocale, SUPPORTED_LOCALES } from '@gather/core/i18n'
import { en, nl } from '@gather/core/messages'
import { useLocales } from 'expo-localization'

const MESSAGES = { en, nl }

/** The Apple TV's language, English when Gather does not speak it. */
export function useLocale(): Locale {
  const requested = useLocales()
    .map((locale) => locale.languageTag)
    .join(',')
  return resolveLocale(SUPPORTED_LOCALES, 'en', undefined, requested)
}

/** The message tree in the Apple TV's language. */
export function useMessages() {
  return MESSAGES[useLocale()]
}
