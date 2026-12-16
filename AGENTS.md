# AGENTS.md

<!-- appelent-guidelines:start -->
Before implementing or reviewing code, read CODING_STANDARDS.md.
For UI work, also read DESIGN_SYSTEM.md. Follow their task-specific links.
<!-- appelent-guidelines:end -->

Gather is a household app (web, Convex, Expo phone app, shared `packages/core`). pnpm, always.

Before the task, read the matching project doc:

| When you are… | Read |
| --- | --- |
| Adding a Module, a nested web route, a Convex table with `groupId`, a `_storage` column, a photo size, or a message key | [Add a Module](docs/runbooks/add-a-module.md) — every registry it must reach |
| Deciding which platform a feature ships on, or adding, moving or removing a web or phone route | [ADR-0042](docs/adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md), [ADR-0047](docs/adr/0047-six-modules-ship-on-the-web-and-the-phone-still-leads.md) for tasks, notes, calendar, groceries, meal planner and shared costs, and its entry in `packages/core/src/features.ts` |
| Changing who owns, sees, or may write Group content, a refusal, or how the Current Group is chosen | [Ownership and access](docs/contracts/ownership-and-access.md) |
| Changing the MCP server, its tools, OAuth scopes, or how a connected app is gated in Convex | [MCP](docs/runbooks/mcp.md), [ADR-0046](docs/adr/0046-agents-connect-through-clerk-oauth-and-name-the-group.md) |
| Changing seeds, the Catalog, or the Sample household | [Seed data](docs/contracts/seed-data.md) |
| Storing, replacing, or deleting a photo or file | [Stored files](docs/contracts/stored-files.md) |
| Deleting a Group, an account, or rows a Group owns | [Account deletion](docs/contracts/account-deletion.md) |
| Adding a Convex table, or changing what "Export your data" contains | [Data export](docs/contracts/data-export.md) |
| Changing what a paired Apple Watch may call, its key, or the `/watch/v1` routes | [Watch API](docs/contracts/watch-api.md) |
| Touching the share sheet, a Drop, or `expo-share-intent` | [Drop](docs/contracts/drop.md) |
| Changing what completing a task with subtasks does, when "Complete all" is asked, or how a linked Todoist task is deleted | [Tasks](docs/contracts/tasks.md) |
| Writing user-visible text, in either app | [Localization binding](CODING_STANDARDS.md#localization) |
| Adding web navigation, breadcrumbs, or back links | [Navigation](docs/contracts/navigation.md) |
| Writing, running, or retiring a migration, backfill, or compatibility shim | [Active migrations and their commands](docs/migrations/README.md), [one-shot code rule](CODING_STANDARDS.md#one-shot-code) |
| Running checks or verifying a web change | [Verification](docs/runbooks/verification.md) |
| Building, running, or verifying the phone app | [Mobile verification](docs/runbooks/mobile-verification.md) |
| Publishing an over-the-air update or a store build | [Mobile releases](docs/runbooks/mobile-releases.md) |
| Adding or changing an environment variable or secret | [Environment](docs/runbooks/environment.md) |
| Deploying, or changing the deploy or preview workflows | [Deploy](docs/runbooks/deploy.md), [Previews](docs/runbooks/previews.md) |
| Changing error reporting (web or phone), the privacy scrubber, source maps, or the `*_SENTRY_*` variables | [Sentry](docs/runbooks/sentry.md) |
| Upgrading dependencies | The `upgrade-dependencies` skill; never weaken or skip a test to make an upgrade pass — stop and report |
| Watching a pull request through CI and review | The `babysit-pr` skill |
| Reviewing the running app, alone or in a session the owner drives | The `review-app` skill, with [Verification](docs/runbooks/verification.md) for how to run it |

`upgrade-dependencies` and `review-app` are toolkit skills from developer-home
[`toolkit/skills/`](https://github.com/AppElent/developer-home/tree/main/toolkit/skills), installed
globally with `npx skills add`. `babysit-pr` is not in the toolkit and is installed
only on Eric's Mac.

Domain terms: [GLOSSARY.md](GLOSSARY.md). Decisions: [ADR index](docs/README.md#decisions).
Adding, moving, or finding docs: [docs map](docs/README.md).
Engineering skills read [docs/agents/](docs/agents/issue-tracker.md).

## Factory workflow

Follow the [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) at `~/Developer/developer-home/RUNBOOK.md` for ownership, delivery, review and approvals.

Linear team `APP`, `app:gather`. Use `<type>/app-123-short-slug`. Link the issue in the PR, explain the risk and match the `blast-radius:*` label. Attach UI evidence when relevant. Never read production secrets, run direct production deploys from the Mac, or approve manual production releases. Bounded, reviewed PR merges to `main` through CI follow `RUNBOOK.md`.
