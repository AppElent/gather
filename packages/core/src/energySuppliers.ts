/** Only copy flat electricity charges. Gather applies VAT when pricing a kWh. */
export type EnergySupplier = { id: string; name: string }
export type SupplierRates = {
  markup: number
  tax: number
  publishedMarkup: number
  publishedTax: number
}

export function validSupplierId(id: string) {
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(id)
}

export function readSuppliers(data: unknown): EnergySupplier[] | null {
  if (
    !data ||
    typeof data !== 'object' ||
    !('providers' in data) ||
    !Array.isArray(data.providers) ||
    !data.providers.length ||
    data.providers.length > 500
  )
    return null
  const entries = new Map<string, EnergySupplier>()
  for (const row of data.providers) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !validSupplierId(row.id) ||
      entries.has(row.id) ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      (row.product !== undefined &&
        (typeof row.product !== 'string' || !row.product.trim()))
    )
      continue
    const name = [row.name.trim(), row.product?.trim()].filter(Boolean).join(' · ')
    if (name.length > 60) continue
    entries.set(row.id, { id: row.id, name })
  }
  if (!entries.size) return null
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
}

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function readSupplierRates(data: unknown) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('spot_coefficient' in data) ||
    !amount(data.spot_coefficient) ||
    !('provider_charge' in data) ||
    !amount(data.provider_charge) ||
    !('energy_tax' in data) ||
    !amount(data.energy_tax)
  )
    return null
  if (data.spot_coefficient !== 1) return { coefficient: data.spot_coefficient }
  const excludingVat = (value: number) => Math.round((value / 1.21) * 100000) / 100000
  return {
    rates: {
      markup: excludingVat(data.provider_charge),
      tax: excludingVat(data.energy_tax),
      publishedMarkup: data.provider_charge,
      publishedTax: data.energy_tax,
    },
  }
}
