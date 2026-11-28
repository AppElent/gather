---
type: decision
description: Read before changing how Gather TV signs in, what its token may do, the `/tv/v1/token` route, or the `gather-tv` provider in `convex/auth.config.ts`.
version: 1.0.0
status: accepted
date: 2026-11-28
---

# The TV signs in with the phone and only reads

Gather TV (ADR-0052) has no keyboard worth typing a password on. It signs in
the way other TV apps do: it shows a QR code, the Member scans it with their
phone, signs in there and confirms. After that the TV can read the Member's
Groups and nothing else. Eric chose this on 28 Nov 2026 (APP-644, option 3 of
the decision card).

## Device grant

The TV runs the OAuth 2.0 Device Authorization Grant (RFC 8628) against Clerk,
as a public client, asking for `openid profile gather:read offline_access`. It
never asks for `gather:write`. The QR code holds `verification_uri_complete`,
and the user code and the short address are shown under it for a phone
without a camera. The TV polls at the `interval` Clerk names, five seconds
slower after each `slow_down`; `access_denied` and `expired_token` end the
attempt and offer a new code. The tokens are kept in the Apple TV's keychain
(`expo-secure-store`, this device only, not synced through iCloud). The code is
in `apps/tv/src/auth/`.

## Convex swaps the Clerk token for its own

Clerk's device-grant access token has no `aud`: Clerk ignores the RFC 8707
`resource` parameter on this grant (tested on Clerk development on 24 Nov 2026
with three resources, among them the one the instance has registered; the
instance has audience claims on). Convex's `customJwt` provider
checks the audience, and Gather and Foundry share one Clerk instance, so
accepting audience-less Clerk tokens would let a Foundry token into Gather.
And the id_token, whose audience is the TV's client ID, carries no
`client_id`, so `connectedApps.ts` would read it as the app's own session and
let it write.

So the TV never shows Convex a Clerk token. It sends it to `POST /tv/v1/token`
on the deployment's `.convex.site` origin (`convex/lib/tvHttp.ts`), which:

1. verifies it against Clerk's JWKS: RS256, Clerk's issuer, not expired
   (30 seconds of clock skew allowed), `typ: at+jwt` (an id_token is `JWT`),
   and no `aud` (one with an audience was issued for another resource);
2. requires `client_id` to equal `TV_CLERK_CLIENT_ID` and the scope to contain
   `gather:read`;
3. refuses a Clerk user without a Gather account, or whose account is being
   deleted (`403 no_account`), and more than 30 tokens an hour per person
   (`429` with `Retry-After`);
4. signs a token of its own with `ctx.auth.signJwt` (`convex/tvAuth.ts`):
   ES256, issuer the deployment (`CONVEX_CLOUD_URL`), audience `gather-tv`,
   `sub` the Clerk user, `client_id`, `scope: gather:read`, and a lifetime of
   an hour or what is left of the Clerk token, whichever is shorter.

`auth.config.ts` trusts that one issuer and audience, against the deployment's
own JWKS. Every provider there names an `applicationID`, and none is the TV's
client ID (`convex/tvAuth.test.ts`).

The TV refreshes the Clerk token silently with its refresh token, and swaps it
again whenever Convex asks for a token or the last one is about to expire.
Only Clerk refusing the refresh token (`invalid_grant`), a 401 after a fresh
refresh, or `403 no_account` signs the TV out. Anything else (offline, a 5xx,
`429`, Clerk's keys unreadable, answered `503 unavailable`) makes it wait and
try again, backing off: Convex reads a missing token as signed out and does
not ask again, so the TV never answers it with none while still signed in.

## The TV only reads

`connectedAppScopes` reads every identity of the deployment's own issuer as
`gather:read`, whatever its claims say, so a TV identity is a read-only
connected app: no mutation, no action, nothing that `rejectConnectedApps`
keeps in the app, and no invite code. The minted token says `gather:read` too;
the gate does not depend on it.

## Revocation

- **Sign out on the TV** deletes the keychain item and revokes the refresh
  token at Clerk (best effort).
- **On Clerk**, revoking the TV's refresh token (Clerk's
  `/oauth/token/revoke`, which Sign out calls, or the Backend API's
  `oauthApplications.revokeToken`) ends the grant and stops the next refresh.
  Clerk's documentation names no page where a person lists or revokes the
  apps they allowed, and the revoke calls need the token itself, which only
  the TV holds. Neither Gather app lists connected apps yet; until one does
  (APP-644 leftover), a TV that cannot sign itself out is cut off by
  deleting the Gather account, or when Clerk lets its refresh token expire.
- **Deleting the Gather account** stops the next swap: `tvAuth.mint` refuses a
  missing or deleted user.

Clerk cannot revoke a JWT access token, the swap checks only its signature
and expiry, and a Clerk access token lives 24 hours. So after
revocation at Clerk a TV can still swap until that token runs out, and each
swap lives up to an hour: the worst case is about 25 hours of read access.
Deleting the account cuts it to the Convex token's remaining hour.

## Device-code phishing

The TV's client ID is public, so anyone can start a device grant for Gather
TV and send the QR code or user code to someone, asking them to "confirm"
(RFC 8628 § 5.4). Whoever approves it gives the sender read access to their
Groups, kept up by the refresh token until it is revoked. Clerk's consent
page names the app and what it reads ("Read your Gather household data"),
and it is the only defence: the grant cannot tell a TV in the room from one
elsewhere. Writing stays out of reach either way. Revoking at Clerk or
deleting the account ends it, as above.

## Keys and impersonation

The signing key is the deployment's own, held and rotated by Convex; Gather
stores no private key. There is no secret to put in Infisical, rotate or leak.

Anything that can call `ctx.auth.signJwt` on the deployment can mint a token
Convex trusts as any `sub` it likes. Only code deployed to the deployment can
call it, so the risk is code, not configuration: `connectedAppsGuard.test.ts`
fails when anything but `convex/tvAuth.ts` calls `signJwt`, and every identity
of this issuer is read-only whatever it claims, so a stray `signJwt` could
read as anyone but never write. A new use of `signJwt` needs its own audience
and its own read of this ADR.

## Considered options

- **Exchange on the web Worker** (the decision card's option 3 as written): a
  private key in Infisical and the Worker, our own JWKS route, rotation by
  hand, and an issuer variable `auth.config.ts` would need on every
  deployment. The Worker cannot call `signJwt`, so it would also need a shared
  secret to ask Convex. Convex's own key does the same with none of those.
  Changed by the implementer, with these reasons, under "adjust if you find a
  sound reason".
- **Trust Clerk device-grant tokens directly** with `applicationID` dropped:
  lets every OAuth app on the shared Clerk instance into Gather.
- **Trust the id_token**: no `client_id`, so it would write; and an id_token is
  not an access token.
- **A pairing code typed into the phone app**: needs new screens on the phone
  and its own key store; the device grant is standard and Clerk hosts the
  phone side.

## Consequences

- `TV_CLERK_CLIENT_ID` is set on each Convex deployment a TV talks to
  (`env.manifest.ts`); without it the route answers `503 not_configured`.
  Production needs a Clerk production OAuth app with the device grant and the
  `gather:read` scope; that is Eric's (docs/runbooks/environment.md).
- A TV build carries the Convex URL, Clerk's publishable key and the TV client
  ID; all are public.
- A new identity source in `auth.config.ts` names its `applicationID` and goes
  through `connectedApps.ts`.
