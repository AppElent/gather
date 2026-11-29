import { describe, expect, test } from 'vitest'
import { watchPairingContext, watchUnpairedContext } from './watch-pairing-context'

const key = `gw_${'0123456789abcdef'.repeat(4)}`
const group = { id: 'g1', name: 'Verbeek' }

describe('watchPairingContext', () => {
  test('carries the key, the site origin and the Group', () => {
    expect(
      watchPairingContext({ deviceId: 'd1', key, siteUrl: 'https://happy-otter-123.convex.site' }, group, [
        'cards',
        'groceries',
      ]),
    ).toEqual({
      deviceKey: key,
      siteUrl: 'https://happy-otter-123.convex.site',
      groupId: 'g1',
      groupName: 'Verbeek',
      moduleOrder: ['cards', 'groceries'],
    })
  })

  test('never puts the device id in the context', () => {
    const context = watchPairingContext({ deviceId: 'd1', key, siteUrl: 'https://x.convex.site/' }, group)
    expect(Object.values(context)).not.toContain('d1')
    expect(context.siteUrl).toBe('https://x.convex.site')
  })

  test.each([
    ['a short key', { key: 'gw_abc', siteUrl: 'https://x.convex.site' }],
    ['an upper-case key', { key: key.toUpperCase().replace('GW_', 'gw_'), siteUrl: 'https://x.convex.site' }],
    ['plain http', { key, siteUrl: 'http://x.convex.site' }],
    ['a path', { key, siteUrl: 'https://x.convex.site/watch' }],
    ['a query', { key, siteUrl: 'https://x.convex.site/?a=1' }],
  ])('refuses %s', (_, answer) => {
    expect(() => watchPairingContext({ deviceId: 'd1', ...answer }, group)).toThrow()
  })
})

test('the unpaired context', () => {
  expect(watchUnpairedContext()).toEqual({ unpaired: true })
})
