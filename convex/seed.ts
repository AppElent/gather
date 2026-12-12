import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { MutationCtx } from './_generated/server'
import { internalMutation, mutation } from './_generated/server'
import { rejectConnectedApps } from './lib/connectedApps'
import { writePauseMs } from './lib/energyWritePace'
import {
  applyRetailerCatalog,
  applySample,
  applyTastingCatalog,
  ensureSeedUser,
  resetSample,
} from './lib/seed/apply'
import {
  addLocalEnergySource,
  LOCAL_ENERGY_HOURS_PER_STEP,
  requireLocalBackend,
  writeLocalEnergyHours,
} from './lib/seed/localEnergyHours'
import { requireCurrentUser } from './lib/sharing'

/**
 * Seed entrypoints. Two mechanisms with deliberately opposite rules, kept as
 * two plain functions rather than one abstraction (ADR 0004):
 *
 * - **Catalogs** (`seedTastingCatalog`, `seedRetailerCatalog`) — reference data the app needs to
 *   work, in every environment including production. Reconciled by `seedKey`;
 *   the seed always wins.
 * - **Sample household** (`seedPreview`, `loadSampleData`) — fake content for
 *   dev and preview only. Wiped and recreated on every run so its dates stay
 *   anchored to now. `seedLocal` adds hourly energy to it, on a backend
 *   running on this machine only.
 *
 * Fixtures and the logic live under `lib/seed/`; this file is only the
 * callable surface, because anything exporting a function under `convex/`
 * becomes deployed API.
 */

/**
 * The Clerk subject of the shared test user on the Clerk *test* instance —
 * the development instance web PR previews sign in through.
 *
 * Hardcoded rather than configured: `--preview-run` takes a function name and
 * no arguments, so a preview seed can only read its configuration from the
 * deployment, and this is a public identifier for a throwaway test account,
 * not a secret. If the Clerk test user is ever recreated this value must be
 * updated, or previews will seed a household nobody can sign into.
 */
const PREVIEW_TEST_USER = {
  clerkId: 'user_2tTlbmSTh4kbXmg9v6EN7YW3B4d',
  name: 'Test User',
  email: 'test@example.invalid',
}

/**
 * Reconcile the tasting Catalog — the well-known cheeses the subject picker
 * offers (#199, ADR-0024). Safe and expected to run in production: it is
 * reference data the Module needs to work, and a step in `deploy:dev` /
 * `deploy:prod`, since Convex offers no post-deploy hook outside previews.
 */
export const seedTastingCatalog = internalMutation({
  args: {},
  handler: async (ctx) => await applyTastingCatalog(ctx),
})

/**
 * Reconcile the Retailer catalog — the Dutch stores the Loyalty card picker
 * offers (APP-141, ADR-0043). Like the tasting Catalog, a deploy step: it is
 * reference data the Module needs, in production too.
 */
export const seedRetailerCatalog = internalMutation({
  args: {},
  handler: async (ctx) => await applyRetailerCatalog(ctx),
})

/**
 * The preview entrypoint, named in `--preview-run`. Reconciles the Catalogs,
 * then rebuilds the Sample household against the shared test user so that
 * clicking test-login on a PR preview lands in a populated household.
 */
export const seedPreview = internalMutation({
  args: {},
  handler: async (ctx) => await seedForTestUser(ctx, Date.now()),
})

async function seedForTestUser(ctx: MutationCtx, now: number) {
  const tastingCatalog = await applyTastingCatalog(ctx)
  const retailerCatalog = await applyRetailerCatalog(ctx)
  const reset = await resetSample(ctx)
  const ownerId = await ensureSeedUser(
    ctx,
    PREVIEW_TEST_USER.clerkId,
    PREVIEW_TEST_USER.name,
    PREVIEW_TEST_USER.email,
  )
  const sample = await applySample(ctx, ownerId, now)
  return { tastingCatalog, retailerCatalog, reset, sample }
}

/**
 * The Sample household around the shared test user, with hourly energy, for a
 * runtime check on a local backend (APP-1395). Public, because the agent guard
 * keeps `convex run` off and `pnpm local:seed` calls it over HTTP; it refuses
 * on every deployment that is not this machine's own (`requireLocalBackend`).
 */
export const seedLocal = mutation({
  args: {},
  returns: v.object({ groupSlug: v.string() }),
  handler: async (ctx) => {
    // Stays on this machine, so no connected app either (ADR-0046).
    await rejectConnectedApps(ctx)
    requireLocalBackend()
    const now = Date.now()
    const { sample } = await seedForTestUser(ctx, now)
    const sourceId = await addLocalEnergySource(ctx, sample.groupId, now)
    await ctx.scheduler.runAfter(0, internal.seed.fillLocalEnergyHours, {
      sourceId,
      now,
      offset: 0,
    })
    const group = await ctx.db.get(sample.groupId)
    return { groupSlug: group?.slug ?? '' }
  },
})

/**
 * A step of `seedLocal`'s hours. Each step schedules the next after a pause:
 * all at once, they hit "Too many writes per second".
 */
export const fillLocalEnergyHours = internalMutation({
  args: {
    sourceId: v.id('energySources'),
    now: v.number(),
    offset: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireLocalBackend()
    const rows = await writeLocalEnergyHours(
      ctx,
      args.sourceId,
      args.now,
      args.offset,
    )
    if (rows === 0) return null
    await ctx.scheduler.runAfter(
      writePauseMs(rows),
      internal.seed.fillLocalEnergyHours,
      { ...args, offset: args.offset + LOCAL_ENERGY_HOURS_PER_STEP },
    )
    return null
  },
})

/**
 * Guard for the two publicly callable seed mutations.
 *
 * These are reachable by anyone who knows the deployment URL, so unlike the
 * internal entrypoints they cannot rely on nobody calling them. Production
 * simply never sets `ENABLE_SAMPLE_DATA`, and without it they refuse.
 */
function requireSampleDataEnabled() {
  if (process.env.ENABLE_SAMPLE_DATA !== 'true') {
    throw new ConvexError(
      'Sample data is disabled on this deployment. Set ENABLE_SAMPLE_DATA=true to enable it (never on production).',
    )
  }
}

/**
 * Rebuild the Sample household around the *signed-in* user, so a developer
 * gets sample content in their own environment under their own account.
 * Backs the Developer panel in Settings.
 */
export const loadSampleData = mutation({
  args: {},
  handler: async (ctx) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    requireSampleDataEnabled()
    const user = await requireCurrentUser(ctx)
    const tastingCatalog = await applyTastingCatalog(ctx)
    const retailerCatalog = await applyRetailerCatalog(ctx)
    const reset = await resetSample(ctx)
    const sample = await applySample(ctx, user._id, Date.now())
    return { tastingCatalog, retailerCatalog, reset, sample }
  },
})

/** Remove the Sample household without rebuilding it — the empty state. */
export const resetSampleData = mutation({
  args: {},
  handler: async (ctx) => {
    // Stays in the app (ADR-0046).
    await rejectConnectedApps(ctx)
    requireSampleDataEnabled()
    await requireCurrentUser(ctx)
    return await resetSample(ctx)
  },
})
