import type { App } from '@modelcontextprotocol/ext-apps'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RecipeCardResult } from '../types'
import { viewText } from './i18n'
import { RecipeCard } from './RecipeCard'

const result: RecipeCardResult = {
  view: 'recipe-card',
  groupId: 'group_1',
  groupName: 'Thuis',
  recipe: {
    id: 'recipe_1',
    title: 'Minestrone',
    ingredients: ['1 ui'],
    steps: ['Snijd de ui.'],
    tags: [],
    prepMinutes: 75,
  },
}

function show(recipe: Partial<RecipeCardResult['recipe']> = {}) {
  return render(
    <RecipeCard
      app={{ openLink: vi.fn() } as unknown as App}
      result={{ ...result, recipe: { ...result.recipe, ...recipe } }}
      text={viewText('nl')}
      reload={vi.fn()}
      header={null}
    />,
  )
}

afterEach(cleanup)

describe('RecipeCard view (APP-1258)', () => {
  it('shows the first letter beside the title when there is no photo', () => {
    const { container } = show()
    expect(container.querySelector('.recipe-initial')?.textContent).toBe('M')
    expect(container.querySelector('img')).toBeNull()
  })

  it('shows the photo, and no letter, when there is one', () => {
    const { container } = show({ imageUrl: 'https://example.test/soup.jpg' })
    expect(container.querySelector('.recipe-initial')).toBeNull()
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'https://example.test/soup.jpg',
    )
  })

  it('writes a long cooking time in hours', () => {
    show()
    expect(screen.getByText('1 u 15 min')).toBeInTheDocument()
  })
})
