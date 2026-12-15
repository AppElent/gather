import { moduleById } from '@gather/core/modules'
import { pinnedModules } from '@gather/core/pins'

export function webPins(stored?: readonly string[]) {
  return pinnedModules(stored).filter((module) => module.status !== 'absent')
}

/** Web reordering leaves a phone-only pin in its original slot. */
export function reorderWebPins(
  stored: readonly string[],
  visible: readonly string[],
) {
  let index = 0
  return stored.map((id) =>
    moduleById(id)?.status === 'absent' ? id : visible[index++],
  )
}
