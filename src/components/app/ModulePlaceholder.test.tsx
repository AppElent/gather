import { screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { renderWithI18n } from '../../lib/i18n/testing'
import { ModulePlaceholder, storesFor } from './ModulePlaceholder'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
const LINKS = {
  appStore: 'https://apps.example/gather',
  googlePlay: 'https://play.example/gather',
}

test('says the Module is on the phone app, without a planned pill (APP-1262)', () => {
  renderWithI18n(<ModulePlaceholder moduleId="recurring-costs" />)
  expect(screen.getByRole('heading', { name: 'Recurring costs' })).toBeDefined()
  expect(screen.getByText('This Module is on the phone app.')).toBeDefined()
  expect(screen.queryByText('Module planned')).toBeNull()
  // No store listing yet (APP-10), so no link.
  expect(screen.queryByRole('link')).toBeNull()
})

test('names the module in the reader’s language', () => {
  renderWithI18n(<ModulePlaceholder moduleId="savings-goals" />, {
    locale: 'nl',
  })
  expect(
    screen.getByText('Deze module staat in de telefoonapp.'),
  ).toBeDefined()
})

test('links the visitor’s own store once listings exist', () => {
  renderWithI18n(
    <ModulePlaceholder
      moduleId="recurring-costs"
      userAgent={IPHONE}
      links={LINKS}
    />,
  )
  expect(
    screen.getByRole('link', { name: 'Get it on App Store' }),
  ).toHaveProperty('href', LINKS.appStore)
  expect(screen.queryByRole('link', { name: /Google Play/ })).toBeNull()
})

describe('storesFor', () => {
  test('offers the visitor’s platform, or both on a desktop', () => {
    expect(storesFor(IPHONE, LINKS).map((s) => s.store)).toEqual(['appStore'])
    expect(storesFor(ANDROID, LINKS).map((s) => s.store)).toEqual([
      'googlePlay',
    ])
    expect(storesFor(DESKTOP, LINKS).map((s) => s.store)).toEqual([
      'appStore',
      'googlePlay',
    ])
  })

  test('offers nothing before the listings exist', () => {
    expect(storesFor(DESKTOP, {})).toEqual([])
  })
})
