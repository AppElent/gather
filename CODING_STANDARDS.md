---
version: 4.2.4
description: Coding rules and task-specific implementation references.
---

# Coding standards

<!-- appelent-standards:start -->
## Shared guidance

Read only what the task needs; never preload every standard.

1. **Every code change:** [general coding](docs/standards/general-coding.md), plus [mobile coding](docs/standards/mobile-coding.md) for native code.
2. **When the task matches a row:** the linked standard.

| Task | Read |
| --- | --- |
| Adding, moving, or naming native files | [Mobile structure](docs/standards/mobile-structure.md) |
| Deciding which platforms a feature ships on, adding or moving a web or mobile route, or shareable links | [Platform parity](docs/standards/platform-parity.md) |
| Making a shared, join, or invite link open the app; associated domains for password-manager autofill | [App links](docs/standards/app-links.md) |
| Repository, package manager, formatter, types, tests, CI, or toolkit sync | [Baseline](docs/standards/baseline.md) |
| Top-level folders, workspace packages, or shared code between web, Convex, and mobile | [Repository layout](docs/standards/repo-layout.md) |
| Dependabot or automated dependency PRs | [Dependency updates](docs/standards/dependency-updates.md) |
| Web app stack, UI states, or browser capabilities | [Web baseline](docs/standards/web-baseline.md) |
| Expo setup or native configuration | [Mobile baseline](docs/standards/mobile-baseline.md) |
| Native builds, getting one onto a phone, TestFlight, OTA updates, or releases | [Mobile distribution](docs/standards/mobile-distribution.md) |
| Running, driving or screenshotting the mobile app on an iOS simulator | [Mobile run](docs/standards/mobile-run.md) |
| Reporting work as done, verified, or accepted | [Verification](docs/standards/verification.md), then the project's check commands |
| Reviewing a change or pull request, or briefing a reviewer | [Review](docs/standards/review.md) |
| Environment variables, secrets, `env.manifest.ts`, or `env:*` scripts | [Environments](docs/standards/environments.md) |
| Claude Code settings, hooks, allow or deny rules, or a command the deny list blocked | [Agent permissions](docs/standards/agent-permissions.md) |
| Creating, preparing, or cleaning a worktree | [Workspaces](docs/standards/workspaces.md) |
| Authentication | [Auth](docs/standards/auth.md) |
| Convex functions, schema, migrations, seeds, tests, or account deletion and export | [Convex backend](docs/standards/convex.md) |
| In-app test data, its Settings section, or `TEST_DATA_EMAILS` | [Test data](docs/standards/test-data.md) |
| The central account portal: `convex/accountPortal.ts` or the portal that calls it | [Account portal](docs/standards/account-portal.md) |
| Convex query reads, subscription retention, or local read caches | [Convex query caching](docs/standards/convex-query-caching.md) |
| Writes made without signal, a write queue, or a durable outbox | [Offline writes](docs/standards/convex-query-caching/offline-writes.md) |
| Localization | [i18n](docs/standards/i18n.md) |
| Error reporting and source maps | [Sentry monitoring](docs/standards/sentry-monitoring.md) |
| In-app problem reports | [Issue reporting](docs/standards/issue-reporting.md) |
| Pull-request previews | [Previews](docs/standards/previews.md) |
| Staging or production deploys, the shared dev backend's push from `main`, deploy workflows, or branch rules | [Deployments](docs/standards/deployments.md) |
| When a change ships where, release cadence, versioning, tags, or rollback | [Releases](docs/standards/releases.md) |
| Web manifest, installability, or service worker | [PWA](docs/standards/pwa.md) |
| Application CLI or browser login for it | [App CLI](docs/standards/app-cli.md) |
| MCP server or tools | [MCP](docs/standards/mcp.md) |
| Documentation or instruction changes | [Documentation](docs/standards/documentation.md) |
| Loading an external skill (Expo, Vercel React Native, better-*) | [Specialist skills](docs/standards/specialist-skills.md) |

### Working with standards

- **Conform:** follow standards as written. Rules are required unless marked **Default**. Installed copies are never edited in the project.
- **Improve:** when a standard is wrong, unclear, or missing a rule other projects would share, propose the change upstream with the `developer-tools` skill: a pull request when concrete, an issue when not.
- **Differ:** when this project needs something else, discuss it with the user first; never deviate silently. Record the agreed exception below: rule, scope, replacement, reason.

Project decisions below select implementations and explain deviations from shared defaults.
<!-- appelent-standards:end -->

## Workspaces

| Path | Owns |
| --- | --- |
| `src/` | TanStack Start web app (SSR, Cloudflare Worker); file routes in `src/routes/`, in-app links in `src/lib/links.ts` |
| `convex/` | Shared backend; schema in `convex/schema.ts`, helpers in `convex/lib/`, seed fixtures in `convex/lib/seed/` |
| `apps/mobile/` | Expo app; read [mobile standards](apps/mobile/CODING_STANDARDS.md) before native changes |
| `apps/tv/` | Apple TV Expo app on `react-native-tvos`; read [its README](apps/tv/README.md) before adding a dependency ([ADR-0052](docs/adr/0052-gather-tv-is-its-own-app-on-the-phones-app-store-record.md)) |
| `packages/core/` | `@gather/core`: dependency-free domain code, Module metadata, message trees, photo presets ([ADR-0016](docs/adr/0016-shared-code-crosses-as-a-package-with-no-dependencies.md)) |

One Vitest run covers these, plus the repo scripts (`vitest.config.ts`
projects `web`, `convex`, `core`, `mobile`, `tv`, `scripts`; `tv` covers
`apps/tv/src`, which runs in Node without the TV); root `pnpm typecheck` covers everything but `docs/standards`, and checks Convex code again with `convex/tsconfig.json`, as the deploy does.
Run the [project checks](docs/runbooks/verification.md) for every affected target.

## Domain documentation

[GLOSSARY.md](GLOSSARY.md) is the glossary for web, mobile and core: use its terms
in code, hypotheses and issue titles, and record newly resolved terms there. A
rule about behavior goes in a `docs/contracts/` contract, not the glossary.
Read the ADRs in `docs/adr/` for the affected boundary and name any conflict
with an accepted ADR before reopening it.

## Local bindings and exceptions

Gather selects Convex, Clerk, English/Dutch localization, Cloudflare Workers
and EAS. These bindings deviate from or narrow the shared guidance:

| Capability | Binding |
| --- | --- |
| Auth | Web: the sign-in, sign-up and forgot-password forms, profile panel, appearance settings, header user menu and theme sync are app-owned in `src/lib/auth/`, copied from the [auth web examples](docs/standards/auth/examples/web/index.ts). Their copy is still the English it was copied with, except `AppearanceSettings`, which reads the message tree; translating the rest is open. The app owns `src/integrations/clerk/provider.tsx` (plain `ClerkProvider`, `signInUrl`/`signUpUrl` pointed at gather's routes) and the Clerk↔Convex JWT bridge in `src/integrations/convex/provider.tsx`; Convex validates with `CLERK_JWT_ISSUER_DOMAIN`. Web `@clerk/react` and mobile `@clerk/expo` are both Clerk Core 3 ([ADR-0038](docs/adr/0038-both-clients-speak-clerk-core-3.md)). |
| Localization | See [Localization](#localization). |
| App links | iOS only, one claimed path: `/join?code=…`, the Group invite ([ADR-0042](docs/adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md)). Config: `apps/mobile/src/lib/app-links.ts`; test: `scripts/app-links.test.ts`. The join form lives on Groups and in the no-Group state, so the code reaches it through `apps/mobile/src/group/inviteLink.ts`, and on the web through `src/lib/pendingInvite.ts`. The web copies a link to its own origin, so a link from dev, a preview or staging stays there; the phone always shares the production one. |
| Migrations | Deploys run the `runAll` series of `convex/migrations.ts` through `scripts/run-migrations.sh` on shared dev and production ([Convex migrations](docs/standards/convex.md#migrations), [deploy](docs/runbooks/deploy.md#migrations-run-after-the-backend-deploy)). Staging shares production and skips the step. |
| Environments | `pnpm env:*` runs the vendored `scripts/env.mjs` against the data-only `env.manifest.ts`, with the shared routing and no overrides. `staging` has no Convex deployment (it is a frontend on production, [ADR-0039](docs/adr/0039-staging-is-a-frontend-on-the-production-backend.md)) and its Worker takes the standard name `gather-staging`. Infisical tiers follow lifetime: web PR previews read Infisical `staging` and so the Clerk development instance, while staging web (on `gather-stg.appelent.nl`), the installed preview app (EAS `preview`, written from `staging`) and production read Infisical `prod` and the production instance. Facts and hazards: [environment](docs/runbooks/environment.md). |
| `appelent.json` | The config the vendored scripts read: `envManifest` and the `workspace` policy. Do not run the retired `/appelent` plugin commands, which regenerate superseded instruction blocks. |
| Worktrees | `t3.json` runs `node scripts/workspace.mjs prepare --editor t3` on worktree creation, which writes `.env.local`, `.dev.vars` and `apps/mobile/.env.local` from Infisical `dev` (`backend.mode: "none"`, so every worktree shares the dev Convex deployment). |
| Test login | **Exception** to the auth standard's `+clerk_test` email-code test login: the shared test user (`PREVIEW_TEST_USER` in `convex/seed.ts`) signs in with a password, so `src/lib/auth/TestLoginButton.tsx` keeps the password flow and shows only when the Clerk key is `pk_test_…` and both `VITE_TEST_USER_*` are set. The phone's equivalent is `EXPO_PUBLIC_TEST_USER_*`, local only. These values are inlined into bundles, so the account must live on the Clerk *test* instance and is never set for production. |
| Convex query caching | Mobile: `last-known` (Layers 1 and 2), adopted for APP-143 under [convex-query-caching](docs/standards/convex-query-caching.md) 1.4.0 and [auth](docs/standards/auth.md) 3.2.0. Both copies came by hand from developer-home `e38307e`: `scripts/sync-devtools.mjs` reads developer-tools, which still ships 1.3.0 and 3.1.0, so `--check` reports these two files as local drift until it catches up. Layer 1: 5 min expiration, 20 idle entries, in `apps/mobile/src/convex/queries.ts` (hooks, bounds, allowlists) and `QueryCacheProvider.tsx` (mounted by `ConvexSessionGate`, keyed by account; it also writes the confirmed-account marker and prunes other accounts and bundles). Layer 2: `apps/mobile/src/convex/lastKnown.ts` on `expo-sqlite/kv-store`, values up to 100,000 characters, at most 50 entries, bundle version = runtime fingerprint + OTA update id. Persisted: Loyalty cards only, `loyaltyCards:list`, trimmed to what the card screen draws (id, store name, catalog key, colour, number, barcode format, holder; no photos, note or usage). Offline-readable: Loyalty cards, and Groceries as the one exception that also writes ([ADR-0057](docs/adr/0057-groceries-work-offline-on-the-phone.md)): durable entries (`qc|d|<account>|`, up to 500,000 characters, never evicted, kept across bundles, deleted with the rest on confirmed sign-out or another confirmed account) hold every local grocery list of the Current Group and the Grocery outbox, written by `features/grocery-offline/`; the outbox replays through `groceryChanges.apply`. The auth gate's offline fallback (`app/_layout.tsx`, mode `unavailable`) draws the Loyalty cards with `features/loyalty-cards/offline/`, display only and with no Convex calls, and the grocery lists with `features/grocery-offline/fallback/`, whose changes go into the outbox (also when the session gate closes after the connection took the session, `use-session-lost-groceries.tsx`), when Clerk restored the session locally (`__experimental_resourceCache`) and its account is the one Convex last confirmed here; confirmed sign-out deletes the copy and the marker. Deliberate deviation from the standard's `last-known` starter: its `QueryCacheProvider` mounts above the auth gate and prunes at startup; Gather's stays inside `ConvexSessionGate` and prunes when Convex confirms the account, because the offline fallback reads the copy itself and needs nothing from the provider while the gate is closed. A Group switch releases nothing: Group reads name their Group in their arguments ([ADR-0031](docs/adr/0031-the-current-group-is-ambient-on-web-and-mobile.md)). `convex-helpers` is unpatched, because the starter's lifecycle adapter disposes the registry itself; `QueryCacheProvider.test.tsx` runs that adapter against the real helper, so a helper bump that changes the registry fails CI. `EXPO_PUBLIC_DEBUG_QUERIES=1` logs wire subscriptions in development. Evidence: [record](docs/records/2026-10-18-mobile-query-retention.md). Web: not adopted. |
| Observability | Web: `@sentry/react` in the browser and `@sentry/cloudflare` in the Worker (`src/server.ts`). Phone: `@sentry/react-native`, errors only, in `apps/mobile/src/observability/`. All three share the scrubber in `packages/core/src/sentryPrivacy.ts`. The incident inbox forwards production Convex failures. Facts: [Sentry runbook](docs/runbooks/sentry.md). |
| PWA | `scripts/generate-sw.mjs` (Workbox) runs after every `vite build`; it predates the [PWA](docs/standards/pwa.md) template. |
| Mobile tests | **Exception** to Jest with jest-expo in [mobile baseline](docs/standards/mobile-baseline.md) and the `Mobile Jest` CI step in [baseline](docs/standards/baseline.md): phone unit tests run in the root Vitest `mobile` project. One runner, config and setup covers web, Convex, core and the phone, and the phone's tests already pass under it; a second runner would add config without adding coverage. |
| MCP | **Exception** to the [MCP](docs/standards/mcp.md) standard's Cloudflare Agents SDK default: `/mcp` is a TanStack Start route over the MCP SDK 2.x stateless transport (2025 clients) and `createMcpHandler` (2026-07-28 clients, skills and elicitation), with Clerk OAuth and a Convex connected-app gate, copied from Foundry ([MCP runbook](docs/runbooks/mcp.md), [ADR-0046](docs/adr/0046-agents-connect-through-clerk-oauth-and-name-the-group.md)). Resolve identity through `convex/lib/sharing.ts`, never `ctx.auth.getUserIdentity()`, so the gate applies. |
| Documentation | **Exception** to "one-off work is an issue and its PR" in [documentation](docs/standards/documentation.md): an unfinished data migration keeps a document in `docs/migrations/` until it has run everywhere, because code comments and the [one-shot code](#one-shot-code) rule point at it as the retirement ledger. A finished one becomes a `docs/records/` record when something cites it and is deleted otherwise. |
| Agent workflow | `.claude/skills/verify` is the one project skill (route→Module map). Shared procedures are global skills (`upgrade-dependencies` and `review-app` from the toolkit, `babysit-pr` on Eric's Mac), never copied into `.claude/commands/`. A fix that is not gather-specific goes back to developer-tools. |
| Formatting | **Exception** to the [baseline](docs/standards/baseline.md) Biome fragment's tabs and double quotes: `biome.json` keeps 2-space indents, single quotes and semicolons as needed, everywhere in the repository. Gather was written in this style; switching rewrites every file and its blame for no behavior change. The fragment's mobile rules are adopted under Gather's names (`Notice`, `src/convex/queries.ts`). Toolkit-owned and verbatim-copied scripts (`scripts/check-mobile-structure.mjs`, `scripts/env.mjs`, …) keep the toolkit's style and are excluded from Biome. |
| Linting | Biome is the only linter, phone included (`biome.json`). The phone's ESLint (`eslint-config-expo`) was removed: CI never ran it, and beyond Biome it reported only React Compiler readiness rules, which do not apply while the compiler is off. Turning the compiler on is when to add them back. The root `linter.enabled` is `false`; the `apps/mobile/**` overrides turn it on, so the phone's import rules run: Convex functions and ids come through `apps/mobile/src/convex/api.ts` ([repo layout](docs/standards/repo-layout.md)), and Convex hooks through `src/convex/queries.ts`. |
| Pre-commit hook | `lefthook.yml` runs `biome check --staged` before a commit, from the [baseline](docs/standards/baseline.md) template; the root `lefthook` dev dependency installs it on `pnpm install`. Skip one commit with `git commit --no-verify` or `LEFTHOOK=0`. |
| React version | Web, phone and TV pin the same exact `react` and `react-dom` (19.3.0, the version Expo SDK 58 bundles), so the workspace holds one React. Bump them together with the Expo SDK. |
| Dependency updates | `.github/dependabot.yml`: cooldown 3 days, the same as `minimumReleaseAge`; besides the Expo, React Native and React family it ignores `@sentry/react-native` (excluded from `expo install`). Alerts and security updates are on. |
| Package manager and CI | `pnpm-workspace.yaml` follows the [baseline template](docs/standards/baseline/templates/pnpm-workspace.yaml) except `verifyDepsBeforeRun: false`, whose reason and retirement condition are in that file. `ci.yml` runs the template's steps, except: no `push` trigger (`deploy.yml` calls it through `workflow_call` before deploying `main`), no separate core typecheck (the root `tsc` covers `packages/core`), no mobile Jest step (see Mobile tests), and the check, typecheck (root, Convex, mobile and TV) and Vitest steps run as one `pnpm verify` step, so CI runs the local gate ([verification](docs/runbooks/verification.md)). `pnpm check` runs Biome and `scripts/check-mobile-structure.mjs`. `breaking.yml` is the template unchanged: an advisory comment, not a required check ([what it does not see](docs/runbooks/verification.md)). |
| Deploys | `deploy.yml` follows [deployments](docs/standards/deployments.md), except that staging deploys no backend ([ADR-0039](docs/adr/0039-staging-is-a-frontend-on-the-production-backend.md)): staging has no `CONVEX_DEPLOY_KEY`, the job withholds that secret outside production, and only production runs `convex deploy` and the Catalog seed. Its `checks` job calls `ci.yml`. `deploy:dev` (the manual `gather-dev` Worker) builds from local values, because there is no `dev` environment. |

### Deferred toolkit adoption

Synced 2026-12-16 (developer-home `502a914`). Not yet adopted:

- **Convex migrations 3.0:** two hand steps remain (APP-1744). `migratePantryToStaples` waits until the production OTA without the Pantry screen has reached every installed build, since a completed migration never runs again; `backfill-apple-links` needs the production Clerk key (the standard's exception). Both are in [active migrations](docs/migrations/README.md).
- **Convex backend** ([convex](docs/standards/convex.md)): auth goes through `requireCurrentUser` and `requireIdentity` (`convex/lib/sharing.ts`) and access to a row through `requireInGroup` (`convex/lib/groupAccess.ts`), but most user-facing failures still throw English strings (`new ConvexError('Recipe not found')`), not keyed codes. Calendar, tasting and Group access refusals (`groups:*`, APP-429) are keyed, through `@gather/core/refusals`; adopt per function when touched. Clients read them through `errorMessage(caught, fallback, refusals?)` (`src/lib/errorMessage.ts`), not the standard's `errorMessage(messages, caught, fallback)`: a keyed refusal reads from `refusals`, a `ConvexError` shows its sentence, and any other `Error` shows its own message, so until every refusal is keyed, unknown server text can reach the UI. Few public functions declare `returns` yet; one gets a validator when its return value changes. The standard's first step, finding public functions with no auth check, is worth its own issue.
- **Deployments defaults:** no `main` ruleset yet.
- **Mobile distribution and baseline 2.4:** no `APP_VARIANT` side-by-side installs (`app.json` is static), no restart prompt for a downloaded update, and no CI publish after the backend deploys. `apps/mobile/scripts/publish-update.mjs` stays in place of the toolkit wrapper. The runtime-diff workflow is adopted as `.github/workflows/mobile-runtime.yml` with `apps/mobile/scripts/fingerprint.mjs` (one fingerprint per platform, since there is no `APP_VARIANT`). The fingerprint config is adopted (`apps/mobile/fingerprint.config.js`, APP-654, which needed a rebuild anyway) with one addition: `targets/` is a source, so a Swift-only edit to the watch app or the widget changes the runtime. Opt-in CI builds are not added.

### Localization

Binds [i18n](docs/standards/i18n.md). `src/lib/i18n/runtime/` is the engine —
the provider and Clerk language sync copied from the
[i18n examples](docs/standards/i18n/examples/index.tsx), with the pure helpers
taken from `@gather/core/i18n`; `src/lib/i18n/` holds the web wiring and the
`renderWithI18n` test helper (`useI18n` throws outside `LocaleProvider`); the
language controls are the account menu's language item (`AccountMenu`) and `LanguageSettings` (`/settings`).
The English and Dutch trees live in `packages/core/src/messages/`; English is
the source and `nl` `satisfies` it, so a missing key fails `pnpm typecheck` and
`packages/core/src/__tests__/core.test.ts` catches empty strings and drifted
`{placeholder}` tokens. The phone composes those trees with its own words in
`apps/mobile/src/i18n/messages/`. The UI is fully translated in both apps: every
new user-visible string goes in both locales. The chrome-vs-content boundary
and the Dutch glossary are [ADR-0011](docs/adr/0011-the-ui-is-english-at-the-source-and-translations-are-typed-dictionaries.md).

The [i18n](docs/standards/i18n.md) rules on backend and data-file text,
validators and effects apply as written. Gather's schema unions are `ModuleId`,
`NutrientKey` and `BabyEventType`: add both locales' entries in the
same change as a new member. Pure modules that take messages as a trailing
parameter include `navItems`, `getRouteContext`, `formatActivityTime`,
`formatAge` and `summarizeBabyEvent`.

### One-shot code

Binds [one-shot code](docs/standards/general-coding.md#one-shot-code). A
migration's retirement record is its entry in `docs/migrations/`; the active
list, commands and retirement conditions are in
[`docs/migrations/README.md`](docs/migrations/README.md).
