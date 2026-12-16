---
type: decision
description: Read before changing the Apple TV app's dependencies, bundle ID or EAS profiles, or moving either app to a newer Expo patch.
version: 1.2.0
status: accepted
date: 2026-11-24
---

# Gather TV is its own app, on the phone's App Store record

Eric accepted the bundle IDs and the shared App Store record on 24 November 2026.

## Decision

`apps/tv` is a separate Expo app. Its `react-native` is an alias for
`react-native-tvos`; `apps/mobile` keeps stock `react-native`. The two share
`packages/core` and the Convex generated API, and nothing native.

The TV app takes the phone's bundle IDs, per `APP_VARIANT` (ADR-0045):

| Variant | Bundle ID |
| --- | --- |
| `production` | `com.appelent.gather` |
| `preview` | `com.appelent.gather.preview` |
| `development` | `com.appelent.gather.dev` |

One bundle ID on two platforms makes the TV app a tvOS version on the iPhone
app's App Store record: one listing, one purchase, one set of users. It cannot
be moved to a record of its own once shipped.

Both apps use the same Expo versions (`expo` ~58.1.3 since APP-857, December
2026), so pnpm resolves one version of each Expo package. Upgrade them in one pull
request. A TV-only bump can hand the phone a newer auto-installed peer, as
`@expo/log-box` did, and move its fingerprint (ADR-0029).

Only React Native may differ, by a patch: the phone follows Expo's recommended
version (0.88.2) and the TV the fork's newest release for that minor
(0.88.1-0), so the TV excludes `react-native` from `expo install --check`.
pnpm shares a package that names only `expo` as a peer, and the shared copy
brings the phone's `react-native` into the TV app. `packageExtensions` in
`pnpm-workspace.yaml` gives those packages an optional `react-native` peer, and
`scripts/tv-isolation.test.ts` fails when a new one needs it.

Until December 2026 the TV ran one Expo patch ahead, with `@expo/log-box`
pinned, because Xcode 27.2 crashed compiling `expo-modules-core` 58.0.28 for
tvOS. 58.0.29 and later hold the fix.

## Consequences

- An Expo upgrade changes both apps' runtime versions, so both need a new native
  build before they take updates again.
- The TV app has its own EAS project, `@appelent/gather-tv`, with its own update
  URL, channels and remote build number (Eric, 25 November 2026, APP-860).
  expo-updates reports tvOS as `ios`, so in the phone's project only the channel
  and runtime would keep a TV update off phones.

## Enforcement

`scripts/tv-isolation.test.ts` reads the lockfile: the phone resolves stock
`react-native` 0.88.2 and the TV resolves the fork. It also checks that the TV
app's EAS project and update URL differ from the phone's. The `Mobile runtime`
workflow compares the phone's fingerprint on every pull request that touches the
lockfile, but it is informational: read its comment before merging.

## Reopen when

Eric wants a separate App Store record, before the first tvOS upload; or the fork
stops tracking the phone's React Native minor.
