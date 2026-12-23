---
type: decision
description: Read before changing where Group search ships, what ⌘K finds on the web, or the web `/search` page.
version: 1.0.0
status: accepted
date: 2026-12-23
---

# Group search is on the web too

[ADR-0042](0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md)
kept the Search tab on the phone, and
[ADR-0047](0047-six-modules-ship-on-the-web-and-the-phone-still-leads.md)
left it there. On the web, ⌘K only jumped to pages. Six Modules now have full
web screens, so a household that plans at a desk had no way to find a recipe,
a note or a grocery item without opening each Module.
[APP-1262](https://linear.app/appelent/issue/APP-1262) asked for ⌘K to find
and add things on the web.

## Decision

**Group search ships on both platforms.** The web uses the same Convex query
as the phone (`api.search.group`), with every type the web can open, loyalty
cards included. A grocery item is labelled as one and links to Groceries
(`listKind` on a task result).

- **⌘K** searches the Current Group's content while it still jumps to pages,
  and lists the pinned Modules' create actions under Add. It shows up to eight
  results, then "See all results".
- **`/search`** is a flat shell page, without a trail, like Settings. It has
  the phone's Module, Who and When filters, all kept in the URL.

**The phone still leads.** The Search tab stays the phone's design, and a
change to what search finds lands in the shared query first.

## Consequences

- `features.ts` lists `search` as `parity` with the web route `_app/search`.
- Tasks on Todoist and Notion lists are not searched on either platform, and
  both say so when the Group has such a list.
- The status filter (open or done) stays on the phone for now.
