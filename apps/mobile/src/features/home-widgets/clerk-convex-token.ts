/**
 * A Convex token from the app's Clerk instance outside React, for the widgets'
 * background refresh (APP-1839). It asks as `ClerkConvexAuth` does, and says
 * "signed out" (null) only when Clerk has loaded and knows nobody is in:
 * offline, Clerk can be up without the session, and that is not a sign-out.
 */
import type { getClerkInstance } from '@clerk/expo'

type ClerkLike = Pick<ReturnType<typeof getClerkInstance>, 'status' | 'session'>

/** Waits while Clerk loads; the app's providers load it. */
export async function whenClerkLoaded<C extends ClerkLike>(
  clerk: C,
  { timeoutMs, pollMs = 250 }: { timeoutMs: number; pollMs?: number },
): Promise<C> {
  const deadline = Date.now() + timeoutMs
  while (clerk.status === 'loading') {
    if (Date.now() > deadline) throw new Error('Clerk did not load')
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
  return clerk
}

export async function convexTokenFrom(
  clerk: ClerkLike,
): Promise<string | null> {
  const session = clerk.session
  if (!session) {
    if (clerk.status !== 'ready') throw new Error(`Clerk is ${clerk.status}`)
    return null
  }
  // A session token already minted for Convex needs no template.
  const aud = session.lastActiveToken?.jwt?.claims?.aud
  const token =
    aud === 'convex'
      ? await session.getToken()
      : await session.getToken({ template: 'convex' })
  if (!token) throw new Error('No Convex token')
  return token
}
