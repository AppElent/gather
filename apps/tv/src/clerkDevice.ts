// OAuth 2.0 Device Authorization Grant (RFC 8628) against Clerk's Frontend API.
const FAPI = process.env.EXPO_PUBLIC_CLERK_FAPI ?? ''
export const CLIENT_ID = process.env.EXPO_PUBLIC_TV_CLERK_CLIENT_ID ?? ''

export type DeviceCode = {
  device_code: string
  user_code: string
  verification_uri: string
  verification_uri_complete?: string
  expires_in: number
  interval: number
}

export type TokenSet = {
  access_token: string
  refresh_token?: string
  id_token?: string
  token_type: string
  expires_in: number
  scope?: string
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString()
const post = async (path: string, body: Record<string, string>) => {
  const res = await fetch(`${FAPI}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form(body),
  })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

export async function startDeviceAuthorization(scope: string): Promise<DeviceCode> {
  const { status, json } = await post('/oauth/device_authorization', { client_id: CLIENT_ID, scope })
  if (status !== 200) throw new Error(`device_authorization ${status}: ${JSON.stringify(json)}`)
  return json as unknown as DeviceCode
}

/** Polls until approved. Honours `interval` and `slow_down`. */
export async function pollForToken(code: DeviceCode, signal: { cancelled: boolean }): Promise<TokenSet> {
  let interval = code.interval
  const deadline = Date.now() + code.expires_in * 1000
  while (!signal.cancelled && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval * 1000))
    const { json } = await post('/oauth/token', {
      client_id: CLIENT_ID,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: code.device_code,
    })
    if (typeof json.access_token === 'string') return json as unknown as TokenSet
    if (json.error === 'authorization_pending') continue
    if (json.error === 'slow_down') { interval += 5; continue }
    throw new Error(`token: ${JSON.stringify(json)}`)
  }
  throw new Error('device code expired or cancelled')
}
