---
type: runbook
description: Read when adding a Module, a nested web route, a Convex table with a groupId, a _storage column, a photo preset, or a schema-keyed message.
version: 2.3.0
---

# Add a Module

Gather's registries that every new Module, route or column has to reach.
Every row but two fails `pnpm typecheck` or `pnpm test` when forgotten;
the web gear and `PHOTO_PRESETS` are kept honest only by this page. Work through every row in
the same change as the Module.

## Prerequisites

- The Module's id and group (`kitchen`, `money`, `home`, `tasting`)
  decided. A fifth group is a design decision: it needs a contrast-safe tint on
  both themes ([ADR-0017](../adr/0017-the-phone-owns-its-look-and-shares-its-words.md)).
- Its domain terms in [GLOSSARY.md](../../GLOSSARY.md).
- No on/off switch: a Module is configured by its content, so an empty
  Module's invitation and its setup are the same screen
  ([ADR-0022](../adr/0022-a-module-is-configured-by-its-content-not-by-a-switch.md)).

## Project facts

| Registry | When | Forgetting it | Owner |
| --- | --- | --- | --- |
| `packages/core/src/modules.ts` `MODULES` | Every Module: `status` is the web's answer, `mobileStatus` the phone's; set either to `live` only when that platform's screens are a real feature | Nothing else can name it; `pnpm typecheck` for a missing status. A Module the phone marks `placeholder` is hidden from the store build (`moduleVisibility.ts`) | — |
| `packages/core/src/messages/{en,nl}/modules.ts` | Every Module: label and description, English first | `pnpm typecheck` (`satisfies Record<ModuleId, …>`) | [Localization](../../CODING_STANDARDS.md#localization) |
| `apps/mobile/src/drop/dropTargets.ts` `DROP_TARGETS` | Every Module; an empty list if it accepts no Drop | `pnpm typecheck` (`Record<ModuleId, …>`) | [Drop](../contracts/drop.md) |
| `convex/lib/groupCascade.ts` `GROUP_CONTENT` | Every table with a `groupId` | `pnpm typecheck` (derived from the schema) | [Account deletion](../contracts/account-deletion.md) |
| `convex/lib/dataExport.ts` `EXPORT_TABLES` | Every Convex table | `pnpm typecheck` (keyed by every schema table) | [Data export](../contracts/data-export.md) |
| `convex/lib/storedFiles.ts` `FILE_HOLDERS` | Every `_storage` column, as a list per table, and its `by_<column>` index in the schema | `pnpm typecheck` (typed off the schema; a missing column on a listed table or a missing index fails too) | [Stored files](../contracts/stored-files.md) |
| `convex/maintenance.ts` `USER_REFERENCES` | Every column holding a `v.id('users')` | `pnpm typecheck` (derived from the schema) | [Migrations](../migrations/README.md) |
| Message tables keyed by `NutrientKey`, `BabyEventType` | A new nutrient or baby event type | `pnpm typecheck` | [Localization](../../CODING_STANDARDS.md#localization) |
| `packages/core/src/babyEvents.ts` (`BabyEventDataByType`, `summarizeBabyEvent`), and the matching payload validator in `convex/lib/babyEvents.ts` (`DataValidatorByType`, `babyEventDataValidator`) | A new baby event type | `pnpm typecheck` (the payload validator and `BabyEventDataByType` must agree field for field) | [Localization](../../CODING_STANDARDS.md#localization) |
| `src/lib/links.ts` `MODULE_ROUTES` + a route file under `src/routes/_app/` | Every Module with a web address (omit those with `status: 'absent'`) | `pnpm typecheck` (`Record<WebModuleId, …>`); `pnpm test` (`src/lib/modules.routes.test.ts`) for the route file | [Navigation](../contracts/navigation.md) |
| `apps/mobile/src/modules/moduleDestination.ts` `NATIVE_MODULES` (and `ModulePath` for each screen pushed by name) | When the Module gets native screens; then set its `mobileStatus` to `live` | `pnpm test` (`moduleDestination.test.ts`: every Module's address must be a route file, and only a Module without screens may land on the placeholder) | — |
| `apps/mobile/src/settings/module-pages.ts` `MODULE_SETTINGS_PAGES`, its two route files (`all/<module>/settings`, `settings/<module>`), and `settingsHref` on the root's `ModuleHeaderButtons` | When the phone Module has a standing setting (not an action); a Module with none gets no gear and no page (APP-611) | `pnpm test` (`module-pages.test.ts`: both route files exist; `sections.test.ts`: Settings › Modules lists it) | [Mobile design system](../../apps/mobile/DESIGN_SYSTEM.md) |
| `apps/mobile/src/shell/quickActions.ts` `ACTIONS_BY_MODULE` | Every Module; an empty list if it has no capture verb for the Add tab | `pnpm typecheck` (`Record<ModuleId, …>`) | [Mobile design system](../../apps/mobile/DESIGN_SYSTEM.md#forms-and-quick-actions) |
| Seed contribution in `convex/lib/seed/`, and the Module's row in `SAMPLE_CONTENT` (`convex/seed.test.ts`) | Every Module: a Catalog fixture if it needs reference data, Sample household fixtures always | `pnpm typecheck` (`SAMPLE_CONTENT` is a `Record<ModuleId, …>`); `pnpm test` when the Sample household has no rows for it | [Seed data](../contracts/seed-data.md) |
| Web settings page: `src/routes/_app/<module>/settings.tsx` rendering `ModuleSettingsPage`, a `<module>Settings` entry in `src/lib/links.ts` `ROUTES`, and `settings` on the Module's `WashHeader` | When the web Module has a standing setting (not an action); a Module with none gets no gear and no page (APP-800) | `pnpm test` for the trail (`Breadcrumbs.routes.test.ts`); the gear is kept honest by this page | [Navigation](../contracts/navigation.md) |
| `packages/core/src/features.ts` `FEATURES` | Every route file on either platform, and every Module (its platforms and why) | `pnpm test` (`scripts/feature-manifest.test.ts`: every route file belongs to a feature, every pattern matches a file) | [ADR-0042](../adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md) |
| `<Breadcrumbs>` trail | Every route below an index | `pnpm test` (`src/components/app/Breadcrumbs.routes.test.ts` walks `src/routes/_app/`; an exception needs an entry with its reason) | [Navigation](../contracts/navigation.md) |
| `packages/core/src/photoPresets.ts` `PHOTO_PRESETS` | A new kind of photo | Silent drift: a dimension written at a call site | [Stored files](../contracts/stored-files.md) |

## Steps

1. Declare the Module in `modules.ts` and its words in both core trees; run
   `pnpm typecheck` and let each compile error name the next registry.
2. For a web Module, add the web surface and route, then run `pnpm test` and let each failure
   name the next row.
3. For a backend change to existing data, write the migration with its end
   condition ([one-shot code](../../CODING_STANDARDS.md#one-shot-code)).

## Verify

- `pnpm typecheck` and `pnpm test` pass.
- `pnpm run seed:sample` (or Settings → Sample data) shows the Module populated.
- The Module opens its real screen from All on the phone, and every
  nested web page has a trail back to the Module's index.
