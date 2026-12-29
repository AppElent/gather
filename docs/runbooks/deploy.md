---
type: runbook
description: Read when deploying gather, changing deploy.yml or the deploy scripts, or adding reference data a deploy must seed.
version: 6.2.1
---

# Deploy

The [Deploy trigger](../../.github/workflows/deploy.yml) excludes pushes confined to designs, documentation and root Markdown. PR checks still run. See the [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) for merge authority.

Each shipping merge deploys staging, then production, then publishes the preview app
update, in one run ([ADR-0044](../adr/0044-every-merge-ships-and-the-app-updates-daily.md)).
Staging is a frontend on the production Convex deployment, so only the
production job changes the backend ([ADR-0039](../adr/0039-staging-is-a-frontend-on-the-production-backend.md)).
Commands for a deploy by
hand are in the [README](../../README.md#deploy-to-cloudflare-workers).

## Project facts

| Fact | Value |
| --- | --- |
| Workflow | `.github/workflows/deploy.yml`: shipping push to `main` → `checks` → `staging` → `production` → `mobile` (preview app update, [mobile releases](mobile-releases.md)). Each web target runs `deploy-web.yml`. **Run workflow** on `main` redeploys the same chain; from another ref it stops before production |
| Smoke check | After each Worker deploy: the custom domain (`gather-stg.appelent.nl`, `gather.appelent.nl`) answers, and `/version` reports the commit the job built |
| `/version` | `GET /version` on any Worker returns `app`, `version` (`apps/mobile/app.json`), `commit`, `environment`, `deployedAt`, `release` (`src/lib/release/version.ts`, values inlined by `vite.config.ts`) |
| Workers (`wrangler.jsonc`) | `gather` (production), `gather-staging` (Wrangler env `staging`, `gather-stg.appelent.nl`), `gather-dev` (manual `deploy:dev` only), `gather-pr-<N>` (Wrangler env `pr`, [previews](previews.md)) |
| Credentials | GitHub Environments `staging` and `production`, written by `pnpm env:apply <environment> --only github`; which names exist where is declared in `env.manifest.ts` and checked by the workflow's `Check environment` step before anything ships. Secrets are read from `secrets.`, public values (including `CLOUDFLARE_ACCOUNT_ID`) from `vars.` |
| Build | Both targets run `pnpm build`; they differ only in environment values and `CLOUDFLARE_ENV` (`staging`, or empty for production), which the Cloudflare Vite plugin reads at build time to pick the Worker. `wrangler deploy --env` is ignored after such a build, so the `Guard Worker name` step compares `dist/server/wrangler.json` with `EXPECTED_WORKER` before deploying |
| By hand | `pnpm deploy:staging` / `pnpm deploy:production` skip migrations and run the other steps through `env.mjs exec <environment> --only github`, with the GitHub Environment's values read from Infisical, so neither needs `wrangler login`. `exec` sets every `.env.local` name it does not supply to `""`, which the app reads as off, so Vite cannot fill a missing `VITE_*` from `.env.local` |
| Checks | The `checks` job calls `ci.yml` (`workflow_call`), the same suite as pull requests; it gets no secrets, so its build uploads no source maps |
| Dev | Local: `pnpm dev:watch` against the shared dev deployment `basic-ibex-235`, which CI keeps on `main` ([Shared dev deployment](#shared-dev-deployment)) |

## Re-runs and rollback

"Re-run jobs" on a Deploy run keeps that run's commit. The first step of each
web target, `Guard stale re-run`, fails a re-run (attempt 2 or later) when a newer
commit on `main` has its own push run of `deploy.yml`, or when GitHub lists no
such push runs or cannot list them, before anything is checked out or deployed.
Re-run the newest run instead, or use **Run workflow** on `main`.
A re-run of the newest run passes, also after commits that only touched
`paths-ignore`, which start no run. `Guard against rollback` stays as a second
check: it compares the target's `/version` with this commit, which also catches a
local `deploy:<environment>` from a branch.

A re-run that fails at the guard still took its place in the `deploy` queue,
and may have replaced a newer run that was waiting there. Check that the
newest run deployed; if it was cancelled, re-run it.

Never re-run a Deploy run from before the guard shipped (APP-1852): it has no
stale re-run guard, so it can still deploy its older commit wherever
`Guard against rollback` cannot read the target's `/version`. To roll back,
revert on `main`.

## Shared dev deployment

Every worktree's `.env.local` names one dev Convex deployment,
`basic-ibex-235` (`ENV_CONFIG.convex.deployments.dev`). CI keeps it on `main`
([deployments](../standards/deployments.md), APP-1126):
`.github/workflows/convex-dev.yml` runs `convex deploy` with a **dev** deploy
key after every merge to `main` that changes `convex/`, `convex.json`,
`packages/core/` or the lockfile. It is its own workflow with its own
`deploy-dev` queue, so it never blocks, delays or cancels `deploy.yml`, and a
failed dev push leaves staging and production untouched. The run summary lists
the functions now on dev. It pushes functions only, no Catalog seeds
(`pnpm seed` runs them by hand).

| Fact | Value |
| --- | --- |
| Key | Convex dashboard → dev deployment `basic-ibex-235` → Settings → Generate Development Deploy Key, stored in Infisical `dev` as `convex-deploy-key`. It lands only on the `dev` GitHub Environment, never in `.env.local`, where it would make the local Convex guard deny every command |
| Environment | GitHub Environment `dev`, with `main` as its only deployment branch: `gh api -X PUT repos/AppElent/gather/environments/dev -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'`, then `gh api -X POST repos/AppElent/gather/environments/dev/deployment-branch-policies -f name=main`. `pnpm env:plan dev`, then `pnpm env:apply dev --only github` writes the key |
| Rerun | **Actions → Convex dev → Run workflow** on `main`. From another branch it fails at `Guard ref`; without a `dev:` key in the Environment it fails at `Check dev key` |
| Fallback | Only when a run failed or never ran: from a checkout at `origin/main` with the dev env files, `CONVEX_AGENT_MODE=anonymous npx convex dev --once` pushes `main` to dev by hand. A failed run can mean a branch left data on dev that `main`'s schema rejects; fix that data or that branch, not `main` |

## Migrations run after the backend deploy

Both Convex dev and the production job run `scripts/run-migrations.sh` after
`convex deploy`. Production waits for it before the Catalog seeds and Worker
deploy. Staging shares production's backend and skips this step.

The script starts the internal `migrations:runAll` series and polls
`migrations:status` for up to six minutes, including startup. The Migrations table in
the run summary shows each migration's state and processed count. If a batch fails,
is canceled or times out, the old Worker keeps serving against the new
backend. Fix the cause and run the workflow again for the newest commit on main. The component
resumes from its cursor and skips completed migrations.

Once the series is complete the step adds the counts `migrations:report`
answers, such as the saved splits that never added up, as a second table:
counts and ids only, read straight after the migrations. The job log prints
the same table, since the GitHub API serves logs but not run summaries. A failed report
only warns; run the workflow again for the newest commit on main to publish
it. A report that fails again reads too much for one query: narrow it in
`convex/migrations.ts`.

With nothing in the series the step says so in the summary and starts nothing.

Rerunning cannot repair rows a completed migration left wrong: the component
skips names it has completed. Fix the cause, append a newly named idempotent
repair migration to the series and deploy it through the same workflow.

The manual `pnpm deploy:production` command skips migrations. Use the Deploy
workflow on main for any release that needs a backfill.

## Seeding is a deploy step

Convex has no post-deploy hook outside previews, so the Catalog seed is a
separate step after `convex deploy` and before the Worker flips — the only
deterministic place for it. `pnpm deploy:dev` / `deploy:production` and `pnpm seed`
run `seed:seedTastingCatalog` and `seed:seedRetailerCatalog`, as do the seed
steps in `deploy-web.yml`, which run on production only. Reference data a new Module needs gets its own seed step here and
in the scripts ([seed data](../contracts/seed-data.md)).

## Verify

- The workflow run is green: staging, production and their smoke checks.
- After a backend merge, the `Convex dev` run is green and its summary lists
  the newest function on `main`.
- `curl https://gather.appelent.nl/version` reports the commit at `main`.
- `pnpm exec convex run seed:seedTastingCatalog --prod` and
  `seed:seedRetailerCatalog --prod` are idempotent: rerunning either reports
  no inserts or retirements, and a rerun of `seed:seedRetailerCatalog` also
  reports `updated: 0` (every row `unchanged`).
