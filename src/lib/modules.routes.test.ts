import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { WEB_MODULES, type WebModuleId } from '@gather/core/modules'
import { describe, expect, test } from 'vitest'
import { ROUTES } from './links'

/**
 * Every Module is reachable at its one top-level address (ADR-0031).
 *
 * `ROUTES` gives each Module its address from a `Record<WebModuleId, …>` checked
 * against the generated route tree by TypeScript. What TypeScript cannot
 * check is the route file being on disk at all, so that is asserted here.
 */
describe('every Module at its ambient address', () => {
  const base = join(process.cwd(), 'src/routes/_app')

  test('the phone-only emergency kit has no web destination', () => {
    expect(ROUTES).not.toHaveProperty('emergencyKit')
    expect(WEB_MODULES.map(module => module.id)).not.toContain('emergencyKit')
  })

  for (const module of WEB_MODULES) {
    test(`${module.id} has a route file under _app`, () => {
      const segment = ROUTES[module.id as WebModuleId].slice(1)
      expect(segment).not.toBe('')
      const candidates = [
        join(base, `${segment}.tsx`),
        join(base, segment, 'index.tsx'),
      ]
      expect(candidates.some((path) => existsSync(path))).toBe(true)
    })
  }
})
