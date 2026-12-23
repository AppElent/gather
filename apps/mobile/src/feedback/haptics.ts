/**
 * The phone's haptic vocabulary, as decided in `apps/mobile/DESIGN_SYSTEM.md`.
 *
 * **Call sites name events, never intensities.** `haptics.itemCompleted()`, not
 * `impactAsync(Heavy)` — so that the question "how hard should completing a task
 * feel" is answered once, here, instead of being re-answered by whoever writes
 * the next screen. It is also the only place Android's own vocabulary differs
 * from iOS's, and the only place a future "reduce haptics" preference would go.
 *
 * **Nothing here is ever the only signal.** iOS silently plays nothing in Low
 * Power Mode, when the user has turned haptics off, while the camera is open,
 * and during dictation. A confirmation that exists only as a buzz did not
 * happen for those people.
 *
 * Every call is fire-and-forget and swallows its rejection: a haptic that fails
 * is not an error worth surfacing, and it must never take a save down with it.
 */
import * as Haptics from 'expo-haptics'

const isAndroid = process.env.EXPO_OS === 'android'

/** Fire-and-forget. A failed haptic is not a failure the user needs told about. */
function play(run: () => Promise<void>) {
  run().catch(() => {})
}

/**
 * When the last success and the last set-completed played: a save and the
 * done moment it caused are one outcome, in whichever order they arrive.
 */
let lastSuccess = 0
let lastSetCompleted = -Infinity
/** A done moment within this long of a save is that save's outcome. */
const SAME_OUTCOME_MS = 1500

function success() {
  lastSuccess = Date.now()
  play(() =>
    isAndroid
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  )
}

export const haptics = {
  /** A toggle, a segmented control, a picker step: the selection moved. */
  selectionChanged() {
    play(() => Haptics.selectionAsync())
  },

  /** A record was written — a quick add saved, a form submitted. */
  itemSaved() {
    // The done moment this save caused already played (the query can beat
    // the mutation's callback). Only that one save: the next plays its own.
    const caused = Date.now() - lastSetCompleted < SAME_OUTCOME_MS
    lastSetCompleted = -Infinity
    if (caused) return
    success()
  },

  /** A task completed, an item ticked off. Same feel as a save: an outcome. */
  itemCompleted() {
    success()
  },

  /**
   * The last thing of a set got done ("Week planned"). A success, unless the
   * save that finished it just played one: finishing the week buzzes once.
   */
  setCompleted() {
    if (Date.now() - lastSuccess < SAME_OUTCOME_MS) return
    lastSetCompleted = Date.now()
    success()
  },

  /** Validation refused the input, or a write came back rejected. */
  actionFailed() {
    play(() =>
      isAndroid
        ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject)
        : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
    )
  },

  /**
   * A swipe crossed the point where releasing would act. The one haptic that
   * genuinely carries information: it is how you know you have gone far enough
   * without watching the row.
   */
  swipeThresholdPassed() {
    play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
  },

  /** A press-and-hold opened a context menu. */
  menuOpened() {
    play(() =>
      isAndroid
        ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
    )
  },

  /** A pull-to-refresh passed its threshold and fired. */
  refreshStarted() {
    play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
  },
}
