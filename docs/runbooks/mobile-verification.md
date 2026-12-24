---
type: runbook
description: Read when building, running, or verifying the phone app on a device or emulator, including the simulator app on a local Convex backend, Naar AH on a mock of AH, a Release build on the simulator, the Apple Watch app, store screenshots, a Drop and the quick-actions entry points.
version: 2.0.1
---

# Mobile verification

Binds the shared [verification](../standards/verification.md) standard, and
its device-automation loop, to `apps/mobile`. Checks to run first:
[verification](verification.md).

## Development build

The app runs on a development build, not on Expo Go. Expo Go ships a fixed set
of native modules and ignores config plugins, so it could never have run this
app's native surface — Clerk, SQLite, secure storage, image picking, and now
`expo-updates`. A development build removes that ceiling.

Build it once, from `apps/mobile`:

```
pnpm devbuild:android
```

That runs `expo run:android` — a local Gradle build that generates `android/`
(gitignored, disposable — `app.json` stays the source of truth), installs the
dev client on the running emulator, and starts Metro. First run takes roughly
five to ten minutes and needs a JDK 17+ on PATH, which Android Studio installs.

After that, every normal session is just:

```
pnpm start:dev-client
```

You only rebuild when native dependencies, `app.json`, or a config plugin
changes — never for JavaScript, which still Fast Refreshes. Use
`pnpm devbuild:android:clean` when a native change doesn't seem to take, or
`pnpm devbuild:android:eas` (or `devbuild:ios:eas`) for a cloud build when you'd
rather not have a local toolchain.

The dev build also makes `gather-dev://` deep links real, so a screen can be opened
directly instead of tapped through.

## Driving the app (agent-device)

Emulator and app automation is not this repo's problem — it belongs to
[`agent-device`](https://github.com/callstack/agent-device), installed globally
and shared by every mobile project. Only the facts below are gather-specific.

| Fact | Value |
| --- | --- |
| Android app id | `com.appelent.gather.dev` (Expo Go: `host.exp.exponent`) |
| Deep link scheme | `gather-dev://` (dev build only) |
| Metro project root | `apps/mobile`; pnpm workspace, `--kind expo` |
| Default AVD | `Pixel_9_Pro` |

The loop, from a cold machine:

```
agent-device doctor                  # confirm the device and Metro are visible
agent-device boot                    # start the emulator if it isn't running
agent-device metro prepare --kind expo --project-root apps/mobile
agent-device open com.appelent.gather.dev --platform android --foreground
  press|fill|scroll <@ref> --settle  # each action prints the UI diff
  wait text "..."                    # this is verification; a screenshot is not
agent-device close
```

The UI is Dutch by default on a Dutch device, so a `text` selector matches
`Recepten`, not `Recipes`; add `testID` on screens you test often. The facts
above are Android's. On an iOS simulator (macOS with Xcode), build the dev
client from `apps/mobile`:

```
pnpm devbuild:ios [--device [<name|udid>]] [--port <port>] [--no-bundler] [--configuration <c>] [--build-only]
```

The script is the toolkit's
[`devbuild-ios.mjs` template](../standards/mobile-baseline/templates/devbuild-ios.mjs),
copied unchanged ([mobile baseline](../standards/mobile-baseline.md#local-ios-builds));
`pnpm ios` runs the same script. Change it in developer-home, not here. It runs
`expo prebuild --platform ios` every time, builds the `GatherDev` scheme into the
default DerivedData, and installs and opens the phone app, `GatherDev.app`, with
Metro on port 8092 (`runMobile.port`).

- Without `--device` it takes the first booted iPhone simulator, else the first
  available one, whatever its name. On a Mac with more threads that can be
  another thread's, so agents pass `--build-only`: it builds and stops, and
  `run-mobile.mjs up` installs the build on the simulator they leased.
- A bare `--device` takes the paired iPhone when exactly one is available; with
  more, it stops and asks for `--device <name|udid>`, which takes a simulator
  or a paired iPhone or iPad by name or UDID.
- `--no-bundler` installs without opening the app or starting Metro, and prints
  the command that starts it.

Never build with plain `expo run:ios`: with the watch and widget targets,
`@expo/cli` picks the app to install from the last product in the build log and
fails with `ENOENT … widgets.app/Info.plist` (APP-1304). Then lease a
simulator with T3's `device_open` on the Simlock host and run
`node scripts/run-mobile.mjs up --device <its agent-device command>` and
`… ad <args>` ([mobile run](../standards/mobile-run.md); same bundle id
`com.appelent.gather.dev`). `up` finds that build. Finish with `down`, then
`device_close` (`shutdown: true`). A local build is the Dev variant
([ADR 0045](../adr/0045-each-build-variant-installs-beside-the-others.md)), so
it installs beside Gather Preview instead of replacing it.

## The simulator app on a local backend

A worktree's `apps/mobile/.env.local` names the shared dev deployment, where an
agent may not write. For a run that writes data, put the iOS simulator app on
the worktree's own backend (APP-1459). Start that backend and seed it first:
[a local backend in a worktree](verification.md#a-local-backend-in-a-worktree),
steps 1 to 4. Lease a simulator with T3's `device_open`
([mobile run](../standards/mobile-run.md)), then, from the repository root:

```sh
RUN_MOBILE_DEVICE=<agent-device command from device_open> pnpm local:phone
```

- It sets `EXPO_PUBLIC_CONVEX_URL` in `apps/mobile/.env.local` to that
  backend's address, fills the file from Infisical when it has no Clerk key, and
  keeps the other values. Then it runs `run-mobile.mjs up`, after a `down` when
  no Metro of this worktree serves that address yet.
- It stops before it touches the simulator when the root `.env.local` names no
  local backend, when nothing answers there, or when the answer comes from
  another worktree's backend.
- Run it again when the backend came back on another port.
- Continue with `node scripts/run-mobile.mjs signin`, `… ad` and `… backend`
  ([mobile run](../standards/mobile-run.md)).
- Stop with `node scripts/run-mobile.mjs down`, return the simulator with
  `device_close` (`shutdown: true`), then stop the backend.
- Back to shared dev: `node scripts/run-mobile.mjs down`, then
  `pnpm env:apply local --only file`, which rewrites the root file too. Until
  then `run-mobile.mjs up` stays on the local address.

A release never gets the local address. Git ignores the file, so an EAS cloud
build does not upload it; `pnpm builds build` (developer-home) and
`eas update --environment` run with `EXPO_NO_DOTENV=1`, so they do not read it.

## Naar AH on a mock of AH

Naar AH (`src/features/ah/`) talks to Albert Heijn with the Member's own login.
To walk it on a simulator without an AH account, start the mock and keep it
running:

```sh
pnpm mock:ah
```

Then start the app's Metro with the mock's address. A Metro that already runs
keeps its old address, so stop it first; `down` also forgets the simulator, so
name it again:

```sh
node scripts/run-mobile.mjs down
node scripts/run-mobile.mjs up --clear --device <agent-device command from device_open> --env EXPO_PUBLIC_AH_MOCK_URL=http://127.0.0.1:8793
```

On a local Convex backend, replace the second command with:

```sh
EXPO_PUBLIC_AH_MOCK_URL=http://127.0.0.1:8793 RUN_MOBILE_DEVICE=<agent-device command from device_open> pnpm local:phone
```

- "Log in to AH" comes back logged in at once: the mock has no login page.
- `curl http://127.0.0.1:8793/_mode/<mode>` picks a failure: `refused`,
  `partial` (needs more than 25 items), `offline`, `slow`, `login-refused` or
  `login-expired`; `ok` ends it. The start output lists them.
- `/_list` shows what the pushes put on the list, `/_reset` empties it.
- Another port: `MOCK_AH_PORT=<port>`.
- Only a development bundle reads the address (`ah-transport.ts`); a release
  always talks to AH.
- What the mock cannot show: AH's captcha, its WAF, and whether AH changed its
  API. Those need a real account.

## A Release build on the iOS simulator

Use it to see the app with no Metro: the embedded bundle, minified, `__DEV__`
off. It is still the Dev variant (`com.appelent.gather.dev`, development
Clerk and Convex), so it never needs a production secret. From the repository
root:

```
pnpm env:apply local --only file          # the bundle reads apps/mobile/.env.local
cd apps/mobile && APP_VARIANT=development pnpm exec expo prebuild --platform ios
cd ios && pod install
SENTRY_DISABLE_AUTO_UPLOAD=true xcodebuild -workspace GatherDev.xcworkspace \
  -scheme GatherDev -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build build
```

- **No `-sdk iphonesimulator`.** The destination already picks the iOS
  simulator for the app; `-sdk` would force the embedded watch app
  (`targets/watch/`) onto the iOS SDK too, and it fails
  (`'verticalPage' is unavailable in iOS`). The build embeds
  `Watch/watch.app` (watchsimulator) next to the extensions.

- **Keep signing on.** Do not pass `CODE_SIGNING_ALLOWED=NO`. A simulator
  build is signed ad hoc, and Xcode writes the app's entitlements into the
  binary's `__TEXT,__entitlements` section (`otool -l … | grep __entitlements`
  shows it). That is where the simulator reads the application identifier
  from. Without it the keychain refuses secure storage and Clerk cannot keep
  a session: signing in leaves you on the welcome screen. With signing on,
  you sign in and stay signed in across a relaunch.
- **No `.env.local`, no app.** Without the Clerk key the bundle throws at
  start, and `expo-updates` error recovery then aborts the app
  (`ErrorRecovery: could not recover from error, crashing` in
  `xcrun simctl spawn <udid> log show`).
- `SENTRY_DISABLE_AUTO_UPLOAD=true`: a local build has no Sentry auth token.

## The Apple Watch app

The watch app is `apps/mobile/targets/watch/` (APP-654): SwiftUI,
watchOS 11, linked into the Xcode project by `@bacons/apple-targets` at
prebuild. It embeds two WidgetKit extensions. Only `targets/watch-card/`
declares location access. The other widgets and complications live in
`targets/watch-widgets/`. Both share `targets/watch-widget-ui/`. All three targets compile
`targets/watch-core/`, Foundation only (pairing, HTTP client, snapshot cache,
outbox, what each widget shows), through `plugins/with-watch-core.js`;
`Shell/` and `Modules/` are the watch's UI and system glue. The
phone half is the local Expo module `apps/mobile/modules/watch-connectivity/`.

### Unit tests, on the Mac

`targets/watch-core/` is also a Swift package (`targets/Package.swift`), so
its tests run without a simulator:

```
pnpm --filter @gather/mobile watch:test
```

It runs `swift test` with its build output in `node_modules/.cache/`, outside
`targets/`: the folder is a fingerprint source,
and build output there would change the local fingerprint. CI does not run
these (it has no Xcode); run them for every change to `targets/watch-core/`.
The same package holds the iPhone widgets' snapshot rules
(`targets/widgets/core/`, tests in `targets/home-widgets-tests/`, APP-1256);
run it for every change there too.

### On a watch simulator

`agent-device`, the T3 device tools and `scripts/run-mobile.mjs` drive iOS
only, so the watch is driven with `simctl` by hand. After `expo prebuild`
(above), from `apps/mobile/ios`:

```
# Once: a watch paired with an iPhone simulator.
xcrun simctl create agent-gather-watch "Apple Watch Series 11 (46mm)"   # or any listed watch type
xcrun simctl pair <watch udid> <iphone udid>
xcrun simctl boot <watch udid>

# The watch app alone (seconds; no pods, no Metro):
xcodebuild -project GatherDev.xcodeproj -target watch -configuration Debug \
  -sdk watchsimulator SYMROOT=$PWD/build-watch build
xcrun simctl install <watch udid> build-watch/Debug-watchsimulator/watch.app
xcrun simctl launch <watch udid> com.appelent.gather.dev.watchkitapp
xcrun simctl io <watch udid> screenshot watch.png
```

- Without a key the watch shows "Open Gather op je iPhone". The key reaches
  it from the phone (Settings › Apple Watch, APP-658) as WatchConnectivity's
  application context, which needs the paired iPhone simulator running the
  phone app. A cold start can see `isWatchAppInstalled` false for a few
  seconds; the phone module queues the context and sends it when that
  changes.
- Without a phone, a Debug build takes the context as a launch argument:
  base64 of the JSON the phone would send (`deviceKey`, `siteUrl`,
  `groupId`, `groupName`, `moduleOrder`), because the argument domain reads
  raw JSON as a plist. Release compiles this out.
  `xcrun simctl launch <watch udid> com.appelent.gather.dev.watchkitapp -GatherWatchContext "$(base64 < context.json)"`.
  A real dev key comes from `watch:pair` (`pnpm exec convex run --identity …`);
  keep it out of logs and the PR. A well-formed key the server does not know
  (`gw_` and 64 zeros) shows the revoked screen.
- The background key check (APP-1193) asks watchOS for a run every 30
  minutes. It requests the next wake before starting network work so a
  timeout cannot stop future checks. After a revoke, one queued wake can
  still run. With no key it makes no request and schedules no further wake.
  A Debug build launched with `-GatherKeyCheckSeconds 60` asks for
  the first one a minute later; send the app to the background (launch
  another app, such as `com.apple.NanoSettings`) and `simctl spawn <watch
  udid> log stream --predicate 'eventMessage CONTAINS "[watch]"'` prints
  `[watch] key check ran` when it ran. Release compiles the argument out.
  watchOS runs it only for an app with a complication on the active face
  (Carousel logs `BAR is no longer supported for apps in the dock`
  otherwise, then `NOT starting background activity (null), complication NO
  privileged NO`), and the simulator cannot put one there, so on the
  simulator only the scheduling shows (`bg_app_refresh … schedule background
  task`).
- To count the calls a foreground makes, pair a Debug build with `siteUrl`
  `http://127.0.0.1:<port>` and serve `/watch/v1/modules` and the Modules'
  answers from a small server on this Mac that logs each request; a 401 from
  it stands for a revoked key. Send the app to the background and launch it
  again (`simctl launch` brings it to the front): within 5 minutes of the
  last answer, with no change waiting, the second foreground makes one call,
  `GET modules`, also with the Groceries screen open.
- **Unverified: the revoke reaching a closed app's widgets.** What APP-1193
  promises has not been seen on any device: a key revoked only on the
  server, then a background run that wipes, then a widget that shows "not
  paired" while the app stayed closed. The simulator cannot run the check
  (above), and no watch has run it yet. To check it on a watch with a
  Gather complication on the active face: pair, close the app, end the key
  on the web, wait for the next run (`[watch] key check ran: no key` in
  Console), and see the complication show "not paired" without opening
  Gather. A watch that has Gather only in the Smart Stack, with no
  complication on the face, may never get a run; that gap is APP-1272.
- `simctl pair_activate` between two watches leaves the phone's session
  inactive until the phone app relaunched (APP-652).
- To see a Module offline without a server, pair with a well-formed key and
  `siteUrl` `https://gather.invalid`, then write its last answer into the
  App Group container (`xcrun simctl get_app_container <watch udid>
  com.appelent.gather.dev.watchkitapp group.com.appelent.gather.dev.watch`) as
  `snapshots/<module>.json`, where the widgets read it too:
  `{ "data": <base64 of the answer>, "version": 1, "fetchedAt": <seconds since 2001> }`.
  The start list's copy is `modules.json` (the cache drops the `_`). Build
  with `CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=`: an
  unsigned app cannot keep the key in the Keychain. `simctl spawn <watch udid>
  defaults write com.appelent.gather.dev.watchkitapp watch.lastModule today`
  reopens on that Module, since nothing can tap the watch simulator here.
- The widgets cannot be put on a face from here.
  `targets/watch-widgets/WidgetPreviews.swift` and
  `targets/watch-card/CardPreviews.swift` preview every family with data, empty
  and not paired; Xcode renders them, also through its MCP `RenderPreview`
  tool once Xcode › Settings › Intelligence allows external agents.
- Delete the simulators you made when done (`xcrun simctl delete <udid>`).

### Build numbers

`plugins/with-extension-versions.js` copies the app's `CFBundleVersion` and
`CFBundleShortVersionString` into every extension and the watch app at build
time, because App Store Connect requires the watch app's version to match the
iPhone app's. To check it without EAS, set the app's source plist to a number
before a Release build, then read the watch's built plist:

```
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion 77" GatherDev/Info.plist
# … the Release build above …
/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" \
  build/Build/Products/Release-iphonesimulator/GatherDev.app/Watch/watch.app/Info.plist   # 77
```

## Store screenshots

`apps/mobile/.maestro/store-screenshots.yaml` takes the App Store set, and
`store-screenshots.json` holds its labels per language. The shared
`store-screenshots.mjs` script in developer-home runs it on a 6.9" iPhone and a
13" iPad against the development client. From the repository root:

```
EXPO_PUBLIC_LIVE_MODULES_ONLY=1 EXPO_PUBLIC_STORE_CLOCK=09:41 \
  node ~/Developer/developer-home/toolkit/scripts/store-screenshots.mjs \
  --issue APP-123 --name gather [--devices iphone,ipad] [--langs en,nl]
```

`EXPO_PUBLIC_LIVE_MODULES_ONLY=1` makes the development client show only what
the store build shows (`src/modules/moduleVisibility.ts`).
`EXPO_PUBLIC_STORE_CLOCK=09:41` pins the "Now" on Home's day timeline to the
9:41 the script puts in the status bar (`src/home/store-clock.ts`); the rest of
the app keeps the real clock. Both are read by development builds only. The flow signs in
with the dev shortcut, so the shots show the test account's Current Group.
Run it on the worktree's own backend with the Sample household (APP-560), not
on shared dev, whose Groups hold test names and may lag `main`:

1. Steps 1 to 4 of [a local backend in a worktree](verification.md#a-local-backend-in-a-worktree)
   (`pnpm local:seed` makes the Sample household the Current Group).
2. Point `apps/mobile/.env.local` at that backend without starting a
   simulator, because the script claims its own:

   ```sh
   pnpm local:phone-env
   ```
3. Run the command above.
4. Back to shared dev afterwards, as under
   [the simulator app on a local backend](#the-simulator-app-on-a-local-backend).

The flow closes the release notice and declines the daily-notification offer
on Home, and skips Loyalty cards, whose logos and names are other companies'
brands. The Sample household's own names (its Group, lists and events, such as
"House", "Groceries" and "Willow Street Dental") stay English in the nl-NL
shots, beside Dutch UI: they are what a household typed, not app text, and
localizing them would need a reseed per language between runs that the shared
script cannot do (APP-2133). Check every shot for an email address, a dev label, a LogBox toast or a
brand before anyone uploads it. Uploading is a separate, deliberate step.

## Watching query subscriptions

Start Metro with `EXPO_PUBLIC_DEBUG_QUERIES=1 pnpm start:dev-client` and every
query subscription the client opens or closes on the socket prints as
`[convex-query] + recipes:list` / `- recipes:list` in the Metro log. It is read
from the wire, so a screen that answers from retention prints nothing; a
reconnect re-adds every live query at once. Development builds only, off by
default. What the log should show for a tab return, backgrounding and
sign-out: [mobile query retention](../records/2026-10-18-mobile-query-retention.md).

## Verifying a Drop

For link and text Drops, the `gather-dev://drop` deep link
is the fast path — it lands on the chooser over the same `DropProvider`, with
the same ranking (ADR-0028):

```
agent-device open "gather-dev://drop?url=https://www.leukerecepten.nl/recepten/pasta/" --platform ios
agent-device open "gather-dev://drop?text=Buy%20stroopwafels" --platform ios
```

On the iOS simulator, Safari's share sheet can also be driven with
`agent-device` when you need a real share — for example, to verify that a Drop
closes an open sheet or waits for a prompt (the deep-link harness closes sheets
before it navigates, APP-747, and does not exercise `DropGate`'s own wait or the
share extension):

1. Open Safari (`agent-device open com.apple.mobilesafari`) and load a URL.
2. Tap Safari's Share button, then tap Gather's row in the OS share sheet using
   coordinate taps (`press <x> <y>`) — the share sheet's accessibility refs
   report stale frames, so snapshot refs miss the target.

A photo Drop has no deep-link harness — a route param cannot carry a file — so
the image destinations are verified by sharing a photo from the Photos app.

Two things the deep-link harness cannot tell you, and a real share can:

- **Whether Gather is in the sheet at all.** That is the config plugin, and it
  only exists after a build (`devbuild:android`). It is a native change, so it
  never arrives over the air (ADR-0029).
- **Whether an iOS image Drop is readable.** Shared files land in an App Group
  container the app must be entitled to read; get it wrong and the URI looks
  perfectly valid and reads as nothing.

## Verifying the quick-actions entry points

The app icon's quick actions and the Control Center control (APP-207) open
the same sheet as `<scheme>://quick`, so the sheet behind them is verified
with the link:

```
agent-device open "gather-dev://quick" --platform ios
agent-device open "gather-dev://quick?action=task-new" --platform ios   # the task form open
```

The entry points themselves belong to SpringBoard and Control Center, which
`agent-device` drives only as far as the screen goes: long-press the icon on
the Home Screen for the menu, and add the control from Control Center's edit
mode ("Add a Control", search for the app's name). Both need a development
build with the widget extension (`targets/widgets/`), and the menu appears only
after the app has launched once, because the app sets it from JavaScript in
its current language.

Test the control itself, not only the link: it reaches the app through its
user defaults rather than a URL (iOS drops a custom-scheme URL from a
control), so check both a cold start (quit the app first) and a tap with the
app in the background.

To fake a press without Control Center, write the press time into the app's
defaults as a plist `<real>`, in milliseconds:
`xcrun simctl spawn booted defaults write <bundle id> GatherQuickActionsControlRequestedAt "<real>$(($(date +%s) * 1000))</real>"`.
Not `-float`: it stores a 32-bit float, which rounds the time by up to about a
minute, often into the future, so the app drops the request as not fresh and
opens on Home (APP-459).

## Verifying the iPhone widgets

Tonight, Groceries and Today (APP-1256) draw only the snapshot the app writes
to the App Group (`widgets/snapshot.json`, written by the local module
`modules/home-widgets/`). They never fetch, so the app must have run signed in
with a Group once. While the app is closed, a background task refreshes that
snapshot when iOS allows it, also after iOS killed the app (APP-1839,
APP-1902, below). Add them from the Home Screen's edit mode ("Edit" → "Add
Widget", search for the app's name) and from the Lock Screen's customize
screen, in a development build with the widget extension.

Check the states, not only the full one:

- **Signed out, no Group, or just after a Group switch**: the neutral card,
  never "0 items".
- **Stale**: the footer turns bold with a clock after 6 hours. Move the
  simulator's clock, or leave the app closed, to see it.
- **Tinted and dark**: Home Screen "Customize" → Dark or Tinted.
- **A tap** opens the record in the widget's own Group, also from a cold start
  and while another Group is current. The link is
  `<scheme>://widget/g/<slug>/…`, so the handoff is checked with the link too:
  `agent-device open "gather-dev://widget/g/<slug>/groceries" --platform ios`.

### The background refresh

`src/features/home-widgets/background-refresh.ts` defines the task
`gather-home-widgets-refresh` (`expo-background-task`, a `BGProcessingTask`
with the identifier `com.expo.modules.backgroundtask.processing`), and the
signed-in app schedules it. iOS picks the moment, often overnight.

- **Only on a phone.** `expo-background-task` turns itself off on a
  simulator (`supportsBackgroundTasks()` is false there), so neither of the
  forced runs below does anything in one.
- **Also after iOS killed the app, in release builds (APP-1902).** iOS
  connects no scene when it launches a killed app for a background task, so
  `plugins/headless-react-native/` starts React Native without one: the
  bundle runs `index.ts`, which defines the task, and the run loads Clerk
  itself. A development build starts JavaScript only with a scene, so there
  test with the app sent to the background, not swiped away.

To force a run on a phone with a development build, app suspended:

1. Run the app signed in with a Group until the widgets show it, then send
   the app to the background. The footer shows the "Updated" time.
2. Change something in that Group from another client (the web, or another
   account).
3. In Xcode, Debug › Attach to Process › the app, pause, and run in the LLDB
   console:
   `e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"com.expo.modules.backgroundtask.processing"]`,
   then continue. `BackgroundTask.triggerTaskWorkerForTestingAsync()` from
   the JS console does the same in a development build.
4. The widget shows the change, and its "Updated" time is the time of that
   run. Signed out in Clerk, or removed from the Group, the run puts the
   widgets back to "Open Gather" instead.

After iOS evicted the app, on a `preview-internal` build (`pnpm builds build
gather preview-internal ios`) on a phone:

1. Open the app signed in with a Group until the widgets show it, then go to
   the Home Screen. **Do not swipe it away**: iOS then launches the app in the
   background no more until somebody opens it again, so no task runs.
2. Make iOS evict it: open several heavy apps (camera, games, Maps) for a few
   minutes. With the phone connected, Console.app filtered on the app's
   process shows the process ending; a new one starts later.
3. Change something in that Group from another client.
4. iOS cannot be made to launch the app for the task, so leave the phone on
   its charger, locked, on Wi-Fi, until iOS runs it (usually overnight).
   Console shows `[HeadlessReactNative] Starting React Native without a
   scene` from a process with a new PID when it does.
5. The widget shows the change, with the run's "Updated" time.
6. Open the app: it starts as usual, signed in. If that background process was
   still alive, Console also shows `A scene connects to the host started
   without one`, then `The scene's surface runs on the host started without
   one`: the scene reuses the running JavaScript, so the app has one React
   root. `The scene started a second React host` is the failure. If iOS ended
   the process in between, the app simply starts fresh.

The handover itself also shows on the simulator, in a Release build ([A
Release build on the iOS simulator](#a-release-build-on-the-ios-simulator)):
`xcrun simctl launch <udid> com.appelent.gather.dev -GatherHeadlessStart`
starts the host before the scene connects. The app must open on its usual
screen, signed in, and `xcrun simctl spawn <udid> log show --last 1m
--predicate 'eventMessage CONTAINS "HeadlessReactNative"'` shows, from one
process, `A scene connects to the host started without one` and then `The
scene's surface runs on the host started without one`. The first line alone
proves nothing: it comes before the scene's surface exists.
