/**
 * The boundary for connected apps: MCP clients holding a Clerk OAuth token,
 * and Gather TV holding a token this deployment signed (ADR-0053).
 *
 * Convex trusts those tokens directly (`auth.config.ts`), so anything holding
 * one can call any public function, not only the ones the MCP endpoint wraps.
 * The read/write split therefore lives here, where every identity is resolved
 * (`lib/sharing.ts`), and not only in the Worker (ADR-0046).
 */
import type { Auth, UserIdentity } from 'convex/server'
import { ConvexError } from 'convex/values'
import type { DatabaseReader } from '../_generated/server'

export const MCP_READ_SCOPE = 'gather:read'
export const MCP_WRITE_SCOPE = 'gather:write'

/** What a connected app is told when it has no Gather scope at all. */
export const CONNECTED_APP_NO_ACCESS =
  'This connected app has no access to Gather.'
/** What a read-only connected app is told when it tries to write. */
export const CONNECTED_APP_READ_ONLY =
  'This connected app has read-only access to Gather.'
/** What any connected app is told at the account and Group administration. */
export const CONNECTED_APP_REFUSED =
  'Connected apps cannot do this. Use the Gather app.'

/** The claim naming a TV token's `tvGrants` row (APP-1006). */
export const TV_GRANT_CLAIM = 'grant'

/**
 * Whether the TV behind this identity is still signed in (APP-1006): its
 * token names a `tvGrants` row that still exists and belongs to the same
 * Clerk user. Signing the TV out deletes the row, so its token stops working
 * at once, and its live queries re-run without it. A token from before
 * grants existed names none.
 */
async function tvGrantStands(
  db: DatabaseReader,
  identity: UserIdentity,
): Promise<boolean> {
  const claim = identity[TV_GRANT_CLAIM]
  const grantId = typeof claim === 'string' ? db.normalizeId('tvGrants', claim) : null
  const grant = grantId && (await db.get(grantId))
  if (!grant) return false
  const user = await db.get(grant.userId)
  return user?.clerkId === identity.subject
}

/**
 * Whether the identity is a Gather TV token: one this deployment signed
 * itself (`tvAuth.mint`, ADR-0053). Only the TV's tokens are signed here.
 */
export function isTvIdentity(identity: UserIdentity): boolean {
  const issuer = process.env.CONVEX_CLOUD_URL?.replace(/\/$/, '')
  return (
    issuer !== undefined && identity.issuer.replace(/\/$/, '') === issuer
  )
}

/**
 * The scopes of a Clerk OAuth token, or null for the app's own session token.
 * OAuth access tokens carry `client_id`; the app's `convex` template does not.
 * A TV token reads only, whatever its claims say: a token this deployment
 * signed never stands for the app's own session.
 */
export function connectedAppScopes(identity: UserIdentity): Set<string> | null {
  if (isTvIdentity(identity)) return new Set([MCP_READ_SCOPE])
  if (typeof identity.client_id !== 'string') return null
  // The same two claim shapes the Worker reads (src/lib/mcp/auth.ts).
  const scopes = new Set<string>()
  if (typeof identity.scope === 'string')
    for (const scope of identity.scope.split(' ')) if (scope) scopes.add(scope)
  if (Array.isArray(identity.scp))
    for (const scope of identity.scp)
      if (typeof scope === 'string') scopes.add(scope)
  return scopes
}

/** Whether the caller is a connected app, whatever it was granted. */
export async function isConnectedApp(ctx: { auth: Auth }): Promise<boolean> {
  const identity = await ctx.auth.getUserIdentity()
  return identity !== null && connectedAppScopes(identity) !== null
}

/**
 * The caller's identity, with the connected-app rule applied: a connected app
 * needs a Gather scope, and without `gather:write` it may only read, so any
 * context that can write (a mutation or an action) refuses it.
 */
export async function getGatedIdentity(ctx: {
  auth: Auth
  db?: DatabaseReader
}): Promise<UserIdentity | null> {
  const identity = await ctx.auth.getUserIdentity()
  const scopes = identity && connectedAppScopes(identity)
  if (!scopes) return identity
  if (!scopes.has(MCP_READ_SCOPE) && !scopes.has(MCP_WRITE_SCOPE))
    throw new ConvexError(CONNECTED_APP_NO_ACCESS)
  if ('runMutation' in ctx && !scopes.has(MCP_WRITE_SCOPE))
    throw new ConvexError(CONNECTED_APP_READ_ONLY)
  // A TV signed out from the phone or web stands for nobody (APP-1006): the
  // call reads as signed out, so `users.me` answers null and the TV swaps
  // again, which its gone key refuses. Without a database to check, refused.
  if (isTvIdentity(identity) && !(ctx.db && (await tvGrantStands(ctx.db, identity))))
    return null
  return identity
}

/**
 * Refuse every connected app, whatever it was granted. For what stays in the
 * app: deleting the account or a Group, changing roles, leaving or joining a
 * Group, creating a Group, connecting or disconnecting Notion or Todoist,
 * provisioning the account, the Sample household, and reading the invite code.
 */
export async function rejectConnectedApps(ctx: { auth: Auth }) {
  if (await isConnectedApp(ctx)) throw new ConvexError(CONNECTED_APP_REFUSED)
}
