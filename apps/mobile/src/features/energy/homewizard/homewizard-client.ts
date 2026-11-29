/**
 * Talking to a HomeWizard meter on the home network (APP-498), over its local
 * API v2: pairing with the button, and reading the counters. The native half
 * (`modules/homewizard-local`) does the HTTPS and pins the certificate; this
 * half knows the API. It takes the native module as an argument, so tests
 * hand it a fake meter.
 */
import {
  type HomeWizardCounters,
  readHomeWizardCounters,
} from '@gather/core/energy'

import type {
  HomeWizardLocal,
  HomeWizardResponse,
} from '../../../../modules/homewizard-local'

/** How long the button may take: HomeWizard itself allows 30 seconds. */
export const HOMEWIZARD_PAIR_MS = 30_000
const PAIR_EVERY_MS = 1_000
/** The name the meter lists this phone under, in the HomeWizard app. */
const USER_NAME = 'local/gather'

export type PairedMeter = {
  token: string
  certificate: string
  counters: HomeWizardCounters
}

/** A paired meter as the server hands it to a Member's phone. */
export type PairedDevice = {
  serial: string
  lastIp: string | null
  token: string
  certificate: string
}

export type PairOutcome =
  | { kind: 'paired'; meter: PairedMeter }
  | { kind: 'timedOut' }
  | { kind: 'unreachable' }
  | { kind: 'cancelled' }

type Wait = (ms: number) => Promise<void>
const wait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function json(response: HomeWizardResponse): unknown {
  try {
    return JSON.parse(response.body)
  } catch {
    return null
  }
}

/**
 * Asks the meter for a token until someone presses its button, or the time is
 * up. The certificate the meter showed is the one every later read must show.
 */
export async function pairHomeWizard(
  native: HomeWizardLocal,
  meter: { ip: string; serial: string },
  options: {
    cancelled?: () => boolean
    now?: () => number
    sleep?: Wait
  } = {},
): Promise<PairOutcome> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? wait
  const until = now() + HOMEWIZARD_PAIR_MS
  while (now() < until) {
    if (options.cancelled?.()) return { kind: 'cancelled' }
    let response: HomeWizardResponse
    try {
      response = await native.request({
        ip: meter.ip,
        serial: meter.serial,
        method: 'POST',
        path: '/api/user',
        body: JSON.stringify({ name: USER_NAME }),
      })
    } catch {
      return { kind: 'unreachable' }
    }
    const body = json(response)
    const token =
      response.status === 200 && body && typeof body === 'object'
        ? (body as { token?: unknown }).token
        : undefined
    if (typeof token === 'string' && response.certificate) {
      const counters = await readHomeWizard(native, {
        ip: meter.ip,
        token,
        certificate: response.certificate,
      })
      if (!counters) return { kind: 'unreachable' }
      return {
        kind: 'paired',
        meter: { token, certificate: response.certificate, counters },
      }
    }
    // 403 `user:press-button` until the button is pressed; anything else
    // means this is not a meter that pairs.
    if (response.status !== 403) return { kind: 'unreachable' }
    await sleep(PAIR_EVERY_MS)
  }
  return { kind: 'timedOut' }
}

/** The meter's counters now, or null when it does not answer as itself. */
export async function readHomeWizard(
  native: HomeWizardLocal,
  meter: { ip: string; token: string; certificate: string },
): Promise<HomeWizardCounters | null> {
  try {
    const response = await native.request({
      ip: meter.ip,
      method: 'GET',
      path: '/api/measurement',
      token: meter.token,
      certificate: meter.certificate,
    })
    if (response.status !== 200) return null
    return readHomeWizardCounters(json(response))
  } catch {
    return null
  }
}

const SEARCH_MS = 3_000

export type MeterRead = {
  serial: string
  ip: string
  counters: HomeWizardCounters
}

/**
 * The counters of every paired meter that answers. A meter that moved to
 * another address (the router handed out a new one) is found again by its
 * serial, with one search for all of them.
 */
export async function readPairedMeters(
  native: HomeWizardLocal,
  devices: PairedDevice[],
): Promise<MeterRead[]> {
  const reads: MeterRead[] = []
  const lost: PairedDevice[] = []
  for (const device of devices) {
    const counters = device.lastIp
      ? await readHomeWizard(native, { ...device, ip: device.lastIp })
      : null
    if (counters && device.lastIp) {
      reads.push({ serial: device.serial, ip: device.lastIp, counters })
    } else {
      lost.push(device)
    }
  }
  if (lost.length === 0) return reads
  let found: { serial: string; ip: string }[] = []
  try {
    found = (await native.discover(SEARCH_MS)).devices
  } catch {
    return reads
  }
  for (const device of lost) {
    const ip = found.find((each) => each.serial === device.serial)?.ip
    if (!ip || ip === device.lastIp) continue
    const counters = await readHomeWizard(native, { ...device, ip })
    if (counters) reads.push({ serial: device.serial, ip, counters })
  }
  return reads
}
