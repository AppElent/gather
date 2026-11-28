/**
 * Signs Gather TV's tokens (APP-644, ADR-0053). Only `POST /tv/v1/token`
 * (`lib/tvHttp.ts`) calls `mint`, after it verified the Clerk device-grant
 * token. Nothing else in Gather calls `ctx.auth.signJwt`
 * (`connectedAppsGuard.test.ts`), so every token this deployment signs is a
 * read-only TV token, and each names the `tvGrants` row of its TV (APP-1006).
 */
import { HOUR, RateLimiter } from '@convex-dev/rate-limiter'
import { v } from 'convex/values'
import { components } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { internalMutation } from './_generated/server'
import { MCP_READ_SCOPE, TV_GRANT_CLAIM } from './lib/connectedApps'
import { notifyTvSignedIn } from './lib/notifications'
import { getUserByClerkId } from './lib/sharing'
import { MAX_TVS, TV_AUDIENCE, tvName, tvTokenLifetime } from './lib/tvAuth'

/**
 * A TV swaps a token about once an hour, and again when the app starts or the
 * backend asks; far above one living room, far below a script.
 */
export const tvLimits = new RateLimiter(components.rateLimiter, {
  /** Per person: TV tokens signed. */
  tvTokens: { kind: 'token bucket', rate: 30, period: HOUR, capacity: 30 },
})

/**
 * A TV's last swap is written at most this often. A TV swaps about hourly, so
 * this mostly guards against retries; each write re-runs the TV's queries.
 */
const SEEN_EVERY_MS = 10 * 60_000

export const mint = internalMutation({
  args: {
    /** The Clerk user, from the verified device-grant token. */
    subject: v.string(),
    clientId: v.string(),
    /** When the Clerk token expires, in seconds since the epoch. */
    clerkExpiresAt: v.number(),
    /**
     * Which TV (APP-1006): a new one right after the QR sign-in, with the hash
     * of the key the HTTP action made for it, or one that sent its key back.
     */
    grant: v.union(
      v.object({ kind: v.literal('new'), keyHash: v.string(), name: v.string() }),
      v.object({ kind: v.literal('existing'), keyHash: v.string() }),
    ),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), token: v.string(), expiresIn: v.number() }),
    v.object({ ok: v.literal(false), reason: v.literal('no-account') }),
    v.object({ ok: v.literal(false), reason: v.literal('expired') }),
    v.object({ ok: v.literal(false), reason: v.literal('revoked') }),
    v.object({ ok: v.literal(false), reason: v.literal('too-many-tvs') }),
    v.object({
      ok: v.literal(false),
      reason: v.literal('rate-limited'),
      retryAfterMs: v.number(),
    }),
  ),
  handler: async (ctx, { subject, clientId, clerkExpiresAt, grant }) => {
    // Someone who never opened Gather, or whose account is being deleted,
    // has nothing for the TV to show.
    const user = await getUserByClerkId(ctx, subject)
    if (!user || user.deletedAt)
      return { ok: false as const, reason: 'no-account' as const }
    const expiresIn = tvTokenLifetime(clerkExpiresAt, Date.now())
    // The HTTP route refuses an expired Clerk token first; this is the last
    // second of one (or within its clock tolerance). The TV refreshes it.
    if (expiresIn < 1) return { ok: false as const, reason: 'expired' as const }

    // A key nobody holds any more (signed out from the phone or web) or
    // somebody else's: one answer, so a key says nothing.
    const existing =
      grant.kind === 'existing'
        ? await ctx.db
            .query('tvGrants')
            .withIndex('by_key_hash', (q) => q.eq('keyHash', grant.keyHash))
            .first()
        : null
    if (grant.kind === 'existing' && existing?.userId !== user._id)
      return { ok: false as const, reason: 'revoked' as const }
    if (grant.kind === 'new') {
      const signedIn = await ctx.db
        .query('tvGrants')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .take(MAX_TVS)
      if (signedIn.length >= MAX_TVS)
        return { ok: false as const, reason: 'too-many-tvs' as const }
    }

    const limited = await tvLimits.limit(ctx, 'tvTokens', { key: user._id })
    if (!limited.ok)
      return {
        ok: false as const,
        reason: 'rate-limited' as const,
        retryAfterMs: limited.retryAfter,
      }

    const now = Date.now()
    let grantId: Id<'tvGrants'>
    if (existing) {
      grantId = existing._id
      if (now - existing.lastSeenAt >= SEEN_EVERY_MS)
        await ctx.db.patch(existing._id, { lastSeenAt: now })
    } else {
      const name = tvName(grant.kind === 'new' ? grant.name : '')
      grantId = await ctx.db.insert('tvGrants', {
        userId: user._id,
        keyHash: grant.keyHash,
        name,
        createdAt: now,
        lastSeenAt: now,
      })
      // Every new TV, so one signed in again after a sign-out is seen too
      // (APP-1008, ADR-0053 § Device-code phishing).
      await notifyTvSignedIn(ctx, user._id, name)
    }

    const token = await ctx.auth.signJwt({
      claims: {
        aud: TV_AUDIENCE,
        sub: subject,
        client_id: clientId,
        // Never gather:write, whatever Clerk granted; connectedApps.ts also
        // reads every token of this issuer as read-only.
        scope: MCP_READ_SCOPE,
        // The TV's row: getGatedIdentity refuses the token once it is gone.
        [TV_GRANT_CLAIM]: grantId,
      },
      expiresInSeconds: expiresIn,
    })
    return { ok: true as const, token, expiresIn }
  },
})
