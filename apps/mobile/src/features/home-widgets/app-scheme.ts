/** The variant's URL scheme, from `app.config.ts`: widget links start with it. */
import Constants from 'expo-constants'

export function appScheme(): string {
  const scheme = Constants.expoConfig?.scheme
  return (Array.isArray(scheme) ? scheme[0] : scheme) ?? 'gather'
}
