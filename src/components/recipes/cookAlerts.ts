/**
 * Telling a cook a timer ended while the recipe's tab is in the background
 * (APP-1827), the web twin of the phone's local notification.
 *
 * The browser's own question is asked only from the dock's "Turn on", a
 * click, never on load. "Not now" is remembered in this browser, so the dock
 * asks once. The notification goes through the service worker when there is
 * one (Chrome on Android has no `new Notification`), and the worker's
 * `notificationclick` (`public/sw-notifications.js`) brings the tab back.
 */

const DECLINED_KEY = 'gather:recipes:cook:alerts-declined'

/**
 * `ask` until the person answered, `on` once allowed, `declined` after "Not
 * now" (the browser could still ask, so the dock keeps a "Turn on"), `off`
 * when the browser refused, `unsupported` without the Notification API.
 */
export type CookAlerts = 'ask' | 'on' | 'declined' | 'off' | 'unsupported'

function notificationApi(): typeof Notification | null {
  return typeof window !== 'undefined' && 'Notification' in window
    ? window.Notification
    : null
}

function declined(): boolean {
  try {
    return window.localStorage.getItem(DECLINED_KEY) === '1'
  } catch {
    return false
  }
}

export function readCookAlerts(): CookAlerts {
  const api = notificationApi()
  if (!api) return 'unsupported'
  if (api.permission === 'granted') return 'on'
  if (api.permission === 'denied') return 'off'
  return declined() ? 'declined' : 'ask'
}

/** Asks the browser; call from a click. */
export async function requestCookAlerts(): Promise<CookAlerts> {
  const api = notificationApi()
  if (!api) return 'unsupported'
  try {
    await api.requestPermission()
  } catch {
    // An old browser without the promise form, or a refusal: read it back.
  }
  return readCookAlerts()
}

export function declineCookAlerts() {
  try {
    window.localStorage.setItem(DECLINED_KEY, '1')
  } catch {
    // Storage refused: the dock asks again next time.
  }
}

/** Shows the notification; a refusal or a failure shows nothing. */
export async function showCookAlert({
  title,
  body,
  tag,
  url,
}: {
  title: string
  body: string
  tag: string
  url: string
}) {
  const api = notificationApi()
  if (api?.permission !== 'granted') return
  const options = { body, tag, data: { url }, icon: '/pwa-192x192.png' }
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration?.active) {
      await registration.showNotification(title, options)
      return
    }
  } catch {
    // No worker to show it (not yet active): try the page's own below.
  }
  try {
    const notification = new api(title, options)
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  } catch {
    // Chrome on Android has no constructor: the tab title still says so.
  }
}
