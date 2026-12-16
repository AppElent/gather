/**
 * One-shot data migrations. Each one says here what would retire it, and the
 * document it names in `docs/migrations/` is what records that it has.
 *
 * Only the internal runAll series runs on deploy. declineByOmission stays manual.
 */
import { type MigrationFunctionReference, Migrations } from '@convex-dev/migrations'
import type { BabyEventType } from '@gather/core/domain'
import { getDocumentSize, v } from 'convex/values'
import { components, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { internalMutation, internalQuery } from './_generated/server'
import { noteSearchText } from './lib/noteSearch'
import schema from './schema'

/**
 * The event catalogue as it stood when `trackedTypes` was the field.
 *
 * This is the load-bearing part of the migration and the reason it cannot be
 * a one-liner. A child's `trackedTypes` is a list of acceptances, so the
 * refusals are "everything that was on offer, minus what they accepted" — and
 * *what was on offer* is this list, not today's catalogue. Deriving the
 * refusals from `BABY_EVENT_TYPES` instead would record Memory as refused by
 * every household on the deployment, which is precisely the bug the new field
 * exists to fix.
 *
 * So it is written down, frozen, and dies with this migration.
 */
const OFFERED_BEFORE_MEMORY = [
  'temperature',
  'feeding',
  'diaper',
  'sleep',
  'growth',
  'medication',
  'vaccination',
  'note',
] as const satisfies readonly BabyEventType[]

/**
 * Turn every child's accepted types into the types they refused.
 *
 * Idempotent, because a hand-run migration gets run twice: a child that already
 * has `untrackedTypes` is left alone, and one that never had `trackedTypes`
 * never made a choice and gets no refusals written for it.
 *
 * **Retire this** — the mutation, `OFFERED_BEFORE_MEMORY`, and the
 * `trackedTypes` column in `convex/schema.ts` — once
 * `docs/migrations/0007-baby-tracked-types-become-declines.md` records that it
 * has run on dev and on production.
 */
export const declineByOmission = internalMutation({
  args: {},
  handler: async (ctx) => {
    const babies = await ctx.db.query('babies').collect()
    let migrated = 0
    let skipped = 0

    for (const baby of babies) {
      if (
        baby.untrackedTypes !== undefined ||
        baby.trackedTypes === undefined
      ) {
        skipped += 1
        continue
      }
      const accepted = baby.trackedTypes
      await ctx.db.patch(baby._id, {
        untrackedTypes: OFFERED_BEFORE_MEMORY.filter(
          (type) => !accepted.includes(type),
        ),
        trackedTypes: undefined,
      })
      migrated += 1
    }

    return { total: babies.length, migrated, skipped }
  },
})

const migrations = new Migrations(components.migrations, { schema })

// Keep the original 1 KiB margin below the document limit (APP-805).
function notePatch(note: Doc<'notes'>) {
  const searchText = noteSearchText(note)
  if (note.searchText === searchText) return 'current'
  if (getDocumentSize({ ...note, searchText }) > 1024 * 1024 - 1024)
    return 'unfillable'
  return { searchText }
}

// Retire with the report and tests when APP-804 requires searchText after
// both deployments have reported zero unfillable notes (docs/migrations).
export const backfillNoteSearchText = migrations.define({
  table: 'notes',
  // Each legacy note can be nearly 1 MiB before the patch.
  batchSize: 5,
  migrateOne: async (ctx, note) => {
    const patch = notePatch(note)
    if (typeof patch !== 'string') await ctx.db.patch(note._id, patch)
  },
})

const series: MigrationFunctionReference[] = [
  internal.migrations.backfillNoteSearchText,
]
export const runAll = migrations.runner(series)
export const status = internalQuery({
  args: {},
  handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
})

// Scheduled batches cannot write to the workflow summary. Recheck even on
// later deploys, since shortening a skipped note makes it searchable again.
export const noteSearchReport = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('notes').paginate({
      cursor,
      numItems: 100,
      maximumBytesRead: 4 * 1024 * 1024,
    })
    let missing = 0
    const unfillable = []
    for (const note of page.page) {
      const patch = notePatch(note)
      if (patch === 'unfillable') unfillable.push(note._id)
      else if (patch !== 'current') missing++
    }
    return {
      missing,
      unfillable,
      cursor: page.isDone ? null : page.continueCursor,
    }
  },
})
