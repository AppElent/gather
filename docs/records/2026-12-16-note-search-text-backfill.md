---
type: record
kind: verification
description: Read for evidence that every note had searchText before the schema required it, as of 2026-12-16.
version: 1.0.0
date: 2026-12-16
---

# The note search text backfill

Revision `621d2b83`; Convex dev and production. Supports:
[ADR-0054](../adr/0054-a-note-body-is-markdown-one-line-per-block.md), which
cites `migrations:backfillNoteSearchText`. Follow-up: APP-804.

## Findings

- [Dev](https://github.com/AppElent/gather/actions/runs/49776466891), about
  10:36Z: `success`, 75 notes processed, 0 missing, 0 unfillable.
- [Production](https://github.com/AppElent/gather/actions/runs/49776467104),
  about 10:50Z: `success`, 1 note processed, 0 missing, 0 unfillable.
- The backfill derived `notes.searchText` from title and body without Markdown
  for every note (APP-701, APP-1398). APP-804 then made the field required and
  removed the migration, its report, and the `search_title` and `search_body`
  indexes on `notes` with the search fallback that read them.
