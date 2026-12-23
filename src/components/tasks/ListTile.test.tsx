import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ListTile } from './ListTile'

const plain = {
  provider: 'local',
  kind: 'plain',
  icon: 'list',
  color: 'home',
  grocery: false,
} as const

test('a plain list wears its initial on a tint (APP-1262)', () => {
  const { container } = render(<ListTile list={{ ...plain, name: 'Weekend' }} />)
  expect(container.textContent).toBe('W')
  expect(container.querySelector('[data-list-mark]')).not.toBeNull()
})

test('other kinds, chosen faces and old grocery lists keep their glyph', () => {
  for (const list of [
    { ...plain, kind: 'chores', icon: 'sparkles', name: 'House' },
    { ...plain, icon: 'gift', name: 'Gifts' },
    { ...plain, grocery: true, name: 'Groceries' },
  ] as const) {
    const { container, unmount } = render(<ListTile list={list} />)
    expect(container.querySelector('[data-list-mark]')).toBeNull()
    unmount()
  }
})
