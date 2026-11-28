/**
 * Energy contracts (APP-494): what a site's energy costs from a date on.
 *
 * New tariffs are a new contract from the day they start, so the months
 * before keep counting with their own. The latest contract can be edited;
 * earlier ones are shown read-only. Amounts are excl. VAT as on the
 * contract; money totals are cents, prices per kWh or m³ euros.
 *
 * Group-scoped like every Energy function (ADR-0031).
 */
import {
  checkEnergyContract,
  type EnergyContractTerms,
  energyExportFee,
  energyExportTerms,
} from '@gather/core/energy'
import { energyRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { energyContractTermsValidator } from './lib/energy'
import { primarySiteOf } from './lib/energyUsage'
import { requireGroupBySlug } from './lib/groupAccess'

const SUPPLIER_LIMIT = 60

/** Euros per kWh to a millionth, so credit minus charge has no float tail. */
function perKwh(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

/** A fee as a phone from before the split shows it: to 5 decimals. */
function shownFee(value: number): number {
  return Math.round(value * 1e5) / 1e5
}

/**
 * The export credit and charge a save stores, and the signed fee beside them
 * (APP-634, expand phase). A phone from before the split sends only the fee:
 * when it is what the contract its form started from (the edited one, or the
 * latest for a new one) already nets to, that split is kept; otherwise its
 * sign picks credit or charge.
 */
function exportFieldsOf(
  sent: EnergyContractTerms,
  current: EnergyContractTerms | undefined,
) {
  const split =
    sent.exportCreditEurPerKwh !== undefined ||
    sent.exportChargeEurPerKwh !== undefined
      ? energyExportTerms(sent)
      : current &&
          shownFee(energyExportFee(current)) === shownFee(sent.exportFeeEurPerKwh)
        ? energyExportTerms(current)
        : energyExportTerms({ exportFeeEurPerKwh: sent.exportFeeEurPerKwh })
  return {
    exportCreditEurPerKwh: split.creditEurPerKwh,
    exportChargeEurPerKwh: split.chargeEurPerKwh,
    exportFeeEurPerKwh: perKwh(split.creditEurPerKwh - split.chargeEurPerKwh),
  }
}

/** The site's contracts, newest first. `null` while the Group has no address. */
export const list = query({
  args: { groupSlug: v.string() },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        _id: v.id('energyContracts'),
        terms: energyContractTermsValidator,
      }),
    ),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) return null
    const contracts = await ctx.db
      .query('energyContracts')
      .withIndex('by_site_validFrom', (q) => q.eq('siteId', site._id))
      .order('desc')
      .collect()
    return contracts.map(({ _id, _creationTime, groupId, siteId, ...terms }) => {
      // A contract the backfill has not reached yet still shows both fields.
      const split = energyExportTerms(terms)
      return {
        _id,
        terms: {
          ...terms,
          exportCreditEurPerKwh: split.creditEurPerKwh,
          exportChargeEurPerKwh: split.chargeEurPerKwh,
        },
      }
    })
  },
})

/**
 * Save a contract: the latest one edited in place (`contractId`), or a new
 * one from its own `validFrom`. Two contracts never start on the same day,
 * and only the latest may change, because earlier months count with theirs.
 */
export const save = mutation({
  args: {
    groupSlug: v.string(),
    contractId: v.optional(v.id('energyContracts')),
    terms: energyContractTermsValidator,
  },
  returns: v.id('energyContracts'),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const site = await primarySiteOf(ctx, group._id)
    if (!site) throw new ConvexError(energyRefusal('notFound'))
    const contracts = await ctx.db
      .query('energyContracts')
      .withIndex('by_site_validFrom', (q) => q.eq('siteId', site._id))
      .collect()
    const current = args.contractId
      ? contracts.find((each) => each._id === args.contractId)
      : undefined
    // A new contract's form starts from the latest one.
    const latestContract = contracts.reduce<(typeof contracts)[number] | undefined>(
      (found, each) => (!found || each.validFrom > found.validFrom ? each : found),
      undefined,
    )
    const supplierName = args.terms.supplierName?.trim().slice(0, SUPPLIER_LIMIT)
    const terms = {
      ...args.terms,
      ...exportFieldsOf(args.terms, args.contractId ? current : latestContract),
      supplierName: supplierName || undefined,
      fixedTariffs: args.terms.kind === 'fixed' ? args.terms.fixedTariffs : undefined,
      monthlyFixedCents: Math.round(args.terms.monthlyFixedCents),
      yearlyTaxCreditCents:
        args.terms.yearlyTaxCreditCents === undefined
          ? undefined
          : Math.round(args.terms.yearlyTaxCreditCents),
    }
    if (checkEnergyContract(terms)) {
      throw new ConvexError(energyRefusal('contractInvalid'))
    }
    const others = contracts.filter((each) => each._id !== args.contractId)
    if (others.some((each) => each.validFrom === terms.validFrom)) {
      throw new ConvexError(energyRefusal('contractDateTaken'))
    }
    if (args.contractId) {
      const latest = others.every((each) => each.validFrom < (current?.validFrom ?? ''))
      // Only the latest contract is edited, and it stays the latest.
      if (
        !current ||
        !latest ||
        others.some((each) => each.validFrom > terms.validFrom)
      ) {
        throw new ConvexError(energyRefusal('notFound'))
      }
      await ctx.db.patch(current._id, terms)
      return current._id
    }
    return ctx.db.insert('energyContracts', {
      groupId: group._id,
      siteId: site._id,
      ...terms,
    })
  },
})
