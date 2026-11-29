import type { ExternalProviderId } from '@gather/core/domain'
import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { ActionCtx } from './_generated/server'
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server'
import {
  getGatedIdentity,
  rejectConnectedApps,
} from './lib/connectedApps'
import {
  getMembership,
  groupRefusalError,
  requireGroupBySlug,
} from './lib/groupAccess'
import { requireIdentity } from './lib/sharing'
import { externalProviderValidator } from './lib/taskFields'
import { getAdapter } from './lib/taskProviders'
import {
  revokeAfterCommit,
  revokeProviderToken,
} from './lib/taskProviders/revoke'
import {
  grantsDelete,
  TODOIST_SCOPES,
} from './lib/taskProviders/todoist'
import {
  ProviderAuthError,
  type ProviderSource,
  type SourceProperty,
} from './lib/taskProviders/types'

// ---------- public queries/mutations (no tokens ever leave here) ----------

/**
 * The connections belonging to the Group in the URL, and to no other.
 *
 * A connection is Group-scoped content: the token belongs to the household that
 * authorised it. Reading them for the Group in the URL is what stops the Tasks
 * page inside one Group from offering another Group's connection — and what
 * comes back is the label and who connected it, never the token.
 */
export const listConnections = query({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const rows = await ctx.db
      .query('integrationConnections')
      .withIndex('by_group_provider', (q) => q.eq('groupId', group._id))
      .collect()
    return await Promise.all(
      rows.map(async (r) => ({
        _id: r._id,
        provider: r.provider,
        accountLabel: r.accountLabel,
        connectedByName: (await ctx.db.get(r.connectedBy))?.name ?? 'Unknown',
        // A Todoist connection from before APP-753 reads and writes, and has
        // to be connected again before Gather may delete its tasks.
        reconnectToDelete: r.provider === 'todoist' && !grantsDelete(r),
      })),
    )
  },
})

/**
 * Take a connection out of the Group it belongs to.
 *
 * It has to be in *that* Group, not in any Group the caller happens to be in:
 * standing in one household is not standing to disconnect another one's Notion.
 * A connection that is not in this Group and one that has already gone are the
 * same no-op, so neither can be used to find out that the other exists.
 */
export const disconnect = mutation({
  args: {
    connectionId: v.id('integrationConnections'),
    groupSlug: v.string(),
  },
  handler: async (ctx, args) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const conn = await ctx.db.get(args.connectionId)
    if (!conn || conn.groupId !== group._id) return
    // Linked lists keep their (now dangling) connectionId — they surface a
    // reconnect prompt until the provider is connected again (spec §5.1/§7).
    await ctx.db.delete(args.connectionId)
    // Disconnecting has to end the grant at the provider too (APP-909).
    await revokeAfterCommit(ctx, conn.provider, conn.accessToken)
  },
})

// ---------- internal (may touch tokens) ----------

/**
 * The caller and the Group they named, for an action, which has no `ctx.db`.
 *
 * `requireGroupBySlug` refuses anyone who is not a Member, so an action holding
 * this result is holding an authorised Group — which is the one `completeOAuth`
 * may store a token against.
 */
export const getAuthorisedGroup = internalQuery({
  args: { groupSlug: v.string() },
  handler: async (ctx, args) => {
    const { user, group } = await requireGroupBySlug(ctx, args.groupSlug)
    return { userId: user._id, groupId: group._id }
  },
})

export const getConnection = internalQuery({
  args: { connectionId: v.id('integrationConnections') },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
})

/**
 * A Group's connection for one provider, token and all.
 *
 * Named for the Group rather than for the caller on purpose: a caller-wide "my
 * connection" would answer the same whichever Group had asked. The Group is
 * authorised here, and only a Member of it gets the row.
 */
export const getGroupConnection = internalQuery({
  args: { groupSlug: v.string(), provider: externalProviderValidator },
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    return await ctx.db
      .query('integrationConnections')
      .withIndex('by_group_provider', (q) =>
        q.eq('groupId', group._id).eq('provider', args.provider),
      )
      .unique()
  },
})

export const storeConnection = internalMutation({
  args: {
    groupId: v.id('groups'),
    provider: externalProviderValidator,
    accessToken: v.string(),
    accountLabel: v.string(),
    connectedBy: v.id('users'),
    /** What the token was asked for (APP-753). */
    scopes: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    // The Group was authorised before the provider answered, and may have been
    // deleted since: its token must not outlive it.
    if (!(await ctx.db.get(args.groupId))) throw groupRefusalError('unknown-group')
    // The person connecting was a Member when the round trip set out, and may
    // have left (or deleted their account) while the provider answered: someone
    // no longer in the Group must not store or replace its token (APP-908).
    if (!(await getMembership(ctx, args.groupId, args.connectedBy))) {
      throw groupRefusalError('not-a-member')
    }
    const existing = await ctx.db
      .query('integrationConnections')
      .withIndex('by_group_provider', (q) =>
        q.eq('groupId', args.groupId).eq('provider', args.provider),
      )
      .unique()
    const connectionId = existing
      ? existing._id
      : await ctx.db.insert('integrationConnections', args)
    if (existing) {
      // The token being replaced is dropped like a disconnected one (APP-909).
      if (existing.accessToken !== args.accessToken) {
        await revokeAfterCommit(ctx, existing.provider, existing.accessToken)
      }
      await ctx.db.patch(existing._id, {
        accessToken: args.accessToken,
        accountLabel: args.accountLabel,
        connectedBy: args.connectedBy,
        // Reconnecting is what grants a scope the old token did not have.
        scopes: args.scopes,
      })
    }

    // Reconnecting after a disconnect creates a *new* connection document
    // (the old one was deleted), so any lists still pointing at the old,
    // now-dangling connectionId need repointing to the new one — otherwise
    // they'd stay stuck showing "reconnect" forever even though the
    // provider is connected again.
    const lists = await ctx.db
      .query('taskLists')
      .withIndex('by_group', (q) => q.eq('groupId', args.groupId))
      .collect()
    for (const list of lists) {
      if (
        list.provider === args.provider &&
        list.providerConfig &&
        list.providerConfig.connectionId !== connectionId
      ) {
        await ctx.db.patch(list._id, {
          providerConfig: { ...list.providerConfig, connectionId },
        })
      }
    }

    return connectionId
  },
})

// ---------- actions ----------

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new ConvexError(
      `Integration not configured — the ${name} Convex env var is missing`,
    )
  }
  return value
}

export const getAuthorizeUrl = action({
  args: {
    provider: externalProviderValidator,
    redirectUri: v.string(),
    state: v.string(),
  },
  handler: async (ctx, args): Promise<string> => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    await requireIdentity(ctx)
    if (args.provider === 'notion') {
      const url = new URL('https://api.notion.com/v1/oauth/authorize')
      url.searchParams.set('client_id', requireEnv('NOTION_CLIENT_ID'))
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('owner', 'user')
      url.searchParams.set('redirect_uri', args.redirectUri)
      url.searchParams.set('state', args.state)
      return url.toString()
    }
    const url = new URL('https://todoist.com/oauth/authorize')
    url.searchParams.set('client_id', requireEnv('TODOIST_CLIENT_ID'))
    // Todoist reads a comma-separated list (APP-753).
    url.searchParams.set('scope', TODOIST_SCOPES.join(','))
    // Todoist requires it once its console lists more than one redirect URI.
    url.searchParams.set('redirect_uri', args.redirectUri)
    url.searchParams.set('state', args.state)
    return url.toString()
  },
})

/**
 * Finish a provider's OAuth round trip and store the token for one Group.
 *
 * The Group is the one the connect flow set out from, carried through the
 * provider in `sessionStorage` and authorised here. This is the write, and so
 * the one point in the round trip where a Group has to be established.
 */
export const completeOAuth = action({
  args: {
    provider: externalProviderValidator,
    groupSlug: v.string(),
    code: v.string(),
    redirectUri: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    const { userId, groupId } = await ctx.runQuery(
      internal.integrations.getAuthorisedGroup,
      { groupSlug: args.groupSlug },
    )

    let accessToken: string
    let accountLabel: string
    let scopes: string[] | undefined
    if (args.provider === 'notion') {
      const clientId = requireEnv('NOTION_CLIENT_ID')
      const clientSecret = requireEnv('NOTION_CLIENT_SECRET')
      const res = await fetch('https://api.notion.com/v1/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code: args.code,
          redirect_uri: args.redirectUri,
        }),
      })
      if (!res.ok) {
        throw new ConvexError('Notion rejected the connection — try again')
      }
      const data = (await res.json()) as {
        access_token: string
        workspace_name?: string
      }
      accessToken = data.access_token
      accountLabel = data.workspace_name ?? 'Notion workspace'
    } else {
      const body = new URLSearchParams({
        client_id: requireEnv('TODOIST_CLIENT_ID'),
        client_secret: requireEnv('TODOIST_CLIENT_SECRET'),
        code: args.code,
        redirect_uri: args.redirectUri,
      })
      const res = await fetch('https://todoist.com/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      })
      if (!res.ok) {
        throw new ConvexError('Todoist rejected the connection — try again')
      }
      const data = (await res.json()) as { access_token: string }
      accessToken = data.access_token
      accountLabel = 'Todoist'
      // Todoist does not say what it granted; this is what the URL asked for.
      scopes = [...TODOIST_SCOPES]
    }

    try {
      await ctx.runMutation(internal.integrations.storeConnection, {
        groupId,
        provider: args.provider,
        accessToken,
        accountLabel,
        connectedBy: userId,
        ...(scopes ? { scopes } : {}),
      })
    } catch (error) {
      // Refused (the Group went, or the caller left it, while the provider
      // answered): nothing holds the new token, so it must not stay live at
      // the provider either (APP-909).
      // Best effort: the refusal is what the caller sees, whatever happens here.
      await revokeTokenAt(ctx, args.provider, accessToken).catch(() => {})
      throw error
    }
  },
})

/** The app's OAuth client for a provider, or nothing when it is not set up. */
function oauthClient(provider: ExternalProviderId) {
  const prefix = provider === 'notion' ? 'NOTION' : 'TODOIST'
  const clientId = process.env[`${prefix}_CLIENT_ID`]
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`]
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

/**
 * Whether a connection still holds this token. A provider can hand the same
 * person the same token again, in another Group or on a reconnect, and revoking
 * it would end that connection too. The table holds a row per Group and
 * provider, so the scan stays small.
 */
export const isTokenHeld = internalQuery({
  args: { provider: externalProviderValidator, accessToken: v.string() },
  handler: async (ctx, args) =>
    (await ctx.db
      .query('integrationConnections')
      .filter((q) =>
        q.and(
          q.eq(q.field('provider'), args.provider),
          q.eq(q.field('accessToken'), args.accessToken),
        ),
      )
      .first()) !== null,
})

/**
 * Revoke a token Gather has dropped, best effort (APP-909), unless a
 * connection still holds it.
 *
 * Whatever the provider answers, the row is already gone: a failure is logged
 * (without the token) and the deletion stands.
 */
async function revokeTokenAt(
  ctx: ActionCtx,
  provider: ExternalProviderId,
  accessToken: string,
) {
  if (
    await ctx.runQuery(internal.integrations.isTokenHeld, {
      provider,
      accessToken,
    })
  )
    return
  const client = oauthClient(provider)
  const revoked =
    client !== null && (await revokeProviderToken(provider, accessToken, client))
  if (!revoked) console.warn(`Could not revoke a dropped ${provider} token`)
}

/** The scheduled half of `revokeAfterCommit`. */
export const revokeToken = internalAction({
  args: { provider: externalProviderValidator, accessToken: v.string() },
  handler: async (ctx, args) => {
    await revokeTokenAt(ctx, args.provider, args.accessToken)
  },
})

async function requireGroupConnection(
  ctx: ActionCtx,
  groupSlug: string,
  provider: ExternalProviderId,
) {
  const conn = await ctx.runQuery(internal.integrations.getGroupConnection, {
    groupSlug,
    provider,
  })
  if (!conn) {
    throw new ConvexError(
      `No ${provider} connection for this group — connect one in its settings`,
    )
  }
  return conn
}

function toUserError(error: unknown, provider: ExternalProviderId): never {
  if (error instanceof ProviderAuthError) {
    throw new ConvexError(
      `This group's ${provider} connection expired — reconnect it in its settings`,
    )
  }
  if (error instanceof ConvexError) throw error
  throw new ConvexError(`Could not reach ${provider} — try again`)
}

export const listSources = action({
  args: { provider: externalProviderValidator, groupSlug: v.string() },
  handler: async (ctx, args): Promise<ProviderSource[]> => {
    // An action can write, so a read-only connected app is refused (ADR-0046).
    await getGatedIdentity(ctx)
    const conn = await requireGroupConnection(
      ctx,
      args.groupSlug,
      args.provider,
    )
    try {
      return await getAdapter(args.provider).listAvailableSources(
        conn.accessToken,
      )
    } catch (error) {
      toUserError(error, args.provider)
    }
  },
})

export const getSourceSchema = action({
  args: {
    provider: externalProviderValidator,
    groupSlug: v.string(),
    sourceId: v.string(),
  },
  handler: async (ctx, args): Promise<SourceProperty[]> => {
    // An action can write, so a read-only connected app is refused (ADR-0046).
    await getGatedIdentity(ctx)
    const conn = await requireGroupConnection(
      ctx,
      args.groupSlug,
      args.provider,
    )
    try {
      return await getAdapter(args.provider).getSourceSchema(
        conn.accessToken,
        args.sourceId,
      )
    } catch (error) {
      toUserError(error, args.provider)
    }
  },
})
