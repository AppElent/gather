import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { RecipeThumbnail } from './RecipeThumbnail'

test('a photograph is the photograph', () => {
  const { container } = render(
    <RecipeThumbnail src="https://example.test/stamppot.jpg" title="Stamppot" />,
  )

  expect(container.querySelector('img')).toHaveAttribute(
    'src',
    'https://example.test/stamppot.jpg',
  )
  expect(container.querySelector('[data-initial]')).toBeNull()
  expect(container.querySelector('[data-tile]')).toBeNull()
})

test('no photograph, or a query that came back empty, is the first letter on the Kitchen wash', () => {
  const { container, rerender } = render(<RecipeThumbnail title="minestrone" />)
  const box = () => container.querySelector('[data-initial]')
  expect(box()).toHaveAttribute('data-initial', 'M')
  expect(box()).toHaveTextContent('M')
  expect(box()?.className).toContain('bg-[var(--kitchen-wash)]')
  expect(container.querySelector('img')).toBeNull()

  rerender(<RecipeThumbnail src={null} title="ijsthee" onWash />)
  expect(box()).toHaveAttribute('data-initial', 'IJ')
  expect(box()?.className).toContain('bg-[var(--surface)]')
})

test('a title with no letter is the Kitchen tile', () => {
  const { container } = render(<RecipeThumbnail title="🍕 123" />)
  expect(container.querySelector('[data-initial]')).toBeNull()
  expect(container.querySelector('[data-tile]')).toHaveAttribute(
    'data-group',
    'kitchen',
  )
})
