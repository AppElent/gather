# Gather TV

The Apple TV app: a separate Expo app on `react-native-tvos`, sharing
`@gather/core` and the Convex API ([ADR-0052](../../docs/adr/0052-gather-tv-is-its-own-app-on-the-phones-app-store-record.md)).
It signs in with the phone and shows the read-only household dashboard.

## Sign-in

The TV shows a QR code; the Member scans it, signs in on the phone and allows
Gather TV. The TV then swaps Clerk's token for a read-only Convex one at
`POST /tv/v1/token` ([ADR-0053](../../docs/adr/0053-the-tv-signs-in-with-the-phone-and-only-reads.md)).
The code is in `src/auth/`: `deviceGrant.ts` speaks to Clerk and the swap,
`session.ts` keeps the tokens (keychain, this device only) and renews them.
Someone who never opened Gather on the phone or web gets "no account" and is
signed out.

## Run on an Apple TV simulator

```sh
pnpm env:apply local --only file        # apps/mobile/.env.local, which the TV reads too
pnpm --filter @gather/tv run prebuild   # writes ios/ (git-ignored)
pnpm --filter @gather/tv run ios        # builds and starts Metro on port 8094
```

The development build reads the Convex URL, Clerk's publishable key and
`EXPO_PUBLIC_TV_CLERK_CLIENT_ID` from `apps/mobile/.env.local`
([environment](../../docs/runbooks/environment.md)); without them it shows what
is missing instead of signing in.

## EAS profiles

The app has its own EAS project, `@appelent/gather-tv`, separate from the
phone's (APP-860). expo-updates reports tvOS as `ios`, so a shared project would
keep a TV update off phones only by channel and runtime; a separate project and
update URL rule it out. The project also keeps its own remote build number, and
tvOS has its own build train in App Store Connect, so it cannot clash with the
phone.

| Profile | Build | Channel |
| --- | --- | --- |
| `development` | simulator, Debug | `development` |
| `preview-internal` | ad hoc, `com.appelent.gather.preview` | `preview` |
| `production` | store, `com.appelent.gather` | `production` |

There is no store `preview` profile (mobile distribution 3.0, APP-1381):
TestFlight takes the `production` build, and a registered Apple TV can take the
ad hoc `preview-internal` build. See [Apple TV releases](../../docs/runbooks/mobile-releases.md#apple-tv) for credentials, builds and updates. `scripts/tv-isolation.test.ts` checks the project, update URL
and channels.

## Before changing a dependency

A dependency here can move the phone's runtime fingerprint and cut installed
iPhone apps off over-the-air updates. Compare
`node apps/mobile/scripts/fingerprint.mjs` before and after, and read ADR-0052.

`metro.config.js` points `react-native` at the fork; without it Metro bundles the
phone's copy and the remote selects nothing (APP-1761).
`scripts/tv-bundle.test.ts` builds the production bundle and fails when it holds
the phone's `react-native` or two copies of any package.

Known limits on `react-native-tvos` 0.88 (APP-642): `react-native-svg` fails
`pod install`, `useTVEventHandler` throws, `hasTVPreferredFocus` does not set the
initial focus, `Pressable` needs `focusable`, and its `focused` style state does
not fire, so keep focus in state with `onFocus` and `onBlur`.
