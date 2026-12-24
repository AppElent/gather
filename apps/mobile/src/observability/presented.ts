/**
 * Holds shake-to-report around a presentation a promise reports the end of:
 * the share sheet, and those other native modules make (the notification
 * permission prompt, `expo-sharing`'s sheet). Apart from `native-presentation`
 * so the screens that share import no picker or browser module (APP-456).
 */
// biome-ignore lint/style/noRestrictedImports: this is the share sheet's wrapper.
import { Share, type ShareContent, type ShareOptions } from 'react-native'

import { holdShakeToReport, holdUntilNextTouch } from './shake-to-report'

/**
 * Holds shake-to-report while `open`'s presentation is up: from the call
 * until its promise settles, which for each one used here is when it closes.
 */
export async function whilePresented<T>(open: () => Promise<T>): Promise<T> {
  const release = holdShakeToReport()
  try {
    return await open()
  } finally {
    release()
  }
}

/**
 * The system share sheet, held until it answers or the app's next touch. iOS
 * answers when it closes, except after a destination's own dialog is
 * cancelled: React Native calls neither callback then, and the promise never
 * settles.
 */
export async function shareSheet(content: ShareContent, options?: ShareOptions) {
  const release = holdUntilNextTouch()
  try {
    return await Share.share(content, options)
  } finally {
    release()
  }
}
