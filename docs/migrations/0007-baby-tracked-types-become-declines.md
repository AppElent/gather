# 0007 — A Child's tracked types become declines

**Status:** run on dev by hand; production runs on the next deploy (APP-1744)
**Code:** `convex/migrations.ts` → `declineByOmission`, plus the
`babies.trackedTypes` column in `convex/schema.ts`

## Why

`babies.trackedTypes` held the event types a household had said **yes** to
(ADR-0022). That reads naturally and is wrong in one specific way: a type added
to the catalogue after somebody made their choice is simply missing from their
list, and a list of acceptances cannot tell *"they turned this off"* apart from
*"this did not exist when they were asked"*.

Memory made it concrete. It shipped, and every existing Child on the deployment
went on not offering it. The field now holds the **refusals**: anything nobody
has said no to is offered, and a new type arrives switched on.

## What it does

For every `babies` row that has a `trackedTypes` and no `untrackedTypes`:

    untrackedTypes = OFFERED_BEFORE_MEMORY - trackedTypes
    trackedTypes   = undefined

`OFFERED_BEFORE_MEMORY` is the eight-type catalogue as it stood *when those
choices were made*, frozen inside the migration rather than read from
`BABY_EVENT_TYPES`. A row with no `trackedTypes`, or one already holding
`untrackedTypes`, is left alone, so rerunning is safe.

## Running it

Since APP-1744 it is a migration of the `runAll` series, so the next deploy of
dev and of production runs it; nobody runs it by hand. The run summary's
Migrations table shows `migrations:declineByOmission` with its state and the
rows it read. On dev it finds nothing left to convert. Preview deployments seed
their own household and do not need it.

## Retiring it

When the table below links a production deploy run that shows it `success`, delete
`declineByOmission`, `OFFERED_BEFORE_MEMORY`, the `trackedTypes` schema column,
and their tests. Archive this record with the result and removal commit.

| Deployment | Run on | Result |
| ---------- | ------ | ------ |
| dev | 2026-08-21 | `{ total: 2, migrated: 2, skipped: 0 }` |
| production | | |
