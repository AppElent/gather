/**
 * The back button every native stack draws: the chevron alone, with no
 * history menu behind a long press.
 *
 * That menu is UIKit's own, so it reports neither opening nor closing, and
 * react-native-screens has no event for it. A shake while it was up opened
 * Sentry's report form underneath (APP-2192). Every other menu holds
 * shake-to-report through `src/ui/menu.tsx`; this one cannot, so it is off.
 * Tap and edge swipe still go back one screen.
 *
 * Spread into each `<Stack>`'s `screenOptions`; a test holds every navigator
 * to it.
 */
export const stackBackButton = {
  headerBackButtonDisplayMode: 'minimal',
  headerBackButtonMenuEnabled: false,
} as const
