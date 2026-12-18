/**
 * A recipe step's timer, as a local notification (APP-1257).
 *
 * Scheduled on this phone when the timer starts, so it fires with Gather in
 * the background or closed; no server is involved. A tap opens the recipe
 * through the same `/g/<slug>/…` path a push carries (`PushTapLinks`). While
 * Gather is open the banner is held back (`push-device.ts`), because the
 * recipe page shows the timer ending itself.
 *
 * iOS only, like every notification here: on Android the timer runs in the
 * app and nothing is scheduled.
 */
import { notificationPath } from '@gather/core/notifications'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

const KIND = 'cook-timer'

export function isCookTimerNotification(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { kind?: unknown }).kind === KIND
  )
}

/** Schedules the notification; resolves to its id, or undefined if none. */
export async function scheduleCookTimer({
  seconds,
  title,
  body,
  groupSlug,
  recipeId,
}: {
  seconds: number
  title: string
  body: string
  groupSlug: string
  recipeId: string
}): Promise<string | undefined> {
  if (Platform.OS !== 'ios') return undefined
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: {
          kind: KIND,
          url: notificationPath(groupSlug, { type: 'recipe', id: recipeId }),
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round(seconds)),
        repeats: false,
      },
    })
  } catch {
    // Not allowed, or the scheduler refused: the timer still runs in the app.
    return undefined
  }
}

export async function cancelCookTimer(id: string | undefined) {
  if (!id || Platform.OS !== 'ios') return
  try {
    await Notifications.cancelScheduledNotificationAsync(id)
  } catch {
    // Already delivered or gone.
  }
}
