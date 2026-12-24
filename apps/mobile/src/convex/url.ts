/**
 * The deployment's URL, apart from `provider.tsx` so a background run
 * (APP-1839, APP-1902) can call Convex over HTTP without opening the app's
 * websocket client.
 *
 * **Static dot access on `process.env` is load-bearing**: Metro substitutes
 * `EXPO_PUBLIC_*` textually at build time, so a computed read yields
 * `undefined` in a release build while appearing to work in dev.
 *
 * The URL is required rather than optional. A missing one is a misconfigured
 * checkout, and failing at import is louder than a client that quietly never
 * connects.
 */
const CONVEX_URL_SET = process.env.EXPO_PUBLIC_CONVEX_URL

if (!CONVEX_URL_SET) {
  throw new Error(
    'EXPO_PUBLIC_CONVEX_URL is not set. Add it to apps/mobile/.env.local (see .env.example).',
  )
}

export const CONVEX_URL: string = CONVEX_URL_SET
