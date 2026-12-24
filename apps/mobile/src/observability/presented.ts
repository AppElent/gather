/**
 * Holds shake-to-report around a presentation a promise reports the end of:
 * the share sheet, and those other native modules make (the notification
 * permission prompt, `expo-sharing`'s sheet). Apart from `native-presentation`
 * so the screens that share import no picker or browser module (APP-456).
 */
import { Share, type ShareContent, type ShareOptions } from 'react-native'

import { holdShakeToReport } from './shake-to-report'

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

/** The system share sheet, held until it closes (iOS answers then). */
export function shareSheet(content: ShareContent, options?: ShareOptions) {
  return whilePresented(() => Share.share(content, options))
}
