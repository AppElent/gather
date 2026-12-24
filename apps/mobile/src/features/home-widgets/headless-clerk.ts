/**
 * Loads Clerk without React, for a widgets refresh that runs in a background
 * launch (APP-1902). iOS then starts JavaScript with no scene
 * (`plugins/headless-react-native/`), so no `ClerkProvider` mounts to load it.
 *
 * Only before a React root started: once `app/_layout.tsx` is evaluated, the
 * provider loads Clerk and the refresh waits for it (`whenClerkLoaded`).
 *
 * clerk-js guards `load` only by `loaded`, so two loads at once each fetch and
 * set the client. When the app opens during a load started here, the
 * provider's `load` call waits for it instead, and runs only if Clerk is still
 * not loaded after it (offline, say).
 */

type Load = (options?: Record<string, unknown>) => Promise<void>

export type LoadableClerk = { readonly loaded: boolean; load: Load }

export function createHeadlessClerkLoader() {
  let reactRootStarted = false
  let pending: Promise<void> | null = null

  return {
    /** From `app/_layout.tsx`: the provider owns loading from here on. */
    markReactRootStarted() {
      reactRootStarted = true
    },

    /** Loads `clerk` unless React or an earlier call did. Never rejects. */
    load(clerk: LoadableClerk, options: Record<string, unknown>): Promise<void> {
      if (pending) return pending
      if (reactRootStarted || clerk.loaded) return Promise.resolve()

      const load = clerk.load
      const waitingLoad: Load = async (providerOptions) => {
        await pending
        if (!clerk.loaded) await load.call(clerk, providerOptions)
      }
      clerk.load = waitingLoad
      pending = load
        .call(clerk, options)
        .catch(() => {
          // The refresh sees Clerk not ready and leaves the widgets as they are.
        })
        .finally(() => {
          if (clerk.load === waitingLoad) clerk.load = load
          // A failed load is tried again by the next run.
          pending = null
        })
      return pending
    },
  }
}

export const headlessClerk = createHeadlessClerkLoader()
