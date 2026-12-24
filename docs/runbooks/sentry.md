---
type: runbook
description: Read when changing web, phone or TV error reporting, the privacy scrubber, source-map upload, or the Sentry variables.
version: 1.4.1
---

# Sentry (web, phone and TV)

Gather TV sends release errors to the same Gather project. Filter by
`app:gather-tv platform:tvos` and the update channel. The TV starts Sentry
before the router layout in `apps/tv/src/sentry.ts`, with the shared event
and breadcrumb scrubbers and native network breadcrumbs off. Development
bundles stay silent. There is no TV feedback or screenshot capture.
The TV Metro config stamps debug IDs. The OTA wrapper takes `--tv` to upload
maps from `apps/tv/dist`. Retry with the same channel, `--tv --upload-only`
and the original export. Verify a symbolicated event and inspect the scrubbed
payload on the first approved build.

Implements [Sentry monitoring](../standards/sentry-monitoring.md) for the web app,
the Expo phone app, and Convex: production reports its own failed crons and
scheduled jobs ([Production](#production)); a log forwarder serves local runs
([Convex forwarder](#convex-forwarder)).

## Project facts

| Fact | Value |
| --- | --- |
| Browser | `src/instrument.client.ts`, imported first by `src/client.tsx`. Initialises only with `VITE_SENTRY_DSN`, outside `vite dev`, on a non-local host. Tag `app=gather-web` |
| Worker | `src/server.ts` is the `main` in `wrangler.jsonc`. Wraps TanStack Start with `@sentry/cloudflare` for deployed requests with a DSN; captures a 5xx response because Start turns SSR errors into a response instead of throwing. Tag `app=gather-web-server` |
| Router errors | `defaultOnCatch` in `src/router.tsx` calls `reportError` (`src/lib/observability/report.ts`), once per error object, through a sink each runtime registers |
| Scrubbing | One implementation, `packages/core/src/sentryPrivacy.ts` (`@gather/core/sentry-privacy`), runs in `beforeSend` and `beforeBreadcrumb` on the browser, the Worker and the phone. Tests: `packages/core/src/__tests__/sentryPrivacy.test.ts`; phone wiring: `apps/mobile/src/observability/options.test.ts` |
| Environment | From the hostname (`environmentFromHostname`): `gather-pr-<N>` → `preview`, `gather-staging` (and its `gather-stg` custom domain) → `staging`, `gather-dev` → `development`, else `production` |
| Release | `SENTRY_RELEASE`, else `gather@<version>+<short sha>` (version from `apps/mobile/app.json`, [ADR-0044](../adr/0044-every-merge-ships-and-the-app-updates-daily.md)), inlined as `VITE_SENTRY_RELEASE`; the same string names the source-map upload and appears on `/version` |
| Project | Browser and Worker share one Sentry project, told apart by the `app` tag |
| Phone | `apps/mobile/src/observability/` (`init.ts` imported first by `index.ts`, the bundle's entry; `options.ts` is the policy as plain data). Initialises only with `EXPO_PUBLIC_SENTRY_DSN` in a release bundle (`__DEV__` is off unless `EXPO_PUBLIC_SENTRY_DEBUG=1`). Tag `app=gather-mobile`; environment is the update channel (`preview` / `production`), `development` otherwise. Release is the SDK default (`com.appelent.gather@<version>+<build>`) plus the OTA runtime version and update id; maps match by Metro debug ID (`apps/mobile/metro.config.js`), not by release |
| Phone errors | The root `ErrorBoundary` in `app/_layout.tsx` renders Expo Router's own error screen and reports once (`report.ts`, once per error object); the Search tab's boundary reports the same way. Anything no boundary catches reaches the SDK's global handler. `Sentry.wrap` wraps the root layout only in a bundle that reports (`sentryEnabled`), because it mounts the report form's provider; its touch breadcrumbs never leave the phone, since `beforeBreadcrumb` drops every category but navigation and network |
| Phone problem reports | Sentry's own feedback form (APP-439), opened by shaking the phone or by Settings > About > Report a problem (a localized "not available" alert in a bundle that does not report). `init.ts` configures it: no name or email fields, an optional screenshot the member takes (never one from the photo library), Gather's neutrals in light and dark, labels in the app's language. Shake is started by `shake-to-report.ts`, not the SDK, and pauses while a `NativeSheet`, a presented route, a React Native `Modal`, an alert, a prompt, an action sheet, an image picker (or its permission prompt), the in-app browser, the share sheet or the notification permission prompt is up, then for 600 ms after (APP-456); a native menu holds it from the touch that can open it (for a hold menu, once the touch outlasts 300 ms without moving 10 points, so a scroll holds nothing) until it runs an action or the app's next touch, since SwiftUI menus report neither opening nor closing; the share sheet also ends on the next touch, since a share whose follow-up dialog is cancelled never answers. The native back button's history menu is not held yet. The wrappers are `src/observability/native-presentation.ts`, `src/observability/presented.ts`, `src/ui/menu.tsx` and `src/ui/modal.tsx`, and `biome.json` bans the raw imports elsewhere. Date pickers on iOS are inline or wheels, never the compact popover, so they present nothing. A config plugin (`plugins/disable-shake-to-edit.js`) turns off iOS shake-to-undo, which would otherwise put its Undo Typing alert over the form |
| Convex | Production: `convex/jobFailures.ts` reports failed crons and scheduled jobs (test `convex/jobFailures.test.ts`). Locally: `scripts/convex-sentry.mjs` (`pnpm sentry:convex`) forwards failed executions from `convex logs --jsonl` (test `scripts/convex-sentry.test.mjs`). Tag `app=gather-convex` |
| Variables | `VITE_SENTRY_DSN`, `VITE_SENTRY_ORG`, `VITE_SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`, and for the phone `EXPO_PUBLIC_SENTRY_DSN` (EAS `preview`/`production`) plus `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` on EAS for native builds ([environment](environment.md), `env.manifest.ts`). The phone shares the web's Sentry project, told apart by the `app` tag |

## What is sent, and what never is

Errors, plus the problem reports a member chooses to send from the phone. Tracing, replay, logs, profiling, automatic screenshots and release-health sessions are off. On the web,
Sentry 11's `dataCollection` (`SENTRY_BASE_OPTIONS`) turns off every automatic
source of user data; the phone's SDK still uses `sendDefaultPii: false`. The
scrubber removes request bodies, headers, cookies, query strings and
fragments, `extra`, stack-frame locals, emails, Bearer tokens and JWTs, and
the value Convex echoes in an `ArgumentValidationError`. No user is attached.
Convex arguments are never captured.

| Surface | What remains |
| --- | --- |
| Breadcrumbs | Allowlisted categories only: `navigation`, `fetch`, `xhr`, `http`, `sentry.*`. On the phone `navigation` is a route *pattern* (`/(app)/(tabs)/all/notes/[noteId]`, from `useSegments`), never an address with ids or params, and `touch`, `app.lifecycle` and the rest of the native categories are dropped too. Data keys limited to `url` (no query/fragment), `method`, `status_code`, `from`, `to`. **All `ui.*` and `console` breadcrumbs are dropped**: the SDK serialises a clicked element with its `aria-label`/`title`/`alt`, and Gather puts household content in labels ("Delete task <title>") |
| Convex errors | `[CONVEX M(fn)] [Request ID: x] Server Error: <ErrorClass> (message withheld)`. The function and class find the throw site; the message and any `ConvexError` data are withheld |
| Other errors | The thrown message, redacted and cut to 500 characters, plus the stack. **Never interpolate user content into an `Error` message** — a message authored in code is sent as written |
| Request | Method and URL without query or fragment. URL paths can hold opaque ids (a recipe id), never names |
| Phone problem reports | Sent only when the member taps Send report: the typed message (redacted like an error message), the screenshot they took if any, and the route. Feedback skips `beforeSend`, so `sanitizeFeedbackEvent` runs as a global event processor: no contact email or name, the URL without its query string, then the same scrub as an error |
| Phone Naar AH login | One message per failed AH login (APP-1092): the fixed text `Naar AH login: <stage>` and tags `ah_stage` and, when AH answered, `ah_status`. Never the code, token, AH address or headers (`reportAhLogin` in `apps/mobile/src/observability/report.ts`) |
| Tags / release | `app`, `environment`, release SHA, HTTP status on SSR 5xx | Adding a field to `BREADCRUMB_DATA_KEYS` or turning on replay is a
privacy change: update this table and Gather's rows of the shared privacy policy
in AppElent/appelent-site (`apps/www/src/i18n/en.ts` and `nl.ts`, APP-630).

## Source maps

`vite.config.ts` emits hidden maps and uploads them only when `SENTRY_AUTH_TOKEN`
is set (in CI from the job env; by hand through `pnpm deploy:<environment>`,
which runs under `env:exec`; the token never lands in `.env.local`. Vite reads dotenv files
only after the config is evaluated, so the config loads just the four Sentry
names itself; the process environment wins); the plugin deletes `dist/**/*.map` after upload. Without the token the
build emits no maps at all. A failed upload is logged by the plugin and does not
fail the build, so check the deploy log. `scripts/generate-sw.mjs` disables its
own maps.

## Phone source maps and symbols

An over-the-air update is published only through `pnpm mobile:update:preview` /
`mobile:update:production` from the repo root, which run
`apps/mobile/scripts/publish-update.mjs` under `env:exec` with that channel's
EAS values (`SENTRY_*` included): `eas update` with its
`--environment`, then `sentry-expo-upload-sourcemaps dist` for that same
export. **Production refuses to publish without `SENTRY_AUTH_TOKEN`** (plus
org and project: `SENTRY_ORG`/`SENTRY_PROJECT`, else the web's `VITE_SENTRY_*`,
read from the process or the root `.env.local`). Preview publishes without them
and says so, because preview is where the pipeline is tried. If the update
publishes and the upload fails, run `pnpm mobile:update:production --upload-only` (it
re-uploads the last `dist/`; it never publishes again).

A store or internal build uploads its own bundle map and native symbols from the
Sentry config plugin during the EAS build, so `SENTRY_ORG`, `SENTRY_PROJECT` and
`SENTRY_AUTH_TOKEN` must exist in that EAS environment. A local build
sets `SENTRY_DISABLE_AUTO_UPLOAD=true` to skip the upload. What a cloud build
does with the token missing, and whether its upload resolves a native stack, has
not been verified.

## Convex forwarder

The free plan has no managed Convex integration, so a reader forwards failed
executions (queries, mutations, actions, HTTP actions and scheduled functions) to
the web's Sentry project. The script is the toolkit's forwarder
([example](../standards/sentry-monitoring/examples/convex-sentry.mjs)), copied as
Arcade Club ships it. It sends only the sanitized error stack and structural tags
(`app`, `func`, `func_type`, `caller`, `request_id`): never log lines, arguments,
return values or the caller's identity. It replays the last 100 entries on
restart, skips failures Convex will retry, and deduplicates by a stable event id.
There is no durable queue, so failures older than the replay are lost while it is
down. Run one reader per deployment.

**Locally, against your dev deployment:**

```sh
pnpm env:exec local -- pnpm sentry:convex
pnpm env:exec local -- pnpm sentry:convex --deployment <dev-deployment-name>
```

`env:exec local` sets `SENTRY_CONVEX_DSN` (Infisical `sentry-dsn`, the same public
value as `VITE_SENTRY_DSN`) and `CONVEX_DEPLOYMENT`, which the script uses when no
`--deployment` is given. The environment tag is `development`.

### Production

Since 30 Nov 2026 the deployment reports its own failed crons and scheduled
jobs (APP-1032). The incident inbox on Eric's Mac (developer-home
`services/incident-inbox`) also tails production `convex logs` with the
toolkit forwarder's rules, the same `executionErrorEvent` as
`scripts/convex-sentry.mjs`, and sends other failed executions under
`app=gather-convex`. It leaves out a `ConvexError` a client received (any
caller but `Scheduler` and `Cron`), for the same reason the clients do: it is
a refusal the function meant to send, such as the `groups:not-signed-in`
every mounted query answers while the phone restores a dropped session
(APP-2100). A `ConvexError` in a scheduled job or cron, and every other
throw, is still sent with its `func` tag. `convex/jobFailures.ts` runs every cron's target through
`jobFailures.runCron`, which makes each run a scheduled job. Its hourly
`report` cron reads the jobs created since its last run from
`_scheduled_functions` and watches each one that has not succeeded
(`jobFailureWatch`, cursor in `jobFailureCursor`) until it succeeds or its
failure reaches this app's Sentry project, so a job scheduled weeks ahead or a
delivery Sentry refused is still reported. Tag `app=gather-convex`, `func` = the
function, `environment=production`, one Sentry issue per failing function. It
sends the function name and a built-in error class (else `Error`): never the
message or stack
(Convex puts argument keys, IDs and values in it) or arguments; the full error
stays in the Convex dashboard. The
first run reads every retained job, so jobs queued before the change are
watched too, but sends no failure older than itself. A failure
of `runCron` or `report` itself shows only in the Convex dashboard's logs. The
Maintainer's hourly incident check files new Sentry issues in Linear.

- Variable: `SENTRY_DSN` on `limitless-bulldog-972` (production; staging runs
  on it too), the same public value as `VITE_SENTRY_DSN`. Without it `report`
  sends nothing. Set it alone with
  `npx convex env set --prod SENTRY_DSN '<dsn>'`; `env.manifest.ts` routes
  Infisical `sentry-dsn` there for `pnpm env:apply production --only convex`.
- Failures of queries, mutations and actions a client calls are reported by
  the client (APP-1044), also when the UI catches and only shows them (a
  form's error state): both apps' `ConvexReactClient` runs through
  `reportConvexCallFailures` (`@gather/core/convex-failures`), which
  `useMutation` and `useAction` call through. The event carries the same
  shape as a scheduled job: type `ConvexCallFailed`, value
  `<function>: <error class> (message withheld)`, tags `func` and `func_type`
  (`query`, `mutation`, `action`), one Sentry issue per function, plus the
  client-side stack. It is sent under the client's own tag (`gather-web`,
  `gather-mobile`), never `gather-convex`. An expected `ConvexError` (a refusal)
  is left out, and so is an action the client rejects because its connection
  dropped. The server-side forwarder leaves the same refusals out (above). The SDK marks the error as captured, so an error boundary or
  the unhandled-rejection handler does not send it again with its message.
  A `useQuery` failure throws into render and is reported as any render
  error is; the scrubber withholds its `[CONVEX …]` message text.

Do not run `pnpm sentry:convex` against production: the incident inbox already reads it, and Sentry would get each
failure twice.

## Local reporting is off

Any request or page on `localhost`, `*.localhost`, `127.*`, `[::1]` or `0.0.0.0`
never reports, even with a DSN and production bindings. To see a payload locally,
point `VITE_SENTRY_DSN` at a throwaway HTTP listener and temporarily make
`isLocalReportingUrl` return `false`; never commit that. On the phone, a
development bundle never reports; to see a payload, run a dev build with
`EXPO_PUBLIC_SENTRY_DSN=http://key@<host-ip>:<port>/1` (the emulator reaches the
host at `10.0.2.2`) and `EXPO_PUBLIC_SENTRY_DEBUG=1` against a throwaway HTTP
listener. A Metro-served bundle also attaches the source lines around each frame
(`context_line` and its neighbours); a release bundle does not.

## Coverage

- **Web browser and Worker:** active once `VITE_SENTRY_DSN` is set per environment.
- **SSR errors:** the 5xx fallback carries no original stack; the framework has
  already swallowed the exception.
- **Convex:** failed executions, including scheduled functions, while the
  forwarder runs ([Convex forwarder](#convex-forwarder)). Best effort: no durable
  queue. Production is covered by the shared incident inbox
  ([Production](#production)). Console output and successful calls are never sent.
- **Phone:** active once `EXPO_PUBLIC_SENTRY_DSN` is set in an EAS environment
  and a build containing the SDK is installed. The SDK is **native**: it moves
  the `fingerprint` runtime version, so it ships only with the next native build
  and never by update; installed builds report nothing until they are replaced.
  Native crashes (Java/NDK, iOS) are sent by the native SDK and are not verified
  to pass through the JS `beforeSend`; device context (model, OS, locale, free
  memory, a device id) travels with every event. Not covered by the scrubber test
  and not yet exercised on a real native crash.
- **Not yet verified end to end:** symbolication of an uploaded map in a real
  Sentry project, for either the web map or a phone update's map.
