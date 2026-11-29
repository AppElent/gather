const clerkIssuer = process.env.CLERK_JWT_ISSUER_DOMAIN?.replace(/\/$/, '')

/**
 * Clerk OAuth access tokens minted for the MCP endpoint (docs/runbooks/mcp.md,
 * ADR-0046). Each listed MCP resource URL is a token audience; a token for
 * another resource, or for another app on the shared Clerk instance, is
 * refused. Convex requires the variable on every deployment, so a deployment
 * that serves no MCP endpoint sets `none`.
 */
const mcpResourceUrls = (process.env.MCP_RESOURCE_URLS ?? '')
  .split(',')
  .map((url) => url.trim())
  .filter((url) => /^https?:\/\/[^/]+\/mcp$/.test(url))

/**
 * Gather TV's tokens (APP-644, ADR-0053): signed by this deployment itself
 * (`ctx.auth.signJwt` in `tvAuth.mint`), ES256, against its own JWKS, with
 * audience `gather-tv` (`TV_AUDIENCE` in `lib/tvAuth.ts`; this file imports
 * nothing). `CONVEX_CLOUD_URL` is set on every deployment by Convex.
 * `connectedApps.ts` treats every token of this issuer as read-only.
 */
const deploymentIssuer = process.env.CONVEX_CLOUD_URL?.replace(/\/$/, '')

export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: 'convex',
    },
    ...(clerkIssuer
      ? mcpResourceUrls.map((resource) => ({
          type: 'customJwt' as const,
          issuer: clerkIssuer,
          jwks: `${clerkIssuer}/.well-known/jwks.json`,
          algorithm: 'RS256' as const,
          applicationID: resource,
        }))
      : []),
    ...(deploymentIssuer
      ? [
          {
            type: 'customJwt' as const,
            issuer: deploymentIssuer,
            jwks: `${deploymentIssuer}/.well-known/jwks.json`,
            algorithm: 'ES256' as const,
            applicationID: 'gather-tv',
          },
        ]
      : []),
  ],
}
