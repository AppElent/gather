/**
 * Puts every iPhone widget back to "Open Gather" (APP-1256): on sign-out, on
 * account deletion (`useForgetAccount`), with no Group, and on a Group switch
 * until the new Group's snapshot arrives (`home-widgets-sync.tsx`).
 */
import { clearWidgetSnapshot } from '../../../modules/home-widgets'
import {
  clearPreference,
  PREFERENCE_KEYS,
} from '../../prefs/localPreference'

export function forgetHomeWidgets() {
  clearPreference(PREFERENCE_KEYS.widgetsGroup)
  void clearWidgetSnapshot()
}
