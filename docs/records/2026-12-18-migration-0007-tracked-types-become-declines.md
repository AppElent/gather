---
type: record
kind: verification
description: Read for evidence that every Child's accepted baby-log types became declines before babies.trackedTypes left the schema, as of 2026-12-18.
version: 1.0.0
date: 2026-12-18
---

# Migration 0007: a Child's tracked types become declines

Revision `fefbd7a2`; Convex dev and production. Supports:
[ADR-0022](../adr/0022-a-module-is-configured-by-its-content-not-by-a-switch.md),
which cites this migration. Removed in APP-1876.

## What it did

For every `babies` row with `trackedTypes` and no `untrackedTypes`, it wrote
`untrackedTypes` as the eight types on offer before Memory minus the accepted
ones (`OFFERED_BEFORE_MEMORY`, frozen in the migration rather than read from
today's catalogue), and cleared `trackedTypes`. Deriving the refusals from
today's catalogue would have recorded Memory as refused by every household.

## Findings

- Dev, by hand on 2026-08-21: `{ total: 2, migrated: 2, skipped: 0 }`.
- [Dev](https://github.com/AppElent/gather/actions/runs/50381669660) and
  [production](https://github.com/AppElent/gather/actions/runs/50381669823)
  deploys of 2026-12-18 (APP-1744): `migrations:declineByOmission` `success`
  in the `runAll` series.
- APP-1876 then removed `declineByOmission`, `OFFERED_BEFORE_MEMORY`,
  `babies.trackedTypes` and its data-export omission, and their tests.
