/**
 * One day of an address's prices per hour (APP-493), as Prices shows it and
 * the cheapest-hours push reads it (APP-499): the site's own account prices,
 * or its market provider's with the contract's all-in price on top. Null
 * while the day is not complete.
 */
import { addDays } from '@gather/core/civil-date'
import {
  amsterdamDayStart,
  DEFAULT_ENERGY_PRICE_PROVIDER,
  energyContractOn,
  energyExportFee,
  energyImportPrice,
  energyPriceHours,
  netMeteringOn,
} from '@gather/core/energy'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import {
  accountPrices,
  type MarketPriceProvider,
  marketPrices,
} from './energyPriceRows'

export async function priceDay(
  ctx: QueryCtx,
  feed: Doc<'energyPriceFeeds'> | null,
  contracts: readonly Doc<'energyContracts'>[],
  day: string,
) {
  const start = amsterdamDayStart(day)
  const end = amsterdamDayStart(addDays(day, 1))
  const found = energyContractOn(contracts, day)
  const contract = found?.kind === 'dynamic' ? found : undefined
  const market = async (provider: MarketPriceProvider) =>
    energyPriceHours(
      day,
      await marketPrices(ctx, provider, 'electricity', start, end),
    )
  const netted = contract ? netMeteringOn(contract, day) : false
  const exportFeeEurPerKwh =
    contract && !netted ? energyExportFee(contract) : null

  if (feed?.scope === 'account') {
    const [own, known] = await Promise.all([
      accountPrices(ctx, feed._id, start, end),
      market(DEFAULT_ENERGY_PRICE_PROVIDER),
    ])
    const hours = energyPriceHours(day, own)
    if (!hours) return null
    return {
      day,
      provider: feed.provider,
      basis: 'allIn' as const,
      terms: null,
      exportFeeEurPerKwh,
      hours: hours.map((hour, index) => ({
        start: hour.start,
        price: hour.eurPerUnit,
        market: known?.[index]?.eurPerUnit ?? null,
      })),
    }
  }

  let provider: MarketPriceProvider =
    feed?.provider === 'entsoe' ? 'entsoe' : DEFAULT_ENERGY_PRICE_PROVIDER
  let hours = await market(provider)
  if (!hours && provider !== DEFAULT_ENERGY_PRICE_PROVIDER) {
    provider = DEFAULT_ENERGY_PRICE_PROVIDER
    hours = await market(provider)
  }
  if (!hours) return null
  return {
    day,
    provider,
    basis: contract ? ('allIn' as const) : ('market' as const),
    terms: contract
      ? {
          supplierName: contract.supplierName ?? null,
          importMarkupEurPerKwh: contract.importMarkupEurPerKwh,
          energyTaxEurPerKwh: contract.energyTaxEurPerKwh,
          vatPercent: contract.vatPercent,
        }
      : null,
    exportFeeEurPerKwh,
    hours: hours.map((hour) => ({
      start: hour.start,
      price: contract
        ? energyImportPrice(hour.eurPerUnit, contract)
        : hour.eurPerUnit,
      market: hour.eurPerUnit,
    })),
  }
}
