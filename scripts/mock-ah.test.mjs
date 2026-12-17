import { once } from 'node:events'
import { connect } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ahAuthorizeUrl,
  exchangeAhCode,
  parseAhCallback,
  pushToAh,
  searchAhProducts,
} from '../packages/core/src/groceries/ah.ts'
import { createMockAh } from './mock-ah.mjs'

let server
let base
let hosts

/** The phone's transport (`ah-transport.ts`), without its time limit. */
const transport = async ({ url, ...request }) => {
  try {
    const response = await fetch(url, request)
    return { status: response.status, body: await response.json() }
  } catch {
    return { status: 'offline' }
  }
}
const get = async (path) => (await fetch(`${base}${path}`)).json()
const login = () => exchangeAhCode('mock-code', 'install', transport, 0, hosts)
const push = async (count) => {
  const { session } = await login()
  return pushToAh({
    items: Array.from({ length: count }, (_, n) => ({ title: `item ${n}` })),
    session,
    installationId: 'install',
    transport,
    now: () => 0,
    onSession: () => {},
    hosts,
  })
}

beforeEach(async () => {
  server = createMockAh({ slowMs: 1 }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`
  hosts = { api: base, login: base }
})
afterEach(() => server.close())

// The app's own client against the mock, so the two cannot drift apart.
describe('mock AH', () => {
  it('logs in, searches and takes a push, once per line', async () => {
    const page = await fetch(ahAuthorizeUrl(hosts), { redirect: 'manual' })
    expect(parseAhCallback(page.headers.get('location'))).toBe('mock-code')
    expect((await login()).kind).toBe('ok')

    const found = await searchAhProducts({
      query: 'melk',
      token: { current: null },
      installationId: 'install',
      transport,
      hosts,
    })
    expect(found).toMatchObject({ kind: 'ok', total: 3 })

    expect(await push(2)).toEqual({ kind: 'done', sent: 2 })
    await push(2)
    expect((await get('/_list')).items).toHaveLength(2)
    expect((await get('/_reset')).items).toEqual([])
  })

  it.each([
    ['refused', { kind: 'failed', sent: 0 }],
    ['partial', { kind: 'failed', sent: 25 }],
    ['login-expired', { kind: 'login', sent: 0 }],
    ['slow', { kind: 'done', sent: 30 }],
  ])('%s', async (mode, result) => {
    await get(`/_mode/${mode}`)
    expect(await push(30)).toMatchObject(result)
  })

  it('offline and login-refused stop a login', async () => {
    await get('/_mode/offline')
    expect(await login()).toEqual({ kind: 'offline' })
    await get('/_mode/login-refused')
    expect(await login()).toEqual({ kind: 'refused', status: 400 })
  })

  it('a search without a token gets a 401', async () => {
    const answer = await fetch(
      `${base}/mobile-services/product/search/v2?query=melk`,
    )
    expect(answer.status).toBe(401)
  })

  it('survives an app that hangs up halfway through a request', async () => {
    const socket = connect(server.address().port, '127.0.0.1')
    const received = once(server, 'request')
    socket.write(
      'POST /mobile-auth/v1/auth/token HTTP/1.1\r\nHost: mock\r\nContent-Length: 100\r\n\r\n{',
    )
    const [request] = await received
    const closed = new Promise((resolve) => request.once('close', resolve))
    socket.destroy()
    await closed
    expect((await login()).kind).toBe('ok')
  })

  it('names its modes when asked for one it does not have', async () => {
    expect(Object.keys((await get('/_mode/nope')).modes)).toContain('partial')
  })
})
