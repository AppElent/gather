---
type: decision
description: Read before changing emergency stock, grocery confirmation or review reminders.
version: 1.0.0
status: accepted
date: 2026-12-12
---

# Track emergency stock by batch

A household can have two bottles of the same product with different label
dates. Moving one into everyday use changes the reserve immediately. Buying
a replacement and putting it into the reserve are separate actions.
[APP-1625](https://linear.app/appelent/issue/APP-1625) records the
[approved model](../../designs/noodpakket/APP-1625-data-model.md).

Each Group owns its items, targets and batches. The item fixes the unit.
Sum the physical quantities in thousandths, including stock past its label
date. A zero count closes a batch. A replacement gets a new identity.
An explicit confirmation creates at most one grocery line during a continuous
shortage. Only a recorded stock change affects the balance.

## Consequences

- A command carries a request ID and the original Group ID alongside the
  slug. A transaction checks membership and reads the receipt before comparing
  revisions. Retries with changed inputs fail. A competing edit needs review.
- A household sets a lead time in calendar days. Members opt in separately.
  Each batch has one schedule per membership. Recording the label day at
  queue handoff prevents repeat delivery after edits or retries.
- The [phone leads](0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md).
  The web has no kit route. The Group export includes stock and targets.
- Existing records need no backfill. Retain the additive tables and optional
  fields if the client is rolled back. Stop scheduling and drain outstanding
  jobs before removing a notification handler.

## Rejected

- A single stock total would lose label dates and could drift after partial use.
- Updating Pantry automatically would infer where supplies went. Counting a
  shopping-list check as replenishment would hide a real shortage.
