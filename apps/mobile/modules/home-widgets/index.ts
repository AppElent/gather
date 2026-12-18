/**
 * The JavaScript face of the local Home Screen widgets module (APP-1256). iOS
 * only; elsewhere, and in a build without the module, every call does nothing.
 * Build the snapshot with `src/features/home-widgets/widget-snapshot.ts`.
 */
import { requireOptionalNativeModule } from 'expo'

declare class GatherHomeWidgets {
  write(json: string): Promise<boolean>
  clear(): Promise<void>
}

const native = requireOptionalNativeModule<GatherHomeWidgets>('GatherHomeWidgets')

/** Whether this build has widgets to feed: iOS with the module. */
export const homeWidgetsSupported = native !== null

/** Replaces what the widgets draw and asks them to draw again. */
export async function writeWidgetSnapshot(snapshot: object): Promise<boolean> {
  if (!native) return false
  return await native.write(JSON.stringify(snapshot))
}

/** Every widget shows "Open Gather" until the next snapshot. */
export async function clearWidgetSnapshot(): Promise<void> {
  await native?.clear()
}
