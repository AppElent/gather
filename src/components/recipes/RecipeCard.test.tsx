import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { RecipeCard } from './RecipeCard'

const recipe = {
  title: 'Sunday Roast',
  rating: 4,
  tags: ['dinner', 'comfort food'],
  imageUrl: 'https://example.com/photo.jpg',
  time: '1 h 30 min',
}

test('grid mode shows title, stars, time, tags, and photo', () => {
  const { container } = render(<RecipeCard recipe={recipe} mode="grid" />)
  expect(screen.getByText('Sunday Roast')).toBeInTheDocument()
  expect(
    screen.getByText('★★★★ · 1 h 30 min · dinner, comfort food'),
  ).toBeInTheDocument()
  expect(container.querySelector('img')).toHaveAttribute(
    'src',
    'https://example.com/photo.jpg',
  )
})

test('recipes without a photo show their first letter, not a broken image', () => {
  const { container } = render(
    <RecipeCard recipe={{ ...recipe, imageUrl: null }} mode="grid" />,
  )
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('[data-initial]')).toHaveAttribute(
    'data-initial',
    'S',
  )
})

test('a recipe without a time or tags leaves them out', () => {
  render(
    <RecipeCard
      recipe={{ ...recipe, time: null, tags: [], rating: undefined }}
      mode="grid"
    />,
  )
  expect(screen.queryByText(/·/)).toBeNull()
})

test('compact mode renders the same content in a row layout', () => {
  const { container } = render(<RecipeCard recipe={recipe} mode="compact" />)
  expect(screen.getByText('Sunday Roast')).toBeInTheDocument()
  expect(container.querySelector('img')).toBeInTheDocument()
})

test('banner mode puts the title on a scrim over a photo, and in ink without one', () => {
  const { container, rerender } = render(
    <RecipeCard recipe={recipe} mode="banner" />,
  )
  expect(screen.getByText('★★★★ · 1 h 30 min')).toBeInTheDocument()
  expect(container.querySelector('.bg-gradient-to-t')).not.toBeNull()

  rerender(<RecipeCard recipe={{ ...recipe, imageUrl: null }} mode="banner" />)
  expect(container.querySelector('.bg-gradient-to-t')).toBeNull()
  expect(container.querySelector('[data-initial]')).not.toBeNull()
})
