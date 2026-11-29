---
type: decision
description: Read before changing how Gather TV signs in, what its token may do, the `/tv/v1/token` route, or the `gather-tv` provider in `convex/auth.config.ts`.
version: 1.1.0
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
4. finds the TV (APP-1006): the first swap after the QR sign-in sends the TV's
   own name and gets a new `tvGrants` row and a random TV key, returned once
   as `tv_key` (only its SHA-256 is stored); every later swap sends the key,
   and a key with no row, or another person's, is `401 revoked`, as is a body
   with neither. At most ten TVs per person (`403 too_many_tvs`);
5. signs a token of its own with `ctx.auth.signJwt` (`convex/tvAuth.ts`):
   ES256, issuer the deployment (`CONVEX_CLOUD_URL`), audience `gather-tv`,
   `sub` the Clerk user, `client_id`, `scope: gather:read`, `grant` (the
   `tvGrants` row), and a lifetime of an hour or what is left of the Clerk
   token, whichever is shorter.

`auth.config.ts` trusts that one issuer and audience, against the deployment's
own JWKS. Every provider there names an `applicationID`, and none is the TV's
client ID (`convex/tvAuth.test.ts`).

The TV refreshes the Clerk token silently with its refresh token, and swaps it
again whenever Convex asks for a token or the last one is about to expire.
Only Clerk refusing the refresh token (`invalid_grant`), `401 revoked`, an
`invalid_token` 401 after a fresh refresh, or `403 no_account` signs the TV
out. Anything else (offline, a 5xx,
`429`, Clerk's keys unreadable, answered `503 unavailable`) makes it wait and
try again, backing off: Convex reads a missing token as signed out and does
not ask again, so the TV never answers it with none while still signed in.

## The TV only reads

`connectedAppScopes` reads every identity of the deployment's own issuer as
`gather:read`, whatever its claims say, so a TV identity is a read-only
connected app: no mutation, no action, nothing that `rejectConnectedApps`
keeps in the app, and no invite code. The minted token says `gather:read` too;
the gate does not depend on it. `getGatedIdentity` also reads the token's
`grant` row on every call and treats a TV whose row is gone, or belongs to
someone else, as signed out (APP-1006).

## Revocation

- **Sign out on the phone or the web** (APP-1006): Devices lists each signed-in
  TV with its name, when it signed in and when it was last used (phone:
  Settings › Account › Devices; web: Account › Signed-in devices), and its Sign
  out deletes the `tvGrants` row (`tvGrants.revoke`). Access ends at once:
  `getGatedIdentity` refuses the TV's token on its next call, and its live
  queries re-run without it, so `users.me` answers null and the TV swaps
  again, which `401 revoked` answers; the TV signs out and revokes its Clerk
  refresh token too.
- **Sign out on the TV** deletes the keychain item and revokes the refresh
  token at Clerk (best effort). Its `tvGrants` row stays in the list until it
  is signed out there too.
- **On Clerk**, revoking the TV's refresh token (Clerk's
  `/oauth/token/revoke`, which Sign out calls, or the Backend API's
  `oauthApplications.revokeToken`) ends the grant and stops the next refresh.
  Clerk's documentation names no page where a person lists or revokes the
  apps they allowed, and the revoke calls need the token itself, which only
  the TV holds, which is why Gather keeps its own grant.
- **Deleting the Gather account** deletes its `tvGrants` and stops the next
  swap: `tvAuth.mint` refuses a missing or deleted user.

A Clerk access token lives 24 hours and Clerk cannot revoke it. Gather's
own grant is what ends access: signing a TV out on the phone or the web ends
it at once. Revoking only at Clerk leaves the TV its Clerk access token, so it
can still swap with its key until that token runs out, about 25 hours at
worst.

## Device-code phishing

The TV's client ID is public, so anyone can start a device grant for Gather
TV and send the QR code or user code to someone, asking them to "confirm"
(RFC 8628 § 5.4). Whoever approves it gives the sender read access to their
Groups, kept up by the refresh token until it is revoked. Clerk's consent
page names the app and what it reads ("Read your Gather household data"),
and it is the only defence: the grant cannot tell a TV in the room from one
elsewhere. Writing stays out of reach either way.

The phished "TV" shows up under Devices and can be signed out there, which
ends its access at once. Gather cannot revoke the Clerk refresh token it
holds, though: the holder can sign in again as a new TV (one swap without a
key), which then shows up in the list again. Only Clerk's expiry of the
refresh token or deleting the account ends it for good. So every new TV
pushes "A new TV signed in to your account: {name}" to the Member's phones
(APP-1008), which makes a sign-in they did not make visible right away; a tap
opens Devices. It is an account notice, not a Group's, so no notification
switch or Group mute silences it.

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
