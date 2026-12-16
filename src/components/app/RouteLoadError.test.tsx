import { act, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { renderWithI18n } from '../../lib/i18n/testing'
import { changeDraft, discardDraft, flushAll } from '../notes/noteDrafts'
import { RouteLoadError } from './RouteLoadError'

test('offers reload only after the pending note saves', async () => {
  let finish!: () => void
  const save = new Promise<void>((resolve) => {
    finish = resolve
  })
  const key = 'user:group:note'
  changeDraft(key, { body: 'packing' }, () => save, {
    title: 'Holiday',
    body: '',
    updatedAt: 1,
  })
  flushAll()
  try {
    renderWithI18n(
      <RouteLoadError
        error={
          new TypeError(
            'Failed to fetch dynamically imported module: /assets/energy-old.js',
          )
        }
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('Back')
    expect(screen.queryByRole('button')).toBeNull()
    await act(async () => finish())
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
  } finally {
    discardDraft(key)
  }
})

test('a persistent import failure without drafts offers a manual retry', () => {
  renderWithI18n(
    <RouteLoadError
      error={new TypeError('Importing a module script failed.')}
    />,
    { locale: 'nl' },
  )
  expect(screen.getByRole('alert').textContent).toContain('verbinding')
  expect(screen.getByRole('button')).toBeTruthy()
})

test('ordinary errors keep the router fallback', () => {
  renderWithI18n(<RouteLoadError error={new Error('Query failed')} />)
  expect(screen.queryByRole('alert')).toBeNull()
})
