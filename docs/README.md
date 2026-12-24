# Gather docs

The only index. Rules for placing, naming and formatting documents:
[documentation standard](standards/documentation.md). Each typed folder has a
managed `.template.md` to copy, and every document's `description` says when to
read it: `grep -r "^description:" docs/contracts docs/runbooks docs/adr docs/records docs/standards`.

| Folder | Type | Lifetime |
| --- | --- | --- |
| `standards/` | `standard`: shared rules | Managed by developer-tools; never edited here |
| `contracts/` | `contract`: intended behavior per area | Living, versioned |
| `adr/` | `decision`: hard-to-reverse trade-offs ([index below](#decisions)) | Immutable; superseded |
| `runbooks/` | `runbook`: project facts for a repeatable task | Living, versioned |
| `records/` | `record`: dated evidence cited by a contract, ADR or code; follow-ups are GitHub issues | Frozen |
| `migrations/` | Active one-shot migrations and their retirement conditions ([ledger](migrations/README.md)) | Until retired |
| `agents/` | Pointers engineering skills look up by path | — |

Vocabulary: [GLOSSARY.md](../GLOSSARY.md). Project rules:
[CODING_STANDARDS.md](../CODING_STANDARDS.md), [DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md).
Design studies: [designs/](../designs/).

## Decisions

A new ADR takes the number after the highest (0058 next).

| ID | Decision | Status | Domain | Key implementation references |
| --- | --- | --- | --- | --- |
| [0001](adr/0001-groups-are-not-clerk-organizations.md) | Groups are not backed by Clerk Organizations | accepted | identity | `convex/groups.ts`, `convex/users.ts` |
| [0002](adr/0002-the-group-is-explicit-in-the-url.md) | The Group is explicit in the URL | superseded | web navigation | `src/lib/groupPaths.ts`, `src/routes/_app/g/$groupSlug/` |
| [0003](adr/0003-three-scopes-personal-group-and-personal-records.md) | Three scopes: Group, Personal, Catalog | superseded | data ownership | `convex/schema.ts`, [GLOSSARY.md](../GLOSSARY.md) |
| [0004](adr/0004-catalog-entries-are-read-only-and-the-seed-always-wins.md) | Catalog entries are read-only and the seed always wins | accepted | catalog | `convex/seed.ts`, `convex/lib/seed/` |
| [0005](adr/0005-pins-belong-to-a-person-in-a-group.md) | Pins belong to a person in a Group | accepted | navigation | `convex/memberships.ts`, `packages/core/src/pins.ts` |
| [0006](adr/0006-any-member-invites-only-an-admin-removes.md) | Any Member invites; only an admin removes | accepted | authorization | `convex/groups.ts` |
| [0007](adr/0007-a-write-happens-at-the-address-that-names-its-group.md) | A write happens at the address that names its Group | accepted | authorization | `convex/lib/groupAccess.ts` |
| [0008](adr/0008-the-activity-stream-is-derived-from-rows-that-testify.md) | The activity stream is derived from rows that testify | accepted | activity | `convex/activity.ts` |
| [0009](adr/0009-a-refusal-inside-a-group-never-says-which-refusal-it-is.md) | A refusal inside a Group never says which refusal it is | accepted | authorization | `convex/lib/groupAccess.ts` |
| [0010](adr/0010-a-photo-is-stored-as-prepared-never-as-chosen.md) | A photo is stored as prepared, never as chosen | accepted | files | `packages/core/src/photoPresets.ts`, `convex/lib/storedFiles.ts` |
| [0011](adr/0011-the-ui-is-english-at-the-source-and-translations-are-typed-dictionaries.md) | The UI is English at the source, and translations are typed dictionaries | accepted | i18n | `packages/core/src/messages/`, `src/lib/i18n/` |
| [0012](adr/0012-a-combo-is-a-personal-shortcut-and-not-a-recipe.md) | A Combo is a Personal shortcut, and not a kind of Recipe | superseded | nutrition | — |
| [0013](adr/0013-staging-deploys-on-merge-production-deploys-on-a-click.md) | Staging deploys on merge, production deploys on a click | superseded by 0044 (the click) | deployment | `.github/workflows/deploy.yml` |
| [0014](adr/0014-a-variable-declares-its-consumer-not-its-destination.md) | A variable declares its consumer, not its destination | accepted | environment | `env.manifest.ts`, `scripts/env.mjs` |
| [0015](adr/0015-the-group-is-addressed-on-the-web-and-ambient-on-the-phone.md) | The Group is addressed on the web and ambient on the phone | superseded | mobile navigation | `apps/mobile/src/group/GroupProvider.tsx` |
| [0016](adr/0016-shared-code-crosses-as-a-package-with-no-dependencies.md) | Shared code crosses as a package with no dependencies | accepted | workspace boundary | `packages/core/package.json`, `packages/core/tsconfig.json` |
| [0017](adr/0017-the-phone-owns-its-look-and-shares-its-words.md) | The phone owns its look and shares its words | accepted | mobile design | `apps/mobile/src/theme/`, `packages/core/src/moduleTints.ts` |
| [0018](adr/0018-mobile-tabs-are-app-destinations-and-one-of-them-is-a-verb.md) | Mobile tabs are app destinations, and one of them is a verb | accepted | mobile navigation | `apps/mobile/app/(app)/(tabs)/`, `apps/mobile/src/components/QuickActionSheet.tsx` |
| [0019](adr/0019-public-recipe-collections-are-group-settings.md) | Public recipe collections are Group settings | accepted | recipes | `convex/groups.ts`, `convex/recipes.ts` |
| [0020](adr/0020-external-module-backends-are-authoritative.md) | External Module Backends are authoritative and Gather caches them | accepted | integrations | `convex/lib/taskProviders/` |
| [0021](adr/0021-task-backend-capabilities-and-manual-sync.md) | Task backends expose capabilities and reconcile manually | accepted | tasks | `convex/taskLists.ts`, `convex/integrations.ts` |
| [0022](adr/0022-a-module-is-configured-by-its-content-not-by-a-switch.md) | A Module is configured by its content, not by a switch | accepted | mobile modules | `apps/mobile/src/modules/baby/` |
| [0023](adr/0023-modules-live-inside-the-tab-stacks.md) | Modules live inside the tab stacks | accepted | mobile navigation | `apps/mobile/app/(app)/(tabs)/`, `apps/mobile/src/modules/` |
| [0024](adr/0024-a-tasting-catalog-is-a-picker-and-tasting-it-makes-it-yours.md) | A Tasting catalog is a picker, and tasting it makes it yours | accepted | tasting | `convex/tastings.ts`, `packages/core/src/tastingKinds.ts` |
| [0025](adr/0025-money-is-shared-and-manual-first.md) | Money is shared and entered by hand | accepted; partly superseded by 0048 (Shared costs) | finances | [GLOSSARY.md](../GLOSSARY.md), ADR-0026 |
| [0026](adr/0026-portfolio-overviews-are-information-not-advice.md) | Portfolio overviews are information, not advice | accepted | finances | [GLOSSARY.md](../GLOSSARY.md) |
| [0027](adr/0027-planned-dinners-reference-recipes-with-a-fallback.md) | Planned dinners reference Recipes, with a fallback | accepted | meal planning | [GLOSSARY.md](../GLOSSARY.md) |
| [0028](adr/0028-a-drop-is-nothing-until-a-person-names-its-destination.md) | A Drop is nothing until a person names its destination | accepted | mobile sharing | `apps/mobile/src/drop/`, `packages/core/src/dropRules.ts` |
| [0029](adr/0029-a-javascript-change-ships-over-the-air-and-a-native-one-does-not.md) | A JavaScript change ships over the air, and a native one does not | accepted | mobile release | `apps/mobile/app.json`, `apps/mobile/eas.json` |
| [0030](adr/0030-groups-are-the-only-user-owned-scope.md) | Groups are the only user-owned scope | accepted | data ownership | `convex/schema.ts`, `convex/groups.ts`, [GLOSSARY.md](../GLOSSARY.md) |
| [0031](adr/0031-the-current-group-is-ambient-on-web-and-mobile.md) | The Current Group is ambient on web and mobile | accepted | navigation | `packages/core/src/groups.ts`, [GLOSSARY.md](../GLOSSARY.md) |
| [0032](adr/0032-an-account-is-deleted-in-the-app-and-takes-its-solo-groups-with-it.md) | An account is deleted in the app, and takes its solo Groups with it | accepted | account lifecycle | `convex/accounts.ts`, `convex/cascade.ts`, `convex/lib/groupCascade.ts` |
| [0033](adr/0033-the-phones-all-screen-is-arranged-on-the-device.md) | The phone's All screen is arranged on the device | accepted | mobile navigation | `apps/mobile/src/prefs/moduleArrangement.ts`, `packages/core/src/moduleArrangement.ts` |
| [0034](adr/0034-notes-tasks-and-calendar-remain-separate-modules.md) | Notes, Tasks and Calendar remain separate Modules | accepted | modules | `packages/core/src/modules.ts` |
| [0035](adr/0035-money-tools-are-separate-modules.md) | Money tools are separate Modules | accepted | money modules | `packages/core/src/modules.ts`, `apps/mobile/src/modules/finances/` |
| [0036](adr/0036-a-nested-page-carries-its-own-trail.md) | A nested page carries its own trail, and back is an address | accepted | web navigation | `src/components/app/Breadcrumbs.tsx` |
| [0037](adr/0037-the-phone-is-a-clerk-generation-ahead-of-the-web.md) | The phone is a Clerk generation ahead of the web | superseded | mobile auth | `apps/mobile/src/auth/` |
| [0038](adr/0038-both-clients-speak-clerk-core-3.md) | Both clients speak Clerk Core 3 | accepted | auth | `src/lib/auth/`, `apps/mobile/src/auth/` |
| [0039](adr/0039-staging-is-a-frontend-on-the-production-backend.md) | Staging is a frontend on the production backend | accepted | deployment | `.github/workflows/deploy.yml`, `env.manifest.ts` |
| [0040](adr/0040-a-group-counts-in-euros.md) | A Group counts in euros | accepted | finances | `convex/holdings.ts`, ADR-0026 |
| [0041](adr/0041-nutrition-is-retired-and-foundry-owns-it.md) | Nutrition is retired, and Foundry owns it | accepted | modules | `convex/maintenance.ts`, `packages/core/src/modules.ts` |
| [0042](adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md) | The phone leads, and the web is where a household is managed | accepted; partly superseded by 0047 (six Modules on the web) and 0056 (search on the web) | platforms | `packages/core/src/features.ts`, `scripts/feature-manifest.test.ts` |
| [0043](adr/0043-a-retailer-catalog-is-a-picker-and-a-card-keeps-its-own-copy.md) | A Retailer catalog is a picker, and a card keeps its own copy | accepted | loyalty cards | `convex/loyaltyCards.ts`, `convex/lib/seed/retailerCatalog.ts` |
| [0044](adr/0044-every-merge-ships-and-the-app-updates-daily.md) | Every merge ships, and the app updates daily | accepted | deployment | `.github/workflows/deploy.yml`, `.github/workflows/mobile-update*.yml` |
| [0045](adr/0045-each-build-variant-installs-beside-the-others.md) | Each build variant installs beside the others | accepted | mobile | `apps/mobile/app.config.ts`, `apps/mobile/eas.json` |
| [0046](adr/0046-agents-connect-through-clerk-oauth-and-name-the-group.md) | Agents connect through Clerk OAuth and name the Group | accepted | identity | `src/lib/mcp/`, `convex/lib/connectedApps.ts`, `convex/lib/idempotency.ts` |
| [0047](adr/0047-six-modules-ship-on-the-web-and-the-phone-still-leads.md) | Six Modules ship on the web too, and the phone still leads | accepted | platforms | `packages/core/src/features.ts`, ADR-0042 |
| [0048](adr/0048-shared-costs-are-expense-pots-with-balances.md) | Shared costs are expense pots with balances | accepted | money modules | [GLOSSARY.md](../GLOSSARY.md), ADR-0025, `convex/lib/finance.ts` |
| [0049](adr/0049-the-shared-aisle-cache-keeps-only-what-groups-still-back.md) | The shared aisle cache keeps only what Groups still back | accepted | groceries | `convex/lib/groceryCategories.ts`, `convex/crons.ts`, [account deletion](contracts/account-deletion.md) |
| [0050](adr/0050-deleting-gather-data-keeps-the-appelent-login.md) | Deleting Gather's data keeps the AppElent login | accepted | identity | `convex/accounts.ts`, `convex/http.ts`, [account deletion](contracts/account-deletion.md) |
| [0051](adr/0051-energy-reads-outside-sources-and-never-controls-the-home.md) | Energy reads outside sources, and never controls the home | accepted | energy | `convex/energy.ts`, `convex/schema.ts`, ADR-0020, ADR-0025 |
| [0052](adr/0052-gather-tv-is-its-own-app-on-the-phones-app-store-record.md) | Gather TV is its own app, on the phone's App Store record | accepted | TV | `apps/tv/`, `scripts/tv-isolation.test.ts`, ADR-0029, ADR-0045 |
| [0053](adr/0053-the-tv-signs-in-with-the-phone-and-only-reads.md) | The TV signs in with the phone and only reads | accepted | TV, auth | `apps/tv/src/auth/`, `convex/tvAuth.ts`, `convex/lib/tvHttp.ts`, `convex/auth.config.ts`, `convex/lib/connectedApps.ts`, ADR-0046, ADR-0052 |
| [0054](adr/0054-a-note-body-is-markdown-one-line-per-block.md) | A note's body is Markdown, one line per block | accepted | notes | `packages/core/src/noteMarkdown.ts`, `apps/mobile/src/modules/notes/NoteBody.tsx`, `convex/lib/noteSearch.ts`, ADR-0029 |
| [0055](adr/0055-track-emergency-stock-by-batch.md) | Track emergency stock by batch | accepted | emergency kit | `convex/emergencyKit.ts`, `convex/lib/kitReminders.ts`, ADR-0042 |
| [0056](adr/0056-group-search-is-on-the-web-too.md) | Group search is on the web too | accepted | platforms | `packages/core/src/features.ts`, `src/components/app/CommandPalette.tsx`, ADR-0042, ADR-0047 |
| [0057](adr/0057-groceries-work-offline-on-the-phone.md) | Groceries work offline on the phone | accepted | groceries, mobile | `convex/groceryChanges.ts`, `apps/mobile/src/features/grocery-offline/`, `apps/mobile/src/convex/lastKnown.ts`, ADR-0047 |
