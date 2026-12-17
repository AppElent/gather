/**
 * A stand-in for Albert Heijn's login and app API, so Naar AH can be walked on
 * a simulator without an AH account (APP-1191). It answers the requests of
 * `packages/core/src/groceries/ah.ts`, and only on this Mac.
 *
 *   pnpm mock:ah
 *
 * `GET /_mode/<mode>` changes how it answers, `GET /_list` shows what a push
 * put on the list, and `GET /_reset` starts over. How to point the app at it:
 * docs/runbooks/mobile-verification.md, "Naar AH on a mock of AH".
 */
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const PORT = 8793
const SLOW_MS = 4_000

export const MODES = {
  ok: 'every request works',
  refused: 'a push gets a 500',
  partial: 'the first batch of a push works, the rest get a 500',
  offline: 'the connection drops on every API call',
  slow: `every API call takes ${SLOW_MS / 1000} seconds`,
  'login-refused': 'the login code gets a 400',
  'login-expired': 'a push and a token refresh get a 401',
}

const PRODUCTS = [
  ['AH Halfvolle melk', '1 l', 1.19, false],
  ['AH Volle melk', '1 l', 1.29, false],
  ['AH Biologisch Halfvolle melk', '1 l', 1.49, true],
  ['AH Boerenkaas jong belegen', '400 g', 5.99, true],
  ['AH Scharreleieren', '10 stuks', 2.89, false],
  ['AH Bananen', '1 kg', 1.99, false],
  ['AH Volkoren brood', '800 g', 1.89, false],
  ['AH Roomboter ongezouten', '250 g', 2.69, false],
].map(([title, salesUnitSize, currentPrice, isBonus], index) => ({
  webshopId: 1001 + index,
  title,
  salesUnitSize,
  currentPrice,
  isBonus,
}))

const TOKEN = {
  access_token: 'mock-access',
  refresh_token: 'mock-refresh',
  expires_in: 604_800,
}

function search(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const products = PRODUCTS.filter((product) =>
    words.some((word) => product.title.toLowerCase().includes(word)),
  )
  return { products, page: { totalElements: products.length } }
}

/** The body, or null when it is not JSON or the app hung up halfway. */
async function readJson(request) {
  try {
    let raw = ''
    for await (const chunk of request) raw += chunk
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** The server, not listening yet. Its mode and list live as long as it does. */
export function createMockAh({ slowMs = SLOW_MS } = {}) {
  let mode = 'ok'
  let list = []
  let pushes = 0

  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://mock.invalid')
    const route = `${request.method} ${url.pathname}`
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(body))
    }

    if (route.startsWith('GET /_mode/')) {
      const next = url.pathname.slice('/_mode/'.length)
      if (!Object.hasOwn(MODES, next)) return send(400, { modes: MODES })
      mode = next
      pushes = 0
      return send(200, { mode })
    }
    if (route === 'GET /_list') return send(200, { mode, items: list })
    if (route === 'GET /_reset') {
      mode = 'ok'
      list = []
      pushes = 0
      return send(200, { mode, items: list })
    }
    if (route === 'GET /secure/oauth/authorize') {
      response.writeHead(302, { Location: 'appie://login-exit?code=mock-code' })
      return response.end()
    }

    const body = await readJson(request)
    if (mode === 'offline') return request.socket.destroy()
    if (mode === 'slow')
      await new Promise((resolve) => setTimeout(resolve, slowMs))

    switch (route) {
      case 'POST /mobile-auth/v1/auth/token':
        if (mode === 'login-refused' || !body?.code)
          return send(400, { code: 'INVALID_CODE' })
        return send(200, TOKEN)
      case 'POST /mobile-auth/v1/auth/token/refresh':
        return mode === 'login-expired' ? send(401, {}) : send(200, TOKEN)
      case 'POST /mobile-auth/v1/auth/token/anonymous':
        return send(200, TOKEN)
      case 'GET /mobile-services/product/search/v2':
        if (!request.headers.authorization) return send(401, {})
        return send(200, search(url.searchParams.get('query') ?? ''))
      case 'PATCH /mobile-services/shoppinglist/v2/items': {
        if (!request.headers.authorization || mode === 'login-expired')
          return send(401, {})
        if (!Array.isArray(body?.items)) return send(400, {})
        pushes += 1
        if (mode === 'refused' || (mode === 'partial' && pushes > 1))
          return send(500, {})
        // AH merges by text: a second push sets the same line again.
        const pushed = new Set(body.items.map((item) => item.description))
        list = [
          ...list.filter((item) => !pushed.has(item.description)),
          ...body.items,
        ]
        return send(200, {})
      }
      default:
        return send(404, { route })
    }
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.MOCK_AH_PORT) || PORT
  createMockAh().listen(port, '127.0.0.1', () => {
    const address = `http://127.0.0.1:${port}`
    console.log(`Mock AH on ${address}`)
    for (const [mode, what] of Object.entries(MODES))
      console.log(`  ${address}/_mode/${mode}  ${what}`)
  })
}
