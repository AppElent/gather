import { moduleById } from '@gather/core/modules'
import { pinnedModules } from '@gather/core/pins'

/**
 * A Module the web shows in its navigation: one with a real web feature. A
 * phone-only Module (`absent`) and one whose web route only says it is on the
 * phone app (`placeholder`, APP-1262) stay out of the sidebar and All.
 */
export function onWebNav(module: { status: string } | undefined) {
  return module?.status === 'live'
}

export function webPins(stored?: readonly string[]) {
  return pinnedModules(stored).filter(onWebNav)
}

/** Web reordering leaves a pin the web does not show in its original slot. */
export function reorderWebPins(
  stored: readonly string[],
  visible: readonly string[],
) {
  let index = 0
  return stored.map((id) =>
    onWebNav(moduleById(id)) ? visible[index++] : id,
  )
}
