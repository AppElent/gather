/**
 * The background refresh's token (APP-1839): signed out only when Clerk is
 * ready and has no session; otherwise a token as `ClerkConvexAuth` asks it.
 */
import { expect, test, vi } from 'vitest'

import { convexTokenFrom, whenClerkLoaded } from './clerk-convex-token'

type Clerk = Parameters<typeof convexTokenFrom>[0]

function session(aud: string | undefined, token: string | null = 'jwt') {
  const getToken = vi.fn(async () => token)
  return {
    getToken,
    value: {
      getToken,
      lastActiveToken: aud ? { jwt: { claims: { aud } } } : null,
    } as unknown as NonNullable<Clerk['session']>,
  }
}

test('no session on a ready Clerk is a sign-out', async () => {
  expect(await convexTokenFrom({ status: 'ready', session: null })).toBeNull()
})

test('no session on a degraded or failed Clerk is not known', async () => {
  for (const status of ['degraded', 'error'] as const)
    await expect(convexTokenFrom({ status, session: null })).rejects.toThrow()
})

test('asks the convex template, unless the session token already is one', async () => {
  const templated = session(undefined)
  expect(await convexTokenFrom({ status: 'ready', session: templated.value })).toBe('jwt')
  expect(templated.getToken).toHaveBeenCalledWith({ template: 'convex' })

  const minted = session('convex')
  await convexTokenFrom({ status: 'degraded', session: minted.value })
  expect(minted.getToken).toHaveBeenCalledWith()
})

test('an empty token is a failure, not a sign-out', async () => {
  await expect(
    convexTokenFrom({ status: 'ready', session: session(undefined, null).value }),
  ).rejects.toThrow()
})

test('waits for Clerk to load, and gives up after the timeout', async () => {
  const clerk = { status: 'loading', session: null } as { status: Clerk['status']; session: null }
  setTimeout(() => {
    clerk.status = 'ready'
  }, 5)
  expect(await whenClerkLoaded(clerk, { timeoutMs: 1000, pollMs: 1 })).toBe(clerk)

  await expect(
    whenClerkLoaded({ status: 'loading', session: null }, { timeoutMs: 5, pollMs: 1 }),
  ).rejects.toThrow('Clerk did not load')
})
