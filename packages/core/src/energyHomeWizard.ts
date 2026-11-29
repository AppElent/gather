/**
 * HomeWizard as an Energy source (APP-498): the meters a phone finds on the
 * home network, which channels each one offers, and how two of its counter
 * readings become hourly amounts. Pure and dependency-free (ADR-0016).
 *
 * HomeWizard has only a local API (v2: HTTPS on the device, a token a button
 * press grants). So the phone reads it, whenever someone opens the app at
 * home, and hands Convex the counters. A counter only counts up, so a gap
 * between two reads loses the hourly detail but never the total: the
 * difference is spread over the hours in between as one flat block, marked
 * estimated.
 *
 * Everything that arrives from a device or a phone is untrusted, so each
 * reader here takes `unknown`.
 */
import type { EnergyChannelKind, EnergyTariff } from './energyHomeAssistant'

const HOUR_MS = 3_600_000

/** The product types Gather reads, as the device names itself. */
export const HOMEWIZARD_PRODUCTS = {
  p1: 'HWE-P1',
  kwh1: 'HWE-KWH1',
  kwh3: 'HWE-KWH3',
  battery: 'HWE-BAT',
} as const

export type HomeWizardProduct = 'p1' | 'kwhMeter' | 'battery'

/** What a product type is to Gather, or null for one it does not read. */
export function homeWizardProduct(productType: string): HomeWizardProduct | null {
  switch (productType) {
    case HOMEWIZARD_PRODUCTS.p1:
      return 'p1'
    case HOMEWIZARD_PRODUCTS.kwh1:
    case HOMEWIZARD_PRODUCTS.kwh3:
      return 'kwhMeter'
    case HOMEWIZARD_PRODUCTS.battery:
      return 'battery'
    default:
      return null
  }
}

/**
 * The counters Gather reads from `GET /api/measurement`. `gas` is the P1
 * meter's gas meter, which the measurement lists under `external`.
 */
export const HOMEWIZARD_FIELDS = [
  'energy_import_kwh',
  'energy_import_t1_kwh',
  'energy_import_t2_kwh',
  'energy_export_kwh',
  'energy_export_t1_kwh',
  'energy_export_t2_kwh',
  'state_of_charge_pct',
  'gas',
] as const
export type HomeWizardField = (typeof HOMEWIZARD_FIELDS)[number]

const isField = (value: string): value is HomeWizardField =>
  (HOMEWIZARD_FIELDS as readonly string[]).includes(value)

/** A serial is twelve hex digits; anything else is not a HomeWizard. */
export function isHomeWizardSerial(serial: unknown): serial is string {
  return typeof serial === 'string' && /^[0-9a-f]{12}$/i.test(serial)
}

/** A channel's `externalRef`: the device and the counter it reads. */
export function homeWizardRef(serial: string, field: HomeWizardField): string {
  return `homewizard:${serial.toLowerCase()}:${field}`
}

export function parseHomeWizardRef(
  ref: string,
): { serial: string; field: HomeWizardField } | null {
  const [scheme, serial, field, ...rest] = ref.split(':')
  if (scheme !== 'homewizard' || rest.length > 0) return null
  if (!isHomeWizardSerial(serial) || !field || !isField(field)) return null
  return { serial, field }
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const counter = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null

export type HomeWizardCounters = Partial<Record<HomeWizardField, number>>

/** The counters a measurement holds; one it lacks or garbles is left out. */
export function readHomeWizardCounters(json: unknown): HomeWizardCounters {
  const body = record(json)
  if (!body) return {}
  const counters: HomeWizardCounters = {}
  for (const field of HOMEWIZARD_FIELDS) {
    if (field === 'gas') continue
    const value = counter(body[field])
    if (value === null) continue
    if (field === 'state_of_charge_pct' && value > 100) continue
    counters[field] = value
  }
  // A P1 meter may list several external meters; the gas meter counts m³.
  const external = Array.isArray(body.external) ? body.external : []
  for (const each of external) {
    const meter = record(each)
    if (meter?.type !== 'gas_meter') continue
    const value = counter(meter.value)
    if (value !== null) {
      counters.gas = value
      break
    }
  }
  return counters
}

export interface HomeWizardChannel {
  kind: EnergyChannelKind
  tariff?: EnergyTariff
  statisticId: string
}

/**
 * The channels a device offers, from the counters of one measurement:
 * - a P1 meter: import and export, per tariff where it has both, else the
 *   total, and its gas meter;
 * - a kWh meter: solar, from the direction that has counted the most (a
 *   meter wired either way round still counts what the panels produce);
 * - a Plug-In Battery: charged, discharged and its state of charge.
 */
export function homeWizardChannels(
  productType: string,
  serial: string,
  counters: HomeWizardCounters,
): HomeWizardChannel[] {
  const product = homeWizardProduct(productType)
  if (!product || !isHomeWizardSerial(serial)) return []
  const has = (field: HomeWizardField) => counters[field] !== undefined
  const channel = (
    kind: EnergyChannelKind,
    field: HomeWizardField,
    tariff?: EnergyTariff,
  ): HomeWizardChannel => ({
    kind,
    ...(tariff ? { tariff } : {}),
    statisticId: homeWizardRef(serial, field),
  })
  const split = (
    kind: 'gridImport' | 'gridExport',
    total: HomeWizardField,
    t1: HomeWizardField,
    t2: HomeWizardField,
  ) =>
    has(t1) && has(t2)
      ? [channel(kind, t1, 't1'), channel(kind, t2, 't2')]
      : has(total)
        ? [channel(kind, total)]
        : []
  if (product === 'p1') {
    return [
      ...split(
        'gridImport',
        'energy_import_kwh',
        'energy_import_t1_kwh',
        'energy_import_t2_kwh',
      ),
      ...split(
        'gridExport',
        'energy_export_kwh',
        'energy_export_t1_kwh',
        'energy_export_t2_kwh',
      ),
      ...(has('gas') ? [channel('gas', 'gas')] : []),
    ]
  }
  if (product === 'kwhMeter') {
    const imported = counters.energy_import_kwh
    const exported = counters.energy_export_kwh
    if (imported === undefined && exported === undefined) return []
    return [
      channel(
        'solar',
        (exported ?? -1) >= (imported ?? -1)
          ? 'energy_export_kwh'
          : 'energy_import_kwh',
      ),
    ]
  }
  return [
    ...(has('energy_import_kwh')
      ? [channel('batteryCharge', 'energy_import_kwh')]
      : []),
    ...(has('energy_export_kwh')
      ? [channel('batteryDischarge', 'energy_export_kwh')]
      : []),
    ...(has('state_of_charge_pct')
      ? [channel('batterySoc', 'state_of_charge_pct')]
      : []),
  ]
}

/** The longest gap spread hour by hour; anything older lands in its first hour. */
export const HOMEWIZARD_SPREAD_HOURS = 7 * 24
/** Two reads further apart than this fill the hours in between as an estimate. */
export const HOMEWIZARD_EXACT_MS = 2 * HOUR_MS

/**
 * The hours between two readings of one counter, each with its share of the
 * difference by time. A counter that went down (a new meter) counts nothing:
 * usage is never negative. A gap longer than a week spreads its last week
 * hour by hour and puts what came before in that week's first hour, so the
 * total stays right and a write stays small.
 */
export function homeWizardHours(
  previous: { at: number; value: number },
  next: { at: number; value: number },
): { hours: { hourStart: number; amount: number }[]; estimated: boolean } {
  const difference = next.value - previous.value
  if (!(next.at > previous.at) || !(difference > 0)) {
    return { hours: [], estimated: false }
  }
  // The hour the read itself falls in; a read on the hour closes the one before.
  const lastHour = Math.floor((next.at - 1) / HOUR_MS) * HOUR_MS
  const from = Math.max(
    previous.at,
    lastHour - (HOMEWIZARD_SPREAD_HOURS - 1) * HOUR_MS,
  )
  const span = next.at - previous.at
  const hours: { hourStart: number; amount: number }[] = []
  for (
    let hourStart = Math.floor(from / HOUR_MS) * HOUR_MS;
    hourStart < next.at;
    hourStart += HOUR_MS
  ) {
    const start = Math.max(hourStart, from)
    const end = Math.min(hourStart + HOUR_MS, next.at)
    // The part of the gap before the window counts in its first hour.
    const share = (end - start + (hours.length === 0 ? from - previous.at : 0)) / span
    hours.push({ hourStart, amount: difference * share })
  }
  // Rounded to a thousandth of a watt-hour, and the rounding error goes in
  // the last hour, so the hours add up to the difference exactly.
  const rounded = hours.map((each) => ({
    hourStart: each.hourStart,
    amount: Math.round(each.amount * 1e6) / 1e6,
  }))
  const sum = rounded.reduce((total, each) => total + each.amount, 0)
  const last = rounded[rounded.length - 1]
  if (last) last.amount = Math.round((last.amount + difference - sum) * 1e6) / 1e6
  return {
    hours: rounded.filter((each) => each.amount > 0),
    estimated: span > HOMEWIZARD_EXACT_MS,
  }
}

/**
 * The tokens a source keeps, per device serial, with the fingerprint of the
 * certificate the device showed when it was paired: a phone talks only to
 * the device it paired with (HomeWizard signs its certificates with its own
 * CA, which iOS does not know). Stored as `energySources.secret`.
 */
export interface HomeWizardKey {
  token: string
  /** SHA-256 of the device's certificate, lowercase hex. */
  certificate: string
}

const isToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9A-Za-z]{16,128}$/.test(value)
const isFingerprint = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

export function checkHomeWizardKey(key: {
  token: unknown
  certificate: unknown
}): key is HomeWizardKey {
  return isToken(key.token) && isFingerprint(key.certificate)
}

export function readHomeWizardKeys(
  secret: string | undefined,
): Record<string, HomeWizardKey> {
  if (!secret) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(secret)
  } catch {
    return {}
  }
  const devices = record(record(parsed)?.devices)
  const keys: Record<string, HomeWizardKey> = {}
  for (const [serial, value] of Object.entries(devices ?? {})) {
    const key = record(value)
    if (
      isHomeWizardSerial(serial) &&
      key &&
      checkHomeWizardKey({ token: key.token, certificate: key.certificate })
    ) {
      keys[serial.toLowerCase()] = {
        token: key.token as string,
        certificate: key.certificate as string,
      }
    }
  }
  return keys
}

export function writeHomeWizardKeys(
  keys: Readonly<Record<string, HomeWizardKey>>,
): string {
  return JSON.stringify({ v: 1, devices: keys })
}

/**
 * Whether an address is on a home network (RFC 1918, or link-local): the only
 * place a HomeWizard answers, so the only address a phone is sent to.
 */
export function isHomeNetworkAddress(ip: unknown): ip is string {
  if (typeof ip !== 'string') return false
  const parts = ip.split('.')
  if (parts.length !== 4) return false
  const bytes = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : -1))
  if (bytes.some((byte) => byte < 0 || byte > 255)) return false
  const [a, b] = bytes as [number, number, number, number]
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  )
}
