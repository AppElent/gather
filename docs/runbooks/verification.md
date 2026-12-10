---
type: runbook
description: Read when running gather's checks, starting the web app, running it on a local Convex backend in a worktree, or verifying a web change.
version: 2.2.0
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

1. `pnpm check`: `biome check`, `scripts/check-mobile-structure.mjs`, and `scripts/check-convex-api.mjs` (fails when `convex/_generated/api.d.ts` misses a module or lists a removed one; regenerate with `convex dev --once` and commit it).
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
projects; `scripts` holds the feature-manifest route-drift check.
CI (`.github/workflows/ci.yml`) runs `env:check`,
`node scripts/check-project.mjs --strict`, `pnpm verify` and `pnpm build` on
pull requests only; `main` is gated by the same suite in `deploy.yml`'s
`checks` job.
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
   folder there; without that link the first start fails with `EXDEV`.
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

### When a runtime pass is needed

Documentation-only changes need the checks and a link check, not a runtime pass.
