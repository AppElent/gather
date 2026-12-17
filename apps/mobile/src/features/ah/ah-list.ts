/**
 * Where Naar AH is offered (APP-1185). iOS only, with the Winkel setting that
 * turns it on: on Android nothing hands appie:// back to Gather, so a login
 * never finishes there. Decided in APP-1191: it stays off while Android is
 * paused (docs/runbooks/mobile-releases.md).
 */
import { Platform } from 'react-native'

import type { TaskList } from '../../modules/tasks/types'

export const NAAR_AH_OFFERED = Platform.OS === 'ios'

/** A list with Naar AH in its action row and an AH product per item. */
export function isAhList(list: Pick<TaskList, 'grocery' | 'retailer'>) {
  return NAAR_AH_OFFERED && list.grocery && list.retailer === 'albert-heijn'
}
