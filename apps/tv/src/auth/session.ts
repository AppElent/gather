/**
 * The TV's signed-in state (ADR-0053): the Clerk device-grant tokens, kept in
 * the keychain, and the short-lived Convex token they are swapped for. Convex
 * asks for a token through `convexToken`; this refreshes the Clerk token
 * silently, swaps it again when the Convex one runs out, and signs out when
 * Clerk or Convex no longer accept the grant. The TV key Convex hands out on
 * the first swap (APP-1006) is kept with the Clerk tokens and sent on every
 * later swap; signing the TV out on the phone or the web makes Convex refuse it.
 */
import {
  type ClerkTokens,
  type ExchangeResult,
  exchangeForConvexToken,
  type GrantConfig,
  refreshClerkTokens,
  revokeClerkToken,
  type TvCredential,
} from './deviceGrant'

/** What the keychain holds. `tvKey` is null for a sign-in from before keys. */
export type StoredSession = { tokens: ClerkTokens; tvKey: string | null }

function isTokens(value: unknown): value is ClerkTokens {
  if (!value || typeof value !== 'object') return false
  const tokens = value as Record<string, unknown>
  return (
    typeof tokens.accessToken === 'string' &&
    (tokens.refreshToken === null || typeof tokens.refreshToken === 'string') &&
    typeof tokens.expiresAt === 'number'
  )
}

/**
 * The keychain item (`secureStore.ts`): the Clerk token fields and `tvKey`, as
 * one JSON object. One from before TV keys reads with `tvKey` null.
 */
export function readStoredSession(raw: string | null): StoredSession | null {
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isTokens(parsed)) return null
  const { accessToken, refreshToken, expiresAt } = parsed
  const tvKey = (parsed as { tvKey?: unknown }).tvKey
  return {
    tokens: { accessToken, refreshToken, expiresAt },
    tvKey: typeof tvKey === 'string' && tvKey ? tvKey : null,
  }
}

export type SessionStore = {
  load(): Promise<StoredSession | null>
  save(session: { tokens: ClerkTokens; tvKey: string }): Promise<void>
  clear(): Promise<void>
}

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in'

export type SignInResult = 'signed-in' | 'no-account' | 'too-many-tvs' | 'failed'

/** A token this close to expiring is renewed first. */
const MARGIN_MS = 60_000
/** The first wait while Clerk or Convex cannot be reached, doubling after. */
const FIRST_RETRY_MS = 2_000
const MAX_RETRY_MS = 5 * 60_000
/** Right after the phone confirmed, a few quick tries before giving up. */
const SIGN_IN_ATTEMPTS = 3
const SIGN_IN_MAX_WAIT_MS = 10_000

type Renewal =
  | { kind: 'token'; token: string }
  /** Signed out, or the session it was for has ended. */
  | { kind: 'none' }
  /** Clerk or Convex could not answer; the grant still stands. */
  | { kind: 'retry'; afterMs: number | null }

const NONE: Renewal = { kind: 'none' }

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class TvSession {
  status: SessionStatus = 'loading'
  private clerk: ClerkTokens | null = null
  private tvKey: string | null = null
  private convex: { token: string; expiresAt: number } | null = null
  private pending: Promise<string | null> | null = null
  /**
   * Which sign-in the tokens belong to. Sign-in and sign-out move it on, so a
   * renewal still under way for an earlier one changes nothing.
   */
  private epoch = 0
  private readonly listeners = new Set<() => void>()
  private readonly sleep: (ms: number) => Promise<void>

  constructor(
    private readonly deps: {
      grant: GrantConfig
      convexSiteUrl: string
      store: SessionStore
      sleep?: (ms: number) => Promise<void>
    },
  ) {
    this.sleep = deps.sleep ?? wait
  }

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
    let stored: StoredSession | null = null
    try {
      stored = await this.deps.store.load()
    } catch {
      // An unreadable keychain item is a signed-out TV.
    }
    if (stored && !stored.tvKey) {
      // Signed in before TV keys (APP-1006): Convex no longer swaps for it.
      this.clerk = stored.tokens
      await this.signOut()
      return
    }
    this.clerk = stored?.tokens ?? null
    this.tvKey = stored?.tvKey ?? null
    this.setStatus(stored ? 'signed-in' : 'signed-out')
  }

  /**
   * Keep the device grant's tokens, if Convex accepts them for this person.
   * Anything short of that revokes them at Clerk: the person signs in again.
   * `name` is the TV's own, shown under Devices on the phone and the web.
   */
  async signIn(tokens: ClerkTokens, name: string): Promise<SignInResult> {
    const epoch = ++this.epoch
    const credential = { name }
    let swapped = await this.trySwap(tokens.accessToken, credential)
    for (
      let attempt = 1;
      attempt < SIGN_IN_ATTEMPTS && (!swapped || swapped.kind === 'retry-later');
      attempt++
    ) {
      await this.sleep(
        Math.min(
          swapped?.kind === 'retry-later'
            ? swapped.retryAfterMs
            : FIRST_RETRY_MS * attempt,
          SIGN_IN_MAX_WAIT_MS,
        ),
      )
      swapped = await this.trySwap(tokens.accessToken, credential)
    }
    if (epoch !== this.epoch || swapped?.kind !== 'token' || !swapped.tvKey) {
      await this.revoke(tokens)
      return swapped?.kind === 'no-account' || swapped?.kind === 'too-many-tvs'
        ? swapped.kind
        : 'failed'
    }
    const tvKey = swapped.tvKey
    try {
      await this.deps.store.save({ tokens, tvKey })
    } catch {
      await this.revoke(tokens)
      return 'failed'
    }
    this.clerk = tokens
    this.tvKey = tvKey
    this.convex = { token: swapped.token, expiresAt: swapped.expiresAt }
    this.setStatus('signed-in')
    return 'signed-in'
  }

  async signOut(): Promise<void> {
    this.epoch++
    const tokens = this.clerk
    this.clerk = null
    this.tvKey = null
    this.convex = null
    this.pending = null
    await this.deps.store.clear().catch(() => {})
    this.setStatus('signed-out')
    if (tokens) await this.revoke(tokens)
  }

  /**
   * Convex answered that this TV stands for nobody (APP-1006): it was signed
   * out on the phone or the web, which makes its token stop working at once.
   * Swap again now; Convex refuses the key, and the TV signs out.
   */
  async recheck(): Promise<void> {
    if (this.status === 'signed-in') await this.convexToken(true)
  }

  /**
   * What Convex's `fetchAccessToken` answers; null once signed out. While
   * Clerk or Convex cannot be reached it waits and tries again rather than
   * answer null: Convex treats null as signed out and does not ask again.
   */
  convexToken(forceRefresh: boolean): Promise<string | null> {
    const now = this.deps.grant.now()
    if (
      !forceRefresh &&
      this.convex &&
      this.convex.expiresAt - now > MARGIN_MS
    )
      return Promise.resolve(this.convex.token)
    if (!this.pending) {
      const pending = this.renew().finally(() => {
        if (this.pending === pending) this.pending = null
      })
      this.pending = pending
    }
    return this.pending
  }

  private async renew(): Promise<string | null> {
    const epoch = this.epoch
    for (let attempt = 0; ; attempt++) {
      const renewal = await this.renewOnce(epoch)
      if (renewal.kind === 'token') return renewal.token
      if (renewal.kind === 'none') return null
      await this.sleep(
        renewal.afterMs ?? Math.min(FIRST_RETRY_MS * 2 ** attempt, MAX_RETRY_MS),
      )
      if (epoch !== this.epoch) return null
    }
  }

  private async renewOnce(epoch: number): Promise<Renewal> {
    // The key of this sign-in, read before anything waits.
    const tvKey = this.tvKey
    try {
      let clerk = await this.freshClerk(epoch, false)
      if (!clerk) return NONE
      if (!tvKey) {
        await this.signOutIf(epoch)
        return NONE
      }
      let swapped = await this.swap(clerk.accessToken, { tvKey })
      if (epoch !== this.epoch) return NONE
      if (swapped.kind === 'invalid-token') {
        // Clerk's token was refused before its time: refresh it once.
        clerk = await this.freshClerk(epoch, true)
        if (!clerk) return NONE
        swapped = await this.swap(clerk.accessToken, { tvKey })
        if (epoch !== this.epoch) return NONE
      }
      if (swapped.kind === 'token') {
        this.convex = { token: swapped.token, expiresAt: swapped.expiresAt }
        return { kind: 'token', token: swapped.token }
      }
      if (swapped.kind === 'retry-later')
        return { kind: 'retry', afterMs: swapped.retryAfterMs }
      // Revoked (signed out on the phone or the web), no account, or a Clerk
      // token still refused after a refresh: sign out, which also ends the
      // grant at Clerk.
      await this.signOutIf(epoch)
      return NONE
    } catch {
      // Offline, or Clerk answering 5xx: the grant still stands.
      return epoch === this.epoch ? { kind: 'retry', afterMs: null } : NONE
    }
  }

  /** The Clerk tokens, refreshed when about to expire or when forced. */
  private async freshClerk(
    epoch: number,
    force: boolean,
  ): Promise<ClerkTokens | null> {
    const clerk = this.clerk
    if (!clerk || epoch !== this.epoch) return null
    if (!force && clerk.expiresAt - this.deps.grant.now() > MARGIN_MS) return clerk
    if (!clerk.refreshToken) {
      await this.signOutIf(epoch)
      return null
    }
    const refreshed = await refreshClerkTokens(this.deps.grant, clerk.refreshToken)
    if (epoch !== this.epoch) return null
    if (refreshed.kind === 'signed-out') {
      await this.signOutIf(epoch)
      return null
    }
    this.clerk = refreshed.tokens
    if (this.tvKey)
      await this.deps.store.save({ tokens: refreshed.tokens, tvKey: this.tvKey })
    return refreshed.tokens
  }

  private async signOutIf(epoch: number) {
    if (epoch === this.epoch) await this.signOut()
  }

  private swap(accessToken: string, tv: TvCredential): Promise<ExchangeResult> {
    return exchangeForConvexToken(
      {
        convexSiteUrl: this.deps.convexSiteUrl,
        fetch: this.deps.grant.fetch,
        now: this.deps.grant.now,
      },
      accessToken,
      tv,
    )
  }

  /** The swap, or null when Convex could not be reached. */
  private async trySwap(
    accessToken: string,
    tv: TvCredential,
  ): Promise<ExchangeResult | null> {
    try {
      return await this.swap(accessToken, tv)
    } catch {
      return null
    }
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
