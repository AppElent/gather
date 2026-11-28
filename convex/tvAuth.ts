/**
 * Signs Gather TV's tokens (APP-644, ADR-0053). Only `POST /tv/v1/token`
 * (`lib/tvHttp.ts`) calls `mint`, after it verified the Clerk device-grant
 * token. Nothing else in Gather calls `ctx.auth.signJwt`
 * (`connectedAppsGuard.test.ts`), so every token this deployment signs is a
 * read-only TV token.
 */
import { HOUR, RateLimiter } from '@convex-dev/rate-limiter'
import { v } from 'convex/values'
import { components } from './_generated/api'
import { internalMutation } from './_generated/server'
import { MCP_READ_SCOPE } from './lib/connectedApps'
import { getUserByClerkId } from './lib/sharing'
import { TV_AUDIENCE, tvTokenLifetime } from './lib/tvAuth'

/**
 * A TV swaps a token about once an hour, and again when the app starts or the
 * backend asks; far above one living room, far below a script.
 */
export const tvLimits = new RateLimiter(components.rateLimiter, {
  /** Per person: TV tokens signed. */
  tvTokens: { kind: 'token bucket', rate: 30, period: HOUR, capacity: 30 },
})

export const mint = internalMutation({
  args: {
    /** The Clerk user, from the verified device-grant token. */
    subject: v.string(),
    clientId: v.string(),
    /** When the Clerk token expires, in seconds since the epoch. */
    clerkExpiresAt: v.number(),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), token: v.string(), expiresIn: v.number() }),
    v.object({ ok: v.literal(false), reason: v.literal('no-account') }),
    v.object({ ok: v.literal(false), reason: v.literal('expired') }),
    v.object({
      ok: v.literal(false),
      reason: v.literal('rate-limited'),
      retryAfterMs: v.number(),
    }),
  ),
  handler: async (ctx, { subject, clientId, clerkExpiresAt }) => {
    // Someone who never opened Gather, or whose account is being deleted,
    // has nothing for the TV to show.
    const user = await getUserByClerkId(ctx, subject)
    if (!user || user.deletedAt)
      return { ok: false as const, reason: 'no-account' as const }
    const expiresIn = tvTokenLifetime(clerkExpiresAt, Date.now())
    // The HTTP route refuses an expired Clerk token first; this is the last
    // second of one (or within its clock tolerance). The TV refreshes it.
    if (expiresIn < 1) return { ok: false as const, reason: 'expired' as const }
    const limited = await tvLimits.limit(ctx, 'tvTokens', { key: user._id })
    if (!limited.ok)
      return {
        ok: false as const,
        reason: 'rate-limited' as const,
        retryAfterMs: limited.retryAfter,
      }
    const token = await ctx.auth.signJwt({
      claims: {
        aud: TV_AUDIENCE,
        sub: subject,
        client_id: clientId,
        // Never gather:write, whatever Clerk granted; connectedApps.ts also
        // reads every token of this issuer as read-only.
        scope: MCP_READ_SCOPE,
      },
      expiresInSeconds: expiresIn,
    })
    return { ok: true as const, token, expiresIn }
  },
})
