import { sanitizeBreadcrumb, sanitizeEvent } from '@gather/core/sentry-privacy'
import * as Sentry from '@sentry/react-native'
import { channel } from 'expo-updates'

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN

if (!__DEV__ && dsn) {
  Sentry.init({
    dsn,
    environment: channel ?? 'development',
    initialScope: { tags: { app: 'gather-tv', platform: 'tvos' } },
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: false,
    enableAutoPerformanceTracing: false,
    enableAppStartTracking: false,
    enableNativeFramesTracking: false,
    enableStallTracking: false,
    // Native breadcrumbs would bypass the shared JS scrubber.
    enableAutoBreadcrumbTracking: false,
    enableNetworkBreadcrumbs: false,
    beforeSend: (event) => sanitizeEvent(event),
    beforeBreadcrumb: (breadcrumb) => sanitizeBreadcrumb(breadcrumb),
  })
}

const reported = new WeakSet<Error>()

export function reportRenderError(error: Error) {
  if (__DEV__ || !dsn || reported.has(error)) return
  reported.add(error)
  try {
    Sentry.captureException(error)
  } catch {
    // A reporting failure must leave the router's retry screen usable.
  }
}
