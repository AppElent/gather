/** HomeWizard's local API v2 (APP-498), against a fake meter. */
import { describe, expect, test } from 'vitest'

import type {
  HomeWizardLocal,
  HomeWizardRequest,
} from '../../../../modules/homewizard-local'
import { pairHomeWizard, readHomeWizard, readPairedMeters } from './homewizard-client'

const SERIAL = '5c2fafabcdef'
const CERT = 'ab'.repeat(32)
const TOKEN = 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6'
const MEASUREMENT = {
  energy_import_t1_kwh: 10830.511,
  energy_import_t2_kwh: 2948.827,
  power_w: -543,
  external: [{ type: 'gas_meter', value: 2569.646 }],
}

/** A P1 meter at `ip` whose button is pressed after `presses` tries. */
function meter({
  ip = '192.168.1.42',
  presses = 0,
  moved,
}: { ip?: string; presses?: number; moved?: string } = {}) {
  const requests: HomeWizardRequest[] = []
  let tries = 0
  const at = moved ?? ip
  const native: HomeWizardLocal = {
    discover: async () => ({
      devices: [
        { serial: '5c2fafabcdef', productType: 'HWE-P1', name: 'P1 meter', ip: at, api: 'v2' },
      ],
      denied: false,
    }),
    request: async (request) => {
      requests.push(request)
      if (request.ip !== at) throw new Error('unreachable')
      if (request.path === '/api/user') {
        tries += 1
        return tries > presses
          ? { status: 200, body: JSON.stringify({ token: TOKEN, name: 'local/gather' }), certificate: CERT }
          : { status: 403, body: '{"error":"user:press-button"}', certificate: CERT }
      }
      if (request.token !== TOKEN || request.certificate !== CERT) {
        return { status: 401, body: '', certificate: CERT }
      }
      return { status: 200, body: JSON.stringify(MEASUREMENT), certificate: CERT }
    },
  }
  return { native, requests }
}

function clock() {
  let now = 0
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms
    },
  }
}

describe('pairHomeWizard', () => {
  test('asks until the button is pressed, then reads with the new token and certificate', async () => {
    const { native, requests } = meter({ presses: 3 })
    const outcome = await pairHomeWizard(native, { ip: '192.168.1.42', serial: SERIAL }, clock())
    expect(outcome).toEqual({
      kind: 'paired',
      meter: {
        token: TOKEN,
        certificate: CERT,
        counters: {
          energy_import_t1_kwh: 10830.511,
          energy_import_t2_kwh: 2948.827,
          gas: 2569.646,
        },
      },
    })
    expect(requests.filter((each) => each.path === '/api/user')).toHaveLength(4)
    // Pairing has no certificate to pin yet; reading pins the one it saw.
    expect(requests[0]).toMatchObject({ method: 'POST', body: '{"name":"local/gather"}' })
    expect(requests[0]?.certificate).toBeUndefined()
    // The certificate must name the serial Bonjour found.
    expect(requests[0]?.serial).toBe(SERIAL)
    expect(requests.at(-1)).toMatchObject({ path: '/api/measurement', certificate: CERT })
  })

  test('gives up after 30 seconds without the button', async () => {
    const { native, requests } = meter({ presses: 1000 })
    expect(await pairHomeWizard(native, { ip: '192.168.1.42', serial: SERIAL }, clock())).toEqual({ kind: 'timedOut' })
    expect(requests).toHaveLength(30)
  })

  test('a meter that does not answer, or stops being asked', async () => {
    const { native } = meter()
    expect(await pairHomeWizard(native, { ip: '192.168.1.9', serial: SERIAL }, clock())).toEqual({ kind: 'unreachable' })
    expect(
      await pairHomeWizard(native, { ip: '192.168.1.42', serial: SERIAL }, { ...clock(), cancelled: () => true }),
    ).toEqual({ kind: 'cancelled' })
  })
})

describe('readHomeWizard', () => {
  test('a refused token or certificate reads nothing', async () => {
    const { native } = meter()
    expect(
      await readHomeWizard(native, { ip: '192.168.1.42', token: 'other', certificate: CERT }),
    ).toBeNull()
  })
})

describe('readPairedMeters', () => {
  const device = { serial: '5c2fafabcdef', lastIp: '192.168.1.42', token: TOKEN, certificate: CERT }

  test('reads a meter where it was', async () => {
    const { native } = meter()
    expect(await readPairedMeters(native, [device])).toEqual([
      expect.objectContaining({ serial: device.serial, ip: '192.168.1.42' }),
    ])
  })

  test('finds a meter that moved by its serial', async () => {
    const { native } = meter({ moved: '192.168.1.77' })
    expect(await readPairedMeters(native, [device])).toEqual([
      expect.objectContaining({ serial: device.serial, ip: '192.168.1.77' }),
    ])
  })

  test('away from home nothing answers and nothing is read', async () => {
    const away: HomeWizardLocal = {
      request: async () => {
        throw new Error('unreachable')
      },
      discover: async () => ({ devices: [], denied: false }),
    }
    expect(await readPairedMeters(away, [device])).toEqual([])
  })
})
