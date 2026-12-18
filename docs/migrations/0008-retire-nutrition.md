# 0008 — Retire the Nutrition Module's data

**Status:** run on dev by hand; production runs on the next deploy (APP-1744)
**Code:** `convex/migrations.ts` → `retireNutritionTargets`, `retireComboItems`,
`retireCombos`, `retireConsumptionEntries` and `retireFoods`, plus the legacy
`users.nutritionTargets` field in `convex/schema.ts`

## Why

The Nutrition Module is retired and Foundry owns nutrition
([ADR-0041](../adr/0041-nutrition-is-retired-and-foundry-owns-it.md)). Its
tables left the schema, but Convex keeps the rows of a table the schema stops
declaring. Left there, they would hold a person's food diary that no screen
shows, the data export leaves out and account deletion no longer reaches.

## What it does

Five migrations of the `runAll` series, in this order: `retireNutritionTargets`
unsets `nutritionTargets` on every user, then `retireComboItems`,
`retireCombos`, `retireConsumptionEntries` and `retireFoods` delete every row
of their table. `retireFoods` also deletes the product photo of each food that
had one, unless a surviving record (a recipe handed the same id) still shows
it. On a deployment that never had the tables they read as empty.

Until APP-1744 this was the hand-run `maintenance:retireNutrition`, which dev
ran on 2026-11-09 (below).

## Running it

The next deploy of dev and of production runs them; nobody runs them by hand.
The run summary's Migrations table shows each with its state and the rows it
read, which for a deleting migration is the rows it deleted.

Migrations 0005 and 0006 (the `foods` search-text and servings backfills)
were never run on production and are withdrawn with this one: it empties the
table they would have backfilled.

Until production runs them, deleting an account leaves that person's diary
rows behind; the run removes them. Preview deployments seed their own household
and start without the tables.

## Retiring it

When the table below links a production deploy run that shows all five
`success`, delete them, their tests and `users.nutritionTargets`, and delete
this file.

| Deployment | Run on | Dry run | Final run |
| ---------- | ------ | ------- | --------- |
| dev (`basic-ibex-235`) | 2026-11-09 | `deleted: { comboItems: 6, combos: 2, consumptionEntries: 28, foods: 34 }, images: 0, nutritionTargets: 1, more: false` | all zero |
| preview (`pr-261`) | 2026-11-09 | all zero (the tables never existed there) | all zero |
| production | | | |
