---
type: runbook
description: Read when publishing an over-the-air update, making a store or internal build, or rolling an update back.
version: 3.0.0
---

# Mobile releases

Gather facts for the shared [mobile baseline](../standards/mobile-baseline.md#build-and-release-boundaries).
Run the commands from `apps/mobile`. Development builds are in
[mobile verification](mobile-verification.md#development-build).

## Over the air or a new build

> **Android is paused (Eric, 18 Nov 2026).** Until the repository variable
> `ANDROID_ENABLED` is `true`, `ota-gate.mjs` and both Mobile Update workflows
> publish iOS only. Re-enable with `gh variable set ANDROID_ENABLED --body true`
> (developer-home `standards/releases.md`, "Android pause").

A change reaches installed builds one of two ways, and which one is not a
judgement call — `expo-updates` decides it mechanically. See
[ADR 0029](../adr/0029-a-javascript-change-ships-over-the-air-and-a-native-one-does-not.md).

**Over the air** — anything that is only JavaScript, TypeScript, or a bundled
asset: a screen, a string, a Convex query, an image in `assets/`. CI publishes
it; nobody needs to ([ADR 0044](../adr/0044-every-merge-ships-and-the-app-updates-daily.md)):

| Channel | When | Workflow | Skips, and says why in the run summary, when |
| --- | --- | --- | --- |
| `preview` | Every merge, after the production deploy | `mobile-update.yml` (called by `deploy.yml`) | Nothing bundled changed since that platform's `ota-preview-<platform>` tag; or no update or build on `preview` has the fingerprint ("rebuild `preview-internal`") |
| `production` | Daily at 06:17 UTC | `mobile-update-production.yml` | No preview publish is 24 hours old yet; nothing bundled changed since `ota-production-<platform>`; or no update or build on `production` has the fingerprint ("a store build is due") |

Both gates live in `apps/mobile/scripts/ota-gate.mjs`. The production job
publishes the newest commit whose Deploy run published it to preview at least
24 hours earlier and finished green, so the same JavaScript ran on the owner's
phone for a day and its backend is deployed. There is no decision card per
daily update. Its manual inputs `ref` (skip the soak selection, for a hotfix)
and `force` (skip the change and fingerprint gates) are used only after the
owner's yes on a decision card. After a production publish, check Sentry for
the new release; a regression is rolled back (below) and fixed forward.

Both jobs read `EXPO_TOKEN` from the `production` GitHub Environment, which
deploys from `main` only, written from Infisical `expo-token` by
`pnpm env:apply production --only github`. An Expo token can publish to any
channel, so it never lives in repository scope, where any branch's workflow
could read it. Without it the preview job warns and publishes nothing.

Each gate also refuses a commit that does not descend from the channel's tag,
so a re-run of an old Deploy run, or an older soaked commit after a hotfix,
never replaces newer code on phones. To hold production while a fix soaks,
disable the workflow (`gh workflow disable mobile-update-production.yml`) and
enable it again afterwards.

Production runs one at a time, through their tag writes, and never cancel each
other (while `main` stays a protected branch). The `publish` and `publish-tv`
jobs install dependencies with a read-only token and checkout credentials off;
they never move a tag, and `eas update` gets no Sentry token. They publish with
this workflow's `publish-update.mjs`, also for an older candidate. After each
platform publishes, the job records and preserves a receipt as the artifact
`ota-production-<platform>-<run>-<attempt>`: run, attempt, platform, commit,
tag, and the platform and channel tags' values before publishing. Only then
does it upload source maps. Separate `tag` and `tag-tv` jobs without
dependencies check every confirmed receipt before writing anything: GitHub's
record of the same attempt must show every gate, the publish and the receipt
upload succeeded, and the commit must be the one the `select` job chose and be
on `main`. A cancelled or lost publisher still gets its tags; a failed gate,
skipped publish, stale attempt or mismatch leaves every tag unchanged. An
ordinary run only moves a tag forward. A forced run (`force`, with or without
`ref`) moves the tags of what it published, even to an older commit.
`ota-production` moves only when every enabled phone platform published; a
partial publication moves just its platform.

#### Recover a production publication

When a `tag` job fails, or did not run, after a successful publish, the update
is live but its tag is stale, and the next daily run could publish over it.
**Do not rerun the publish, or only the tag job**: a new attempt refuses the
earlier attempt's receipt. Instead, with the owner's approval:

1. Hold production: `gh workflow disable mobile-update-production.yml`, and
   let any queued or active run finish.
2. Establish what that exact run attempt published, from evidence outside
   the receipt: the commit the `select` (or `select-tv`) job chose, in its
   log and the run summary; the publisher's step results for that attempt
   (every gate and **Publish <platform>** succeeded); and EAS, where
   `pnpm exec eas update:list --branch production --json` (from `apps/tv`
   with `EXPO_TV=1` for TV) shows the newest update group for the platform
   with that full commit as `gitCommitHash`, created during the run, and no
   later group. The receipt, from the run's artifacts, must agree with all of
   it. Stop and ask the owner if anything disagrees.
3. Move each published platform tag with the receipt's lease (the field after
   its tag name), for example
   `git push --force-with-lease=refs/tags/ota-production-ios:<previous> origin <commit>:refs/tags/ota-production-ios`.
   Move `ota-production` with the receipt's last field as its lease, and only
   once every enabled phone platform has that commit. An empty field means the
   tag did not exist: lease it with an empty value. When there is no receipt,
   use the commit from step 2, and lease each tag with its current value after
   checking with `git ls-remote --tags origin` that it still points where it
   did before the run.
4. Source maps upload only from the original export, which the runner
   discarded. If the upload failed, record the release as unsymbolicated in
   Sentry; do not republish to get maps. Then enable the workflow again.

By hand, for example when CI is down, the same wrapper runs from the repo root:

```
pnpm mobile:update:preview    --message "what changed"
pnpm mobile:update:production --message "what changed"   # only with the owner's yes
```

Each runs `apps/mobile/scripts/publish-update.mjs` through `env:exec`, which adds the channel's EAS values (the Sentry token among
them) without writing a file; the wrapper pairs
`--channel` with `--environment`, as the
[mobile baseline](../standards/mobile-baseline.md#build-and-release-boundaries)
requires; publish only through it, in CI too. Here a bare publish would point
production phones at the dev Convex deployment and the Clerk test instance.

The scripts also upload the update's source maps to Sentry. Production refuses
to publish without `SENTRY_AUTH_TOKEN`; see [Sentry](sentry.md#phone-source-maps-and-symbols),
including how to retry a failed upload with `--upload-only`.

**A new build** — anything that changes the native surface: a new native
dependency, an `app.json` or config-plugin change, an Expo SDK bump. You do not
have to notice this yourself. The runtime version is a `fingerprint` hash of
exactly those inputs, so a native change produces a different fingerprint and
installed builds simply never see the update. They stay on the bundle they
shipped with rather than loading one their native code cannot run.

The fingerprint also hashes everything under `apps/mobile/targets/` (the
widgets, the watch app and other Apple targets that `@bacons/apple-targets`
links in at prebuild), through `extraSources` in
`apps/mobile/fingerprint.config.js`. Expo's defaults only see each target's
`expo-target.config.js`, so without it a Swift, plist or string-catalog edit
there would keep the runtime version and reach installed builds over the air
without its native code. A new Apple target goes under `targets/` so that it
is covered too. Only what never ships is skipped (`ignorePaths`: the watch
core's Mac-only Swift package, its build output, and icons generated at
prebuild).

Every PR from a branch of this repository (Dependabot's included) that touches
`apps/mobile/`, `packages/`, `patches/`, the root `package.json`, the lockfile
or `pnpm-workspace.yaml` gets a **Mobile runtime** comment
(`.github/workflows/mobile-runtime.yml`) saying, per platform, whether the
native fingerprint changed. A "yes" means: after merging, make a new
`preview-internal` build; until then the preview update job skips that
platform. A local build (`eas build --local`) counts only once EAS knows it:
upload it with `pnpm exec eas upload -p ios --build-path <file>` (from
`apps/mobile`), which registers its fingerprint and gives an install link. It also means the next store build: production stays on the old
JavaScript until a store build with the new fingerprint is out. The check never
fails a PR for a native change. A fork's PR gets no comment (its token is
read-only); the run summary has the same table.

To see the current fingerprint, or why it moved:

```
node apps/mobile/scripts/fingerprint.mjs          # from the repo root, every variant and platform
APP_VARIANT=preview pnpm exec expo-updates runtimeversion:resolve --platform android
pnpm exec eas fingerprint:compare
```

A fingerprint is mostly *paths*: 311 of this app's 316 fingerprint sources are
files under `node_modules/.pnpm/`. pnpm truncates those directory names to 60
characters on Windows and 120 on Linux, so the same commit used to resolve one
runtime version on a Windows machine and another on the EAS builder, and the build refused to
configure EAS Update. `virtualStoreDirMaxLength: 60` in `pnpm-workspace.yaml`
is what keeps the two honest. If a fingerprint ever splits between machines
again, suspect a path before you suspect a dependency.

The CLI resolves the runtime version from your `node_modules`, while the build
resolves it from a fresh install of the committed lockfile. If your
`node_modules` is older than the lockfile, the two disagree and the build stops
at `CONFIGURE_EXPO_UPDATES` with "Runtime version mismatch". Before any build,
local or cloud, run `pnpm install` at the repo root, then run `pnpm exec eas`
from `apps/mobile`. From the repo root, `pnpm exec eas` silently falls back to
whatever global `eas` is installed instead of the version pinned in
`apps/mobile`. A leftover `apps/mobile/ios` or `android` folder from a
development build is gitignored and does not change the runtime version.

`expo-updates` is inert in a debug build, so the dev client cannot verify any
of this; a release APK from `pnpm build:preview:android` (profile
`preview-internal`) can. Nothing under `src/` imports `expo-updates`.

### Watching a rollout

```
pnpm exec eas update:list --branch preview
pnpm exec eas branch:view preview
```

Adoption — how many phones run an update rather than the bundle their build
shipped with — is in EAS update insights, per channel and runtime version or
per update group:

```
pnpm exec eas channel:insights --channel production --runtime-version <fingerprint>
pnpm exec eas update:insights <group-id>
```

`<fingerprint>` is the installed build's full runtime version, as
`eas build:list` shows it, or the `production` row of
`node apps/mobile/scripts/fingerprint.mjs` run at that build's `v` tag (the
daily summary prints only a 12-character prefix, which matches nothing);
`<group-id>` comes from `update:list --branch production`. An expand/contract step that waits for "every installed build
runs the new code" reads these before its contract step. Agents cannot run the
production ones (the agent deny list blocks production EAS commands); Eric or
the manager reads them.

An update is downloaded in the background on the launch after it is published,
and runs on the launch after that. There is no prompt and no spinner: the app
has no update UI, by decision — [the mobile design system](../../apps/mobile/DESIGN_SYSTEM.md#feedback) asks for silence,
and the cold-start window in `app/_layout.tsx` is already spoken for.

### When a bad update is out

Two panic buttons, in order of preference:

```
pnpm exec eas update:republish --branch preview --group <known-good-group-id>
pnpm exec eas update:roll-back-to-embedded --branch preview
```

`update:republish` puts a known-good update back on top of the branch and is
the right answer when a good one exists. `roll-back-to-embedded` sends every
build on the branch back to the bundle it was compiled with, and is the answer
when none does. Both take effect on the next launch, like any other update —
neither reaches out and fixes a phone that is sitting in someone's pocket.

### Channels

| Channel | Fed by | Built by |
| --- | --- | --- |
| `development` | `eas update --channel development --environment development` | `devbuild:android:eas` |
| `preview` | `mobile-update.yml` on every merge (by hand: `pnpm mobile:update:preview`) | `preview-internal`: iOS ad hoc (`pnpm exec eas build -p ios --profile preview-internal`, or the hub's builds tool), `build:preview:android` (APK) |
| `production` | `mobile-update-production.yml` daily (by hand: `pnpm mobile:update:production`) | `deploy:prod` (store build, for TestFlight and the App Store) |

Each base profile in `apps/mobile/eas.json` declares its own channel and sets
`APP_VARIANT` to the same name, which picks the app's name, bundle ID, scheme
and icon ([ADR 0045](../adr/0045-each-build-variant-installs-beside-the-others.md)):
Gather Preview (`com.appelent.gather.preview`), Gather Dev
(`com.appelent.gather.dev`) and Gather (`com.appelent.gather`) install side by
side. The bundle ID is part of the fingerprint, so resolve a channel's runtime
with its variant set; the scripts here do. The first build of a new bundle ID
runs interactively once (`pnpm exec eas build -p ios --profile preview-internal`
without `--non-interactive`), so EAS can create its ad hoc profile and the
share extension's app group. The same holds the first time a build carries a
new extension: the widget extension (`<bundle ID>.widgets`, APP-207) needs its
own App ID and profile in each variant.
A new entitlement needs the same step too, once per variant. Associated Domains
(APP-84) is one example. A non-interactive build cannot sign in to Apple, so it
cannot turn the capability on for the App ID. It reuses the old profile, and
Xcode stops with "doesn't include the … entitlement" (APP-1825). Run
`APP_VARIANT=<variant> EXPO_NO_KEYCHAIN=1 pnpm exec eas credentials:configure-build -p ios -e <profile>`
in `apps/mobile`. When it is signed in, EAS turns the capability on and
replaces the profile. `EXPO_NO_KEYCHAIN=1` makes it ask for the Apple password
instead of reading a stale Keychain entry (APP-1810).
The Preview variant has one build, the ad hoc `preview-internal`, and no store
profile ([mobile distribution](../standards/mobile-distribution.md) 3.0): it
installs only on registered devices and never goes to TestFlight. TestFlight
takes the `production` build.

A channel is baked into a binary at build time and cannot be changed
afterwards. A build made without one — every gather binary produced before this
was set up — can never receive an update at all.

The `production` channel and branch exist on EAS (since 25 Nov 2026), and the
`production` profile builds onto them. Until the first `production` store
build finishes, nothing on the channel has a fingerprint, so the daily job
skips every run with "a store build is due". That first store build is what
starts production updates; nothing else needs setting up.


## Store builds and versions

A store build ships only for a native change, never on a schedule
([ADR 0044](../adr/0044-every-merge-ships-and-the-app-updates-daily.md)).
Native changes collect on `main`; the manager proposes one store build (at most
every two weeks unless a fix cannot wait) on a decision card with the
changelog, and builds and submits only after the owner's yes.

1. Confirm production Convex matches `main` and serves both the old and the
   new build.
2. Bump `expo.version` in `apps/mobile/app.json`: `MINOR` for a release,
   `PATCH` for a hotfix build. Build numbers stay with EAS
   (`appVersionSource: remote`, `autoIncrement`); never set them by hand.
3. Build and submit (`deploy:prod` from `apps/mobile`, or the hub's builds
   tool). TestFlight takes this `production` build: the same binary goes to
   internal testers, to external testers after Beta App Review, and then to
   the App Store; there is no Preview app in App Store Connect. Then tag the commit `v<version>` and push the tag. Also move
   `ota-production-ios` (and `ota-production-android` once Android is back)
   and the channel tag `ota-production` to that commit:
   `for t in ota-production-ios ota-production; do git tag -f $t v<version>^{} && git push -f origin refs/tags/$t; done`. The daily job publishes the newest commit
   that soaked 24 hours, which can be older than the build; the tag makes its
   gate refuse a commit that does not descend from the build, so a new build
   never gets older JavaScript over the air.
4. The changelog is the merged PR titles since the previous `v` tag; it goes on
   the decision card and in the GitHub release.

## Apple TV

The TV uses the phone's App Store record (6801454605) and bundle IDs,
with its own EAS project, build counter, fingerprint and update URL
([ADR-0052](../adr/0052-gather-tv-is-its-own-app-on-the-phones-app-store-record.md)).
Run the gates at repo root. These commands do no EAS lookup or publish.

```sh
pnpm env:check --path apps/tv
node apps/mobile/scripts/ota-gate.mjs preview --tv --dry-run
node apps/mobile/scripts/ota-gate.mjs production --tv --dry-run
```

1. Check the phone fingerprints and the [TV simulator](../../apps/tv/README.md).
   Coordinate APP-1005 once with APP-641 before production sign-in. Eric adds
   tvOS to the existing record and authorizes provisioning, the build and
   upload separately. Apply [TV environment settings](environment.md) only
   after approval. Verify the developer team, variant and project before signing.
2. In `apps/tv`, use `pnpm exec eas build -p ios --profile preview-internal`
   for a registered Apple TV. For TestFlight use
   `pnpm exec eas build -p ios --profile production`. Record the EAS build ID
   and build number. Upload that exact build with
   `pnpm exec eas submit -p ios --profile production --id <build-id>`.
   Confirm it appears under tvOS. Have Eric install it, sign in with his phone
   and capture the dashboard on the real device. App Review waits for a
   separate release decision on that build, listing and destination.
3. Enable repository variable `TV_ENABLED=true` only after provisioning the
   TV project and verifying the ad hoc build. After a main push, TV preview checks
   that the production deploy job succeeded for that SHA, even if the phone
   preview failed. It then checks the TV project for a matching iOS runtime. The daily job takes the
   newest successful **Publish TV** at least 24 hours old among the last
   100 successful TV preview runs, then checks the
   production TV runtime. The independent tags are `ota-preview-tvos` and
   `ota-production-tvos`. The unqualified tags and manual force/ref overrides
   cover phones only. A missing runtime calls for a new build. Inspect the separate
   TV preview workflow after Deploy. Its failure holds TV updates only.
4. Check EAS Update insights in `@appelent/gather-tv` and [Sentry](sentry.md).
   To hold TV alone disable `TV_ENABLED`. For an approved rollback use the
   channel rollback procedure above from `apps/tv` with `EXPO_TV=1` and the
   matching `APP_VARIANT`. Verify the project and runtime before republishing.
