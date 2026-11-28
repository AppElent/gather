/**
 * The TV's signed-in state (ADR-0053): the Clerk device-grant tokens, kept in
 * the keychain, and the short-lived Convex token they are swapped for. Convex
 * asks for a token through `convexToken`; this refreshes the Clerk token
 * silently, swaps it again when the Convex one runs out, and signs out when
 * Clerk or Convex no longer accept the grant.
 */
import {
  type ClerkTokens,
  exchangeForConvexToken,
  type GrantConfig,
  refreshClerkTokens,
  revokeClerkToken,
} from './deviceGrant'

export type SessionStore = {
  load(): Promise<ClerkTokens | null>
  save(tokens: ClerkTokens): Promise<void>
  clear(): Promise<void>
}

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in'

export type SignInResult = 'signed-in' | 'no-account' | 'failed'

/** A token this close to expiring is renewed first. */
const MARGIN_MS = 60_000

export class TvSession {
  status: SessionStatus = 'loading'
  private clerk: ClerkTokens | null = null
  private convex: { token: string; expiresAt: number } | null = null
  private pending: Promise<string | null> | null = null
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly deps: {
      grant: GrantConfig
      convexSiteUrl: string
      store: SessionStore
    },
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private setStatus(status: SessionStatus) {
    if (this.status === status) return
    this.status = status
    for (const listener of this.listeners) listener()
  }

  async restore(): Promise<void> {
    let tokens: ClerkTokens | null = null
    try {
      tokens = await this.deps.store.load()
    } catch {
      // An unreadable keychain item is a signed-out TV.
    }
    this.clerk = tokens
    this.setStatus(tokens ? 'signed-in' : 'signed-out')
  }

  /** Keep the device grant's tokens, if Convex accepts them for this person. */
  async signIn(tokens: ClerkTokens): Promise<SignInResult> {
    const swapped = await this.swap(tokens.accessToken)
    if (swapped.kind === 'no-account') {
      await this.revoke(tokens)
      return 'no-account'
    }
    if (swapped.kind !== 'token') return 'failed'
    this.clerk = tokens
    this.convex = { token: swapped.token, expiresAt: swapped.expiresAt }
    await this.deps.store.save(tokens)
    this.setStatus('signed-in')
    return 'signed-in'
  }

  async signOut(): Promise<void> {
    const tokens = this.clerk
    this.clerk = null
    this.convex = null
    this.pending = null
    await this.deps.store.clear().catch(() => {})
    this.setStatus('signed-out')
    if (tokens) await this.revoke(tokens)
  }

  /** What Convex's `fetchAccessToken` answers; null when there is none. */
  convexToken(forceRefresh: boolean): Promise<string | null> {
    const now = this.deps.grant.now()
    if (
      !forceRefresh &&
      this.convex &&
      this.convex.expiresAt - now > MARGIN_MS
    )
      return Promise.resolve(this.convex.token)
    this.pending ??= this.renew().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  private async renew(): Promise<string | null> {
    try {
      let clerk = await this.freshClerk(false)
      if (!clerk) return null
      let swapped = await this.swap(clerk.accessToken)
      if (swapped.kind === 'invalid-token') {
        // Clerk's token was refused before its time: refresh it once.
        clerk = await this.freshClerk(true)
        if (!clerk) return null
        swapped = await this.swap(clerk.accessToken)
      }
      if (swapped.kind === 'token') {
        this.convex = { token: swapped.token, expiresAt: swapped.expiresAt }
        return swapped.token
      }
      if (swapped.kind === 'retry-later') return null
      await this.signOut()
      return null
    } catch {
      // Offline: no token this time; Convex asks again when it reconnects.
      return null
    }
  }

  /** The Clerk tokens, refreshed when about to expire or when forced. */
  private async freshClerk(force: boolean): Promise<ClerkTokens | null> {
    const clerk = this.clerk
    if (!clerk) return null
    if (!force && clerk.expiresAt - this.deps.grant.now() > MARGIN_MS) return clerk
    if (!clerk.refreshToken) {
      await this.signOut()
      return null
    }
    const refreshed = await refreshClerkTokens(this.deps.grant, clerk.refreshToken)
    if (refreshed.kind === 'signed-out') {
      await this.signOut()
      return null
    }
    // Signed out while the refresh was under way.
    if (this.clerk !== clerk) return null
    this.clerk = refreshed.tokens
    await this.deps.store.save(refreshed.tokens)
    return refreshed.tokens
  }

  private swap(accessToken: string) {
    return exchangeForConvexToken(
      {
        convexSiteUrl: this.deps.convexSiteUrl,
        fetch: this.deps.grant.fetch,
        now: this.deps.grant.now,
      },
      accessToken,
    )
  }

  private async revoke(tokens: ClerkTokens) {
    // Revoking the refresh token ends the grant at Clerk; the access token
    // cannot be revoked and lives out its day (ADR-0053).
    await revokeClerkToken(
      this.deps.grant,
      tokens.refreshToken ?? tokens.accessToken,
    )
  }
}
