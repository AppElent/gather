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
[`skills/`](https://github.com/AppElent/developer-home/tree/main/skills), installed
globally with `npx skills add`. `babysit-pr` is not in the toolkit and is installed
only on Eric's Mac; without it, follow the runbook's
[Review by risk tier](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#review-by-risk-tier).

Domain terms: [GLOSSARY.md](GLOSSARY.md). Decisions: [ADR index](docs/README.md#decisions).
Adding, moving, or finding docs: [docs map](docs/README.md).
Engineering skills read [docs/agents/](docs/agents/issue-tracker.md).

## Factory workflow

The [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) (on the Mac: `~/Developer/developer-home/RUNBOOK.md`) owns this process; where this section differs, the runbook wins.

Linear (workspace `appelent`, team AppElent, key `APP`, project Gather, label `app:gather`) is the source of truth; an issue has the app label and a blast radius. Track work there, never as GitHub Issues.

- Status is the only queue signal; no label says that an issue is ready. `Todo`: the issue has sharp, testable acceptance criteria and a blast radius, so an agent can pick it up. `Triage`: it still has to be sharpened. `Backlog`: parked, and only Eric promotes it. See the runbook's [Linear](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#linear) section.
- Waiting on Eric is an open Helm item or T3 question linked to the issue, never a status, a label or a question comment. The status stays where the work is.
- The moment you start a T3 thread for an issue, post a Linear comment `T3 thread: <title> (<thread id>), started by <hub, grok, or claude-code>` and move the issue to In Progress. Such a comment holds the issue while a thread it names is unsettled or has an open PR, while a workflow run it names is open, or when you cannot tell; do not start a second thread for it then. Once every thread it names is settled with no open PR, the issue is free. See the runbook's [Thread lock](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#thread-lock).

Work in a worktree from `origin/main` on a branch `<type>/app-123-short-slug` (type: feat, fix, refactor, chore, docs, or test). Put `Fixes APP-123` in the PR description. End in a PR with tests (and a PR preview where the repo has one).

Blast radius, which is also the review tier (`Risk: low|med|high` with one line why in the PR body, and `blast-radius:low|med|high` on the PR; when in doubt, pick the higher tier):
- low: copy, styling, small fixes, tests, refactors within one module, docs.
- med: new features (for example a game), UI flows, new dependencies, shared behaviour across several screens.
- high: Convex schema, data migrations, deleting data, auth, permissions, payments, production config, secrets, CI or deploy config, large dependency upgrades (an Expo SDK or a major framework version), and anything that can break the installed mobile apps or affect other users without a way back.

The Linear `Blast radius` label leads; the PR label and `Risk:` line mirror it, so a re-tier changes Linear first. `high` is the one risk reason for Eric's card; there is no `council` or `follow-up` label.

Review the PR in this same thread as the runbook's [Review by risk tier](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#review-by-risk-tier) says: `low` is green CI plus your self-check against the acceptance criteria; `med` and `high` get read-only reviewer subthreads, never separate review or council threads. The Codex GitHub review is advisory: address its comments, do not wait for it. Post the review on the PR, fix blockers, and end your final message with `Review verdict (<tier>): PROCEED` or `REVISE` with the open blockers, then a **Leftover work** heading listing everything found but left out of scope, without fixing it.

UI changes follow [general design](docs/standards/general-design.md): screenshots in the PR, and new screens or flows wait for Eric's approval before merge.

A coding agent merges only its own PR: on a `full send` brief's green path, or after Eric answered "Mergen" to its own merge question; it then runs the post-merge steps and settles its thread. Every other merge is the manager's, per the runbook. Never read or change production secrets, and never approve production deployments.
