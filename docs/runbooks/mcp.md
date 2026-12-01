---
type: runbook
description: Read when connecting to, operating, or changing the Gather MCP server.
version: 1.7.0
---

# Gather MCP

Gather serves a remote MCP server at `/mcp` from the same Worker as the web app.
A Member connects Claude, ChatGPT, or another MCP client and reads and writes
recipes, task lists, notes, and calendars in their Groups. The design is in
[ADR-0046](../adr/0046-agents-connect-through-clerk-oauth-and-name-the-group.md);
the code is copied from Foundry's (`AppElent/workouts`, `src/lib/mcp/`).

| Environment | Endpoint | Convex deployment | Clerk issuer |
| --- | --- | --- | --- |
| Production | `https://gather.appelent.nl/mcp` | production | production instance |
| Staging | `https://gather-stg.appelent.nl/mcp` | production (ADR-0039) | production instance |
| Dev Worker | `https://gather-dev.<account>.workers.dev/mcp` | dev | development instance |
| Local | `http://localhost:3000/mcp` | dev | development instance |

PR preview Workers have no MCP: their URLs change per PR.

## Connect

- **Claude.ai, Desktop, mobile:** Settings → Connectors → Add custom connector,
  paste the endpoint, then sign in to Gather.
- **Claude Code:** `claude mcp add --transport http gather https://gather.appelent.nl/mcp`,
  then run `/mcp` and choose Authenticate.
- **ChatGPT and others:** add the endpoint as a remote MCP server with OAuth.

The endpoint answers an unauthenticated request with `401` and
`WWW-Authenticate: Bearer resource_metadata=…`; the metadata names Clerk as the
authorization server, and the client registers (CIMD) and signs in with PKCE.

## How a request is authorized

1. The client sends `Authorization: Bearer <Clerk OAuth access token>`.
2. The Worker verifies the JWT against Clerk's JWKS: issuer (from
   `VITE_CLERK_PUBLISHABLE_KEY`), RS256, and `aud` exactly equal to this
   endpoint's URL.
3. The token's `scope` decides which tools exist: `gather:read` lists the read
   tools, `gather:write` lists all of them. A token with neither gets
   `403 insufficient_scope`.
4. Tools call Convex with the same token through a `customJwt` provider whose
   `applicationID` is the endpoint URL (`convex/auth.config.ts`), so the Clerk
   user is the caller and the usual Group checks apply.
5. Convex checks the scopes again (`convex/lib/connectedApps.ts`), because a
   client could call it directly: without `gather:write`, mutations and actions
   refuse an OAuth identity. Account deletion, Group deletion, role changes,
   leaving or joining a Group, and the invite code refuse every OAuth identity.
   Gather TV's identity (issuer the deployment itself, audience `gather-tv`)
   goes through the same gate and is always read-only
   ([ADR-0053](../adr/0053-the-tv-signs-in-with-the-phone-and-only-reads.md)).

Browser `Origin`s are limited to claude.ai, claude.com, chatgpt.com, the app's
own origin, and localhost against a local server. Server-side clients send none.

## Tools

Read (`gather:read`): `get_current_user`, `list_groups`, `list_recipes`,
`get_recipe`, `list_meal_plan`, `list_task_lists`, `list_tasks`, `list_notes`,
`list_calendars`, `list_events`, and the view tools `show_week_agenda`, `show_task_list`, and
`show_recipe` (see [Views](#views)).

Write (`gather:write`): `create_recipe`, `update_recipe` (both take a photo,
see [Files](#files)), `plan_meal`,
`create_task_list`,
`create_task`, `update_task`, `create_note`, `update_note`, `create_event`,
`update_event`.

Rules for every tool:

- Every Group-scoped tool takes a `groupId` from `list_groups`. A Group the
  caller is not in reads as `Group not found`, the same as a missing one.
  Only a client that can elicit may leave it out, and then the user picks it
  (see [Elicitation](#elicitation)).
- Create tools require an `idempotencyKey`. Convex stores it per person in
  `idempotencyKeys`; a retry with the same key returns the first row.
  `plan_meal` counts as a create: a retry with its key answers the first
  meal instead of finding the slot taken.
- `list_notes` answers one page, with `nextCursor` while there is more; pass it
  back as `cursor`. A page stops at a number of bytes too, so it can be short,
  or empty, with more after it. With a `query` it searches in Convex (`searchNotes`: whole
  words, the last one from its start) and answers the best matches and `total`;
  a query shorter than two characters is refused with a message, not answered
  with no notes.
- A note holds at most `NOTE_MAX_CHARS` (100,000) characters, title and body
  together; a write past it is refused as `notes:too-long` (APP-805).
  `create_note` and `update_note` advertise it as the body's `maxLength` but do
  not check it, so Convex stays the one that refuses (APP-827).
- `update_note` requires `baseUpdatedAt`: the note's `updatedAt` as the agent
  last read it from `list_notes`. When another Member saved since, or the
  person themself in the app (APP-996), nothing is written and the tool
  answers an error naming the newer version, so the agent reads it again
  before deciding (APP-994).
- There are no delete tools. People delete in the app. An `update_note` that leaves out a photo line deletes no photo (APP-349); the photo stays until its line is back or the note is destroyed.
- Recipes shared into a Group can be read there but changed only from their
  home Group. Task lists that live in Notion or Todoist are listed but their
  tasks are not readable here.
- Results are JSON in `structuredContent` and as text, without internal user
  ids, storage ids, or other Groups' ids. Errors show Gather's own refusals
  only; anything else becomes "The Gather tool failed." and goes to Sentry.

To add a tool, add it to a file in `src/lib/mcp/tools/` with `defineTool`, set
`access`, and add a case to `src/lib/mcp/handler.test.ts`. When a skill
describes the workflow the tool belongs to, change the skill in the same PR. A create tool needs
its Convex mutation to take `idempotencyKey` and insert through `createOnce`
(`convex/lib/idempotency.ts`).

## Protocol revisions

The endpoint runs MCP TypeScript SDK 2.x (`@modelcontextprotocol/server`). A
request with the 2026-07-28 per-request `_meta` envelope goes to the SDK's
`createMcpHandler` (strict, one JSON body per answer); any other request is a
2025-era one and gets the stateless JSON transport Gather has always served
(`src/lib/mcp/handler.ts`). Both build the same server from
`createGatherMcpServer`, so the tools, views and skills are the same.

## Skills

The server's `instructions` hold only what every request needs: what Gather
is, the Group rule, "IDs come from list tools", and confirm before writing.
Workflows and domain rules are [Agent Skills](https://agentskills.io/specification)
served through the Skills extension (`io.modelcontextprotocol/skills`): clients
list them with `skills/list` and read them as `skill://<name>/SKILL.md`, and load
one only when a request matches.

| Skill | Scope | What it covers |
| --- | --- | --- |
| `pick-the-group` | `gather:read` | Choosing the Group with `list_groups`, asking when it is unclear, "Group not found". |
| `household-calendar` | `gather:read` | "Today" from `get_current_user` and the Group's `timeZone`, date and time formats, `show_week_agenda` and `list_events`. |
| `plan-meals-for-a-week` | `gather:write` | `list_meal_plan`, `list_recipes`, proposing a plan, `plan_meal` with one meal per slot, `replace`, and idempotency keys. |
| `manage-tasks` | `gather:write` | Task lists, `create_task`, `update_task`, subtasks, assignees, repeating tasks, and idempotency keys. |

- Each skill is `src/lib/mcp/skills/<name>/SKILL.md`; Vite bundles the folder
  (`import.meta.glob`) because the Worker has no file system.
- `metadata.access` (`read` or `write`) decides who sees a skill. A read-only
  token lists, gets and reads only the read skills; the others answer
  `-32602`, as an unlisted tool does. A skill grants nothing: the tools and
  Convex still decide.
- Changing a skill: bump its `metadata.version`. The changed bytes change its
  published digest, so clients ask the user to approve the new version.
- A read skill names no write tool; `src/lib/mcp/skills.test.ts` checks that
  every tool a skill names exists and that its digests match the served bytes.

## Elicitation

Where the client declares form elicitation (2026-07-28 `clientCapabilities`,
`elicitation.form`), Gather asks the user instead of letting the agent guess:

- **Which Group.** For such a client `groupId` is optional on every Group
  tool. Left out, the tool answers `input_required` with a choice of the
  user's Groups by name; the client retries with the answer and the tool runs
  in that Group. A Group the user is not in is asked again.
- **Replacing a meal.** `plan_meal` with `replace: true` on a taken slot asks
  "Replace "Snert", the dinner planned on … in Home?" before writing. An empty
  slot is not asked about. When the Group was left out too, both are asked in
  one form. The answer is keyed to the meal shown, so if another Member
  plans a different meal into the slot before the retry, the user is asked
  again about that one.
- Declining or closing a question saves nothing and answers "Not saved: …"
  ("Nothing read: …" for a read), even if the slot has emptied since. The
  retry carries the same arguments and `idempotencyKey`; Gather keeps no
  state between the rounds.
- The request body is read once, capped at `MAX_REQUEST_BODY_BYTES` (a
  recipe photo in base64 plus 1 MiB, see [Files](#files)), to see the
  client's capabilities; a larger body gets `413`. The SDK is given the same
  bound.

A client without form elicitation, and every 2025-era client (the stateless
fallback has no stream to ask on), sees `groupId` required and `plan_meal`
writes on the first call: the agent asks in chat, as `instructions` and the
skills tell it to.

## Files

`create_recipe` and `update_recipe` take a recipe photo as a `photo` argument
through the files extension (`io.modelcontextprotocol/files`, draft spec in
`modelcontextprotocol/experimental-ext-file-uploads`; APP-1031). The argument
is a `FileInput` (`id`, `name`, `mimeType`, `size`, `data`) marked
`x-mcp-file` with its `accept` and `maxSize`, so a host that implements the
extension (Claude Code does) sends a file the person or the model names, and
its bytes never pass through the model.

- `server/discover` advertises the extension with `maxInlineBytes` only.
  Gather takes files inline, as base64 in the `tools/call`; it has no
  `upload`, so a `FileInput` without `data` is refused.
- `tools/list` shows `photo` only to a 2026-07-28 client that declares the
  extension in its `clientCapabilities`. Every other client sees the tools
  without it. A `tools/call` that sends one anyway is still taken, as the
  spec requires.
- Accepted: JPEG, PNG and WebP up to `RECIPE_PHOTO_MAX_BYTES` (4 MiB,
  `convex/lib/recipePhotoLimits.ts`). The Worker checks the declared type
  and size, that the decoded bytes match the size, and the file's magic bytes,
  before any write. HEIC is not accepted yet.
- The Worker sends the bytes to the Convex Node action `recipePhotos.attach`
  in 768 KiB chunks (a `v.bytes` value stays under 1 MB, an action's
  arguments under 5 MiB). It gates the caller first (a read-only connected
  app is refused), prepares the photo with `sharp` as the app does (upright,
  at most 1600 px, JPEG, no EXIF; ADR-0010), stores it and calls
  `recipes.setPhoto`, which checks the Member may edit the recipe and deletes
  the photo it replaces. The stored file is deleted again when that refuses.
- `create_recipe` writes the recipe first. When the photo then fails, the
  answer says the recipe was saved without it and names its `recipeId`, so
  the agent retries with `update_recipe` instead of creating a second one.
  `update_recipe` puts the photo in first, so a refused photo changes
  nothing; when the other changes are refused after it, the answer says the
  photo was saved. With only `photo` it changes nothing else.
- `sharp` decodes at most 50 million pixels (`MAX_INPUT_PIXELS`); a small
  file that would decode to more is refused as unreadable.
- The photo is a recipe photo like one added in the app: the same storage,
  `imageUrl`, export, and deletion with the recipe or its Group
  ([Stored files](../contracts/stored-files.md)).

## Views

Three read tools open an interactive view (an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview))
in hosts that support it, such as Claude.ai. Other clients get the same data as
JSON and text. The pattern is Foundry's (`AppElent/workouts`
`docs/runbooks/mcp.md#views`).

| Tool | View | What it does |
| --- | --- | --- |
| `show_week_agenda` | `ui://gather/week-agenda` | A Group's events for one Monday-to-Sunday week, every calendar; previous/next week call the tool again. |
| `show_task_list` | `ui://gather/task-list` | One task list. With `gather:write` and a list kept in Gather, the view checks tasks off (`update_task`) and adds tasks (`create_task`, with an `idempotencyKey` made in the view and reused on retry). |
| `show_recipe` | `ui://gather/recipe-card` | One recipe with photo, ingredients and steps; a servings stepper scales leading quantities in the ingredient lines. |

- The UI is React in `src/lib/mcp/views/ui/`. The Vite plugin
  `src/lib/mcp/views/vitePlugin.ts` builds it into one HTML file with inlined JS
  and CSS, exposed to the Worker as `virtual:gather-mcp-views`; `pnpm build`
  fails if it does not build.
- Copy is in `packages/core/src/messages/*/mcpViews.ts` and follows the host's
  locale (English or Dutch). Colours use the host's style variables first and
  fall back to Gather's sea and lagoon palette, light and dark.
- The recipe view loads its photo from the deployment's short-lived
  `/recipes/photo` address (APP-1039, [stored files](../contracts/stored-files.md)),
  so that resource declares the deployment's `.convex.site` origin
  (`convexSiteOrigin`) in `_meta.ui.csp.resourceDomains`; the others load
  nothing.
- `_meta.ui.domain` is Claude's sandbox origin for this endpoint, computed per
  request, so each environment gets its own.

## Setup per environment

**Clerk** (one instance per environment, shared with the other AppElent apps):

- OAuth applications → Scopes: add `gather:read` and `gather:write`. Creating
  scopes is Dashboard-only.
- Add both scopes to every CIMD client already saved under OAuth applications,
  above all Claude's (created when Foundry was connected). Clerk grants a CIMD
  client only the scopes saved on it, so without this the connect fails.
- An MCP resource for each endpoint URL (Clerk MCP `configure_mcp_server`, or
  the Dashboard). JWT access tokens, PKCE and the audience claim are already on
  for Foundry; check them, and that CIMD is published (the Clerk issuer's
  `/.well-known/oauth-authorization-server` shows
  `client_id_metadata_document_supported: true`).
- Foundry's runbook (`AppElent/workouts` `docs/runbooks/mcp.md`) has the
  troubleshooting for Clerk's OAuth settings and DNS.

**Convex:** `MCP_RESOURCE_URLS` (Infisical `mcp-resource-urls`) is a
comma-separated list of endpoint URLs. Convex requires it on every deployment,
so a deployment without MCP uses `none`. Apply it with
`pnpm env:apply <environment> --only convex` **before** pushing functions, or
the push fails.

| Infisical env | Value |
| --- | --- |
| dev (local) | `http://localhost:3000/mcp,https://gather-dev.<account>.workers.dev/mcp` |
| preview | `none` |
| prod | `https://gather.appelent.nl/mcp,https://gather-stg.appelent.nl/mcp` |

## Verify

1. `curl -i -X POST <endpoint>`: expect `401` with `resource_metadata`.
2. `curl <origin>/.well-known/oauth-protected-resource/mcp`: expect `resource`
   equal to the endpoint and both Gather scopes in `scopes_supported`.
3. Connect Claude.ai to staging, ask "Which Gather groups am I in?", then call
   each tool with realistic input.
4. Claude Code: `claude mcp add --transport http gather <endpoint>`, then
   `/mcp`: the server lists its skills, and a matching request ("plan dinners
   for next week in Gather") loads `plan-meals-for-a-week`.

## Troubleshooting

- **`401 invalid_token`:** the token's `aud` is not this endpoint. Check the
  Clerk MCP resource and that the client sent `resource`.
- **`403 insufficient_scope`:** the token has neither Gather scope. Clerk grants
  a CIMD client only the scopes saved on it; give it both and reconnect.
- **Claude.ai: "Authorization with Gather failed" right after sign-in:**
  Clerk refused `gather:*` with `invalid_scope`, because Claude's CIMD client
  was saved before the Gather scopes existed (the Clerk instance is shared with
  Foundry). Add `gather:read` and `gather:write` to that client under OAuth
  applications, then reconnect. The `error=` on the last
  `claude.ai/api/mcp/auth_callback` URL in browser history confirms it.
- **Tools fail with "Not authenticated":** Convex does not trust the token.
  Check that `MCP_RESOURCE_URLS` on that deployment lists the endpoint exactly.
- **`list_groups` is empty:** the person has never opened Gather, so there is
  no `users` row yet. `get_current_user` shows `hasGatherAccount: false`.
