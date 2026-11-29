/**
 * The JavaScript face of the local WatchConnectivity module (APP-654). iOS
 * only; elsewhere, and in a build without the module, every call reports
 * `supported: false` and sends nothing. Build the context with
 * `src/features/watch/pairing/watch-pairing-context.ts`.
 */
import { type EventSubscription, type NativeModule, requireOptionalNativeModule } from 'expo'

export type WatchState =
  | { supported: false }
  | {
      supported: true
      activated: boolean
      paired: boolean
      watchAppInstalled: boolean
      /** A context waits for the session, a paired watch or the watch app. */
      pending: boolean
      lastError?: string
    }

type Events = { onStateChange: (state: WatchState) => void }

declare class GatherWatchConnectivity extends NativeModule<Events> {
  updateContext(context: Record<string, unknown>): Promise<'sent' | 'queued'>
  getState(): WatchState
}

const native = requireOptionalNativeModule<GatherWatchConnectivity>('GatherWatchConnectivity')

/** Hands the watch its context. `'queued'` goes out by itself later. */
export async function updateWatchContext(context: Record<string, unknown>): Promise<'sent' | 'queued' | 'unsupported'> {
  if (!native) return 'unsupported'
  return await native.updateContext(context)
}

export function getWatchState(): WatchState {
  return native?.getState() ?? { supported: false }
}

export function addWatchStateListener(listener: (state: WatchState) => void): EventSubscription | null {
  return native?.addListener('onStateChange', listener) ?? null
}
