/**
 * Shake to report a problem, but never over a sheet, modal or alert.
 *
 * Sentry's feedback form is a React Native `Modal` mounted at the app root, so
 * iOS presents it from the root view controller. While a sheet (a
 * `NativeSheet`, a presented route or any other `Modal`) is already presented
 * there, UIKit refuses the second presentation, and only the form's dark
 * backdrop renders behind the sheet with no way to close it. So the shake
 * listener runs only while nothing is presented: every sheet and modal holds a
 * blocker for as long as it is visible, and a shake during that time does
 * nothing. Native presentations (`Alert`, `ActionSheetIOS`, the image pickers,
 * the share sheet, permission prompts) come from the same root view
 * controller, so they hold one too, through `native-presentation`, and so do
 * native menus, through `src/ui/menu`.
 *
 * Copied from Foundry (AppElent/workouts, APP-216 and APP-258), as APP-439
 * asked.
 */
import { useEffect } from 'react'
import { Platform } from 'react-native'

/**
 * Sentry's shake switch, handed in by `init.ts` so this module imports no SDK:
 * menus and sheets everywhere import it (APP-456).
 */
export interface ShakeSwitch {
  enableFeedbackOnShake(): void
  disableFeedbackOnShake(): void
}

/** A sheet still animates out after it leaves state; shake waits for that. */
export const DISMISS_SETTLE_MS = 600

let blockers = 0
let started: ShakeSwitch | undefined
let listening = false

function sync() {
  const shouldListen = started !== undefined && blockers === 0
  if (shouldListen === listening) return
  listening = shouldListen
  if (shouldListen) started?.enableFeedbackOnShake()
  else started?.disableFeedbackOnShake()
}

/** Turns shake-to-report on. Call once, after `Sentry.init`, with `Sentry`. */
export function startShakeToReport(sentry: ShakeSwitch) {
  // iOS only (APP-439): Android is paused and web has no shake.
  if (Platform.OS !== 'ios') return
  started = sentry
  sync()
}

/**
 * Pauses shake-to-report until the returned release runs, then for
 * `DISMISS_SETTLE_MS` more. For imperative native presentations (alerts,
 * action sheets, pickers); release is idempotent, so call it on every exit
 * path.
 */
export function holdShakeToReport(): () => void {
  blockers += 1
  sync()
  let released = false
  return () => {
    if (released) return
    released = true
    setTimeout(() => {
      // Clamped: a Fast Refresh of this module resets the count under
      // still-held blockers.
      blockers = Math.max(0, blockers - 1)
      sync()
    }, DISMISS_SETTLE_MS)
  }
}

const touchHolds = new Set<() => void>()

/**
 * Pauses shake-to-report until the returned release runs or the app sees its
 * next touch, whichever is first (APP-456). For a presentation that may not
 * say when it closed (a SwiftUI menu says neither that it opened nor that it
 * closed; a share whose follow-up dialog is cancelled never answers): while it
 * is up it takes every touch, so the app's next touch means it is gone. A hold
 * begun while a touch is dispatched outlives that touch: the root view's
 * capture handler has already run for it. Release is idempotent.
 */
export function holdUntilNextTouch(): () => void {
  const release = holdShakeToReport()
  const end = () => {
    touchHolds.delete(end)
    release()
  }
  touchHolds.add(end)
  return end
}

/** Ends every touch hold. The root view calls it as each touch starts. */
export function releaseTouchHolds() {
  for (const end of [...touchHolds]) end()
}

/** Pauses shake-to-report while `active` is true, for a visible sheet or modal. */
export function useShakeToReportBlocker(active: boolean) {
  useEffect(() => {
    if (!active) return
    return holdShakeToReport()
  }, [active])
}

/** Native-stack presentations that cover the screen with a presented controller. */
const PRESENTED = new Set([
  'modal',
  'transparentModal',
  'containedModal',
  'containedTransparentModal',
  'fullScreenModal',
  'formSheet',
  'pageSheet',
])

export function isPresentedRoute(presentation: string | undefined) {
  return presentation !== undefined && PRESENTED.has(presentation)
}

/** Whether a stack shows any sheet or modal route (the `Stack` `layout` gate). */
export function hasPresentedRoute(
  state: { routes: readonly { key: string }[] },
  descriptors: Record<string, { options: { presentation?: string } } | undefined>,
) {
  return state.routes.some((route) =>
    isPresentedRoute(descriptors[route.key]?.options.presentation),
  )
}

/** Test-only: forget all state between tests. */
export function resetShakeToReportForTests() {
  blockers = 0
  started = undefined
  listening = false
  touchHolds.clear()
}
