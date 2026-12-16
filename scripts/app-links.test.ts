/**
 * Keeps the site files, the app config and the link config in step: the
 * standard's test (app-links 2.2.0) with Gather's values, plus the variants of
 * `apps/mobile/app.config.ts`.
 */
import fs from 'node:fs'
import { INVITE_CODE, inviteUrl } from '@gather/core/groups'
import { afterEach, describe, expect, it, vi } from 'vitest'
import appConfig from '../apps/mobile/app.config'
import {
  APP_LINK_APP_IDS,
  APP_LINK_HOST,
  APP_LINK_SCHEMES,
  APP_LINKS,
  appLinks,
  buildAasa,
} from '../apps/mobile/src/lib/app-links'

const AASA = 'public/.well-known/apple-app-site-association'
const CODE = '3fa9c01e'

describe('site files', () => {
  it("serves the config's apple-app-site-association", () => {
    expect(JSON.parse(fs.readFileSync(AASA, 'utf8'))).toEqual(
      buildAasa(APP_LINK_APP_IDS, APP_LINKS),
    )
  })

  it('serves it as application/json', () => {
    expect(fs.readFileSync('public/_headers', 'utf8')).toMatch(
      /^\/\.well-known\/apple-app-site-association\n\s+Content-Type: application\/json$/m,
    )
  })
})

describe('link routing', () => {
  it('opens the link the apps share', () => {
    const link = inviteUrl(`https://${APP_LINK_HOST}`, CODE)
    expect(link).toBe('https://gather.appelent.nl/join?code=3fa9c01e')
    expect(appLinks.systemPath(link)).toBe(`/join?code=${CODE}`)
  })

  it.each([
    `https://${APP_LINK_HOST}/join/?code=${CODE}&utm=x`,
    `https://GATHER.appelent.nl/join?code=${CODE}`,
    `gather://join?code=${CODE}`,
    `gather-preview:///join?code=${CODE}`,
    `gather-dev://join?code=${CODE}&code=00000000`,
    `/join?code=${CODE}`,
  ])('opens %s', (url) => {
    expect(appLinks.systemPath(url)).toBe(`/join?code=${CODE}`)
  })

  it.each([
    `https://${APP_LINK_HOST}/join`,
    `https://${APP_LINK_HOST}/join?code=ABC`,
    `https://${APP_LINK_HOST}/join?code=${CODE}0`,
    'gather://join?code=%E0%A4%A',
  ])('opens %s as the empty join form', (url) => {
    expect(appLinks.systemPath(url)).toBe('/join')
  })

  it.each([
    `https://evil.example/join?code=${CODE}`,
    `https://${APP_LINK_HOST}:444/join?code=${CODE}`,
    `https://${APP_LINK_HOST}/groups`,
    `gather://join//${CODE}`,
  ])('sends %s home', (url) => {
    expect(appLinks.systemPath(url)).toBe('/')
  })

  it.each([
    'gather://quick?action=task-new',
    'gather://drop',
    'gather://sso-callback?code=1',
    'gather-dev://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8092',
  ])('passes %s through', (url) => {
    expect(appLinks.systemPath(url)).toBe(url)
  })

  it('remembers only the claimed pathname, with its valid code', () => {
    expect(appLinks.routeFromPathname('/join', { code: CODE, x: '1' })).toBe(
      `/join?code=${CODE}`,
    )
    expect(appLinks.routeFromPathname('/settings/groups')).toBeNull()
  })

  it('takes exactly the codes the server generates', () => {
    const [link] = APP_LINKS
    expect('query' in link && link.query.code).toEqual(INVITE_CODE)
    expect(fs.readFileSync('convex/groups.ts', 'utf8')).toContain(
      'inviteCode: crypto.randomUUID().slice(0, 8)',
    )
    expect(crypto.randomUUID().slice(0, 8)).toMatch(INVITE_CODE)
  })
})

describe('the phone variants', () => {
  afterEach(() => vi.unstubAllEnvs())

  const resolve = (variant: string) => {
    vi.stubEnv('APP_VARIANT', variant)
    return appConfig({ config: {} } as Parameters<typeof appConfig>[0])
  }
  const appId = (variant: string) => {
    const { ios } = resolve(variant)
    return `${ios?.appleTeamId}.${ios?.bundleIdentifier}`
  }

  it.each(['production', 'preview'])('%s claims the web host', (variant) => {
    expect(resolve(variant).ios?.associatedDomains).toEqual([
      `applinks:${APP_LINK_HOST}`,
      `webcredentials:${APP_LINK_HOST}`,
    ])
  })

  it('development claims nothing, not even an empty entitlement', () => {
    expect(resolve('development').ios).not.toHaveProperty('associatedDomains')
  })

  it('lists Preview first, as iOS follows the file in order', () => {
    expect(APP_LINK_APP_IDS).toEqual([appId('preview'), appId('production')])
  })

  it('knows every scheme', () => {
    expect(
      ['production', 'preview', 'development'].map((v) => resolve(v).scheme),
    ).toEqual([...APP_LINK_SCHEMES])
  })
})
