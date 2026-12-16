---
type: decision
description: Read before changing what a note's `body` holds, how a client shows or edits it, or how search, previews, Drop or the MCP note tools read it.
version: 1.0.1
status: accepted
date: 2026-11-28
---

# A note's body is Markdown, one line per block

Notes had a formatting bar that did nothing (APP-345). Eric approved option A
on 27 Nov 2026: real formatting, stored as Markdown in `body`, shown without
its syntax ([design](../../designs/notes/notes_final.md),
[data model](../../designs/notes/APP-345-349-data-model.md)).

## Decision

- `notes.body` stays `v.string()` and holds Markdown. There is no flag, no
  migration and no backfill: plain text is valid Markdown, so every note from
  before still reads, and a line that looks like Markdown (`- milk`) now shows
  as a list.
- Gather's Markdown is a small, line-based subset, read and written by
  `@gather/core/note-markdown` on every client and in Convex: `#`–`######`
  headings (the editor writes `##`), `**bold**`, `*italic*` (also `_`, not
  inside a word, and `__bold__` where bold and italic overlap),
  `[text](address)`, `-`/`*`/`+` bullets, `1.`/`1)` numbers and
  `- [ ]`/`- [x]` checklist lines. The editor's own glyphs read the same way
  (`•` a bullet, `☐`/`☑` a checklist line), so text copied out of the editor
  pastes back as it was; Gather writes them as `-` and `- [ ]`. Anything else
  is literal text.
- One line is one block. A single line break is a line break, as it always
  was in a note; this is CommonMark's hard-break reading, not its soft wrap.
  A renderer elsewhere (the web, an agent) reads the body with breaks on.
- Writing keeps what nobody changed: a line whose meaning is unchanged is
  written back exactly as it was, so a plain note opened and saved is
  byte-for-byte the same, and an edit rewrites only its own line.
- Links open only `http(s)`, `mailto:` and `tel:` addresses (`noteLinkUrl`).
- Search (`notes.searchText`), list previews and search excerpts read the
  words without the Markdown (`noteMarkdownText`, `notePreview`).

## Consequences

- The phone's editor is JavaScript only (`apps/mobile/src/modules/notes/`
  `NoteBody.tsx`, `richText.ts`), so it ships over the air (ADR-0029). It
  shows list markers as text (`•`, `☐`, `☑`, `1.`) and keeps headings and
  inline styles beside the text.
- Phones without the update show the body as text, Markdown characters
  included, which still reads.
- The web shows previews without Markdown but still edits the body as text
  until Web: Notes brings the same editor.
- `searchText` written before this kept the raw body until
  `migrations:backfillNoteSearchText` re-derived it on 16 Dec 2026
  ([record](../records/2026-12-16-note-search-text-backfill.md)).
