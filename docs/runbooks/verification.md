---
type: runbook
description: Read when running gather's checks, starting the web app, running it on a local Convex backend in a worktree, or verifying a web change.
version: 2.2.1
---

# Verify gather

Binds the shared [verification](../standards/verification.md) standard. The
`verify` skill's route→Module map is in [`.claude/skills/verify`](../../.claude/skills/verify/SKILL.md);
phone changes continue in [mobile verification](mobile-verification.md).

## Checks

From the repository root, run the local gate:

```sh
pnpm verify
```

`pnpm verify` runs, in order and stopping at the first failure:

1. `pnpm check`: `biome check`, `scripts/check-mobile-structure.mjs`, and `docs/standards/convex/check-convex-api.mjs` (fails when `convex/_generated/api.d.ts` misses a module or lists a removed one; regenerate with `convex dev --once` and commit it).
2. `pnpm typecheck`: the root `tsc` run (web, Convex, core), then
   `convex/tsconfig.json`, the config `convex deploy` typechecks with (ES2021 `lib`).
3. `pnpm --filter @gather/mobile typecheck`: the phone app's own `tsconfig`,
   which the root run does not use.
4. `pnpm --filter @gather/tv typecheck`: the same for the Apple TV app.
5. `pnpm test`.

It does not build. Always run `pnpm build` after `pnpm verify`, as CI's
`check` job does. To match CI fully, run the same sequence:

```sh
pnpm run env:check
node scripts/check-project.mjs --strict
pnpm verify
pnpm build
```

`pnpm test` runs the `web`, `convex`, `core`, `mobile`, `tv` and `scripts` Vitest
projects; `scripts` holds the feature-manifest route-drift check and exports the
Apple TV bundle to check which React Native is in it.
CI (`.github/workflows/ci.yml`) runs `env:check`,
`node scripts/check-project.mjs --strict`, `pnpm verify` and `pnpm build` on
pull requests only; `main` is gated by the same suite in `deploy.yml`'s
`checks` job.
`.github/workflows/breaking.yml` adds one advisory comment per pull request: does
it break the schema, the Convex functions, the MCP tools, required environment
variables or the installed phone builds? It is not a required check, and
[a pass is not approval](../standards/baseline.md#compatibility-evidence). It does not see:

- the Apple TV app (`apps/tv`), which has its own runtime;
- HTTP routes, such as the Apple Watch's [`/watch/v1`](../contracts/watch-api.md);
- argument types, return values, behavior and auth.

Forks and Dependabot pull requests get no comment. A pull request that changes the
checker, its workflow or `apps/mobile/scripts/fingerprint.mjs` reads `unknown`.
The comment names the head and base it compared. If main moved during the run it
reads `unknown`: re-run the latest run that was not skipped.

Toolkit-owned `scripts/` files and `docs/standards/` are excluded from Biome
and `tsc`. When a gate is already red on `main`, compare against the base
commit and report the pre-existing failures with evidence.

## Web runtime

`pnpm dev:watch` runs Vite with continuous Convex sync; `pnpm dev:all` pushes
once. Confirm which Convex deployment `.env.local` points at before runtime
writes: the worktree hook and `pnpm env:apply local` name the dev deployment from
Infisical `dev` there, which every worktree shares. An agent uses
[a local backend](#a-local-backend-in-a-worktree) instead. Test
login needs a `pk_test_…` Clerk key and `VITE_TEST_USER_*` (local only);
Settings → Sample data (dev, and previews while `enable-sample-data` is `true` in
Infisical `staging`) loads the Sample household around the signed-in account.

Light and dark screenshots: after sign-in, the theme the account saved
(Settings → Appearance, kept in Clerk `unsafeMetadata.theme`) wins over the
browser's colour scheme (`src/lib/auth/ThemeSync.tsx`). The test account is
shared, so leave its Appearance on **Auto**; then the browser decides, and one
session gives both: T3's `preview_set_appearance`, Playwright's
`colorScheme: 'dark'`, or Chrome DevTools → Rendering → `prefers-color-scheme`.
If the pages stay light, the account was left on Light: choose Auto in
Settings → Appearance. Choosing Dark there changes it for every agent, so put
it back to Auto afterwards.

### A local backend in a worktree

Runs the web app on an anonymous Convex backend of the worktree's own, without
touching shared dev. Type each command on its own: the
[Convex guard](../../.claude/hooks/convex-local-guard.mjs) asks for a prompt on
pipes, `&&`, quotes and other flags.

1. Prepare the worktree, with or without the files the worktree hook writes:

   ```sh
   pnpm local:prepare
   ```

   It fills `.env.local` from Infisical and removes every name that selects a
   cloud deployment. When the worktree is on another disk than the temporary
   folder (`~/Developer/.worktrees` is its own volume), it links `.convex` to a
   folder there; without that link the first start fails with `EXDEV`. It also
   moves a stopped backend off a port that something else took
   ([below](#when-another-worktree-has-the-port)).
2. Start the backend in the background and leave it running:

   ```sh
   CONVEX_AGENT_MODE=anonymous npx convex dev
   ```

   It serves `http://127.0.0.1:3210`, or the next free port, and writes that
   address to `.env.local`. On a new backend the first push stops because
   `CLERK_JWT_ISSUER_DOMAIN` is not set; step 3 fixes that.
3. Once step 2 printed its address, set the three variables. `env set` needs the
   running backend, and a backend keeps them. None is secret: the issuer is the
   Clerk development instance.

   ```sh
   CONVEX_AGENT_MODE=anonymous npx convex env set CLERK_JWT_ISSUER_DOMAIN https://calm-cricket-82.clerk.accounts.dev
   ```

   ```sh
   CONVEX_AGENT_MODE=anonymous npx convex env set MCP_RESOURCE_URLS none
   ```

   ```sh
   CONVEX_AGENT_MODE=anonymous npx convex env set ENABLE_SAMPLE_DATA true
   ```

   The running `convex dev` pushes again by itself and prints
   `Convex functions ready!`. Wait for that line.
4. Load the [Sample household](../contracts/seed-data.md) for the test user,
   with hourly energy. Run it again for a fresh one:

   ```sh
   pnpm local:seed
   ```

   It seeds only this worktree's own backend, and stops when another one or
   none answers on the address in `.env.local`.

5. Start the web app in the background, open the address it prints, and sign in
   with "Dev: log in as test user":

   ```sh
   pnpm dev
   ```

Stop both background commands when you are done. `pnpm env:apply local` puts the
shared dev deployment back in `.env.local`: stop the backend, then start again
at step 1. The Convex CLI regenerates `convex/_generated`; commit that only with
a change in `convex/`.

The phone app runs on this backend too, on the iOS simulator:
[the simulator app on a local backend](mobile-verification.md#the-simulator-app-on-a-local-backend).

#### When another worktree has the port

Every worktree's backend has the same name and takes the first free port, so
after a stop another worktree's backend can have your earlier one. `pnpm
local:seed` then says that the address "is not this worktree's backend", and
`convex dev` says "A local backend is still running on port …" or "Local
backend did not start on port …". Leave the other backend running:

1. Run `pnpm local:prepare`. It gives your backend two free ports and prints
   `Backend port: moved from … to …`. The data and the keys stay. Do not open
   `.convex/local/default/config.json` for this: it holds the admin key and the
   instance secret.
2. Start the backend again (step 2 above). It writes the new address to
   `.env.local` and keeps the variables of step 3.
3. Start `pnpm dev` again, and the phone app when you use it, with its
   `RUN_MOBILE_DEVICE` ([local backend on the phone](mobile-verification.md#the-simulator-app-on-a-local-backend));
   both still have the earlier address.

### When a runtime pass is needed

Documentation-only changes need the checks and a link check, not a runtime pass.
