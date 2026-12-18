import { describe, expect, it } from 'vitest'
import {
  formatRecipeTime,
  hasAllTags,
  recipeInitial,
  tagsByUse,
} from '../recipeLook'

describe('recipeInitial', () => {
  it('takes the first letter, upper-cased', () => {
    expect(recipeInitial('minestrone')).toBe('M')
    expect(recipeInitial('Échalote tart')).toBe('É')
  })

  it('skips digits, emoji and punctuation', () => {
    expect(recipeInitial('3-bean chili')).toBe('B')
    expect(recipeInitial('🍝 pasta')).toBe('P')
    expect(recipeInitial('"Oma\'s" soep')).toBe('O')
  })

  it('treats Dutch ij as one letter', () => {
    expect(recipeInitial('ijsthee')).toBe('IJ')
    expect(recipeInitial('IJskoffie')).toBe('IJ')
    expect(recipeInitial('Inktvis')).toBe('I')
  })

  it('is null without a letter', () => {
    expect(recipeInitial('')).toBeNull()
    expect(recipeInitial('123 🍕')).toBeNull()
  })
})

describe('formatRecipeTime', () => {
  const words = {
    minutes: '{minutes} min',
    hours: '{hours} h',
    hoursMinutes: '{hours} h {minutes} min',
  }

  it('writes minutes under an hour', () => {
    expect(formatRecipeTime(45, words)).toBe('45 min')
  })

  it('writes hours, with the rest in minutes', () => {
    expect(formatRecipeTime(60, words)).toBe('1 h')
    expect(formatRecipeTime(180, words)).toBe('3 h')
    expect(formatRecipeTime(90, words)).toBe('1 h 30 min')
  })

  it('is null without a time', () => {
    expect(formatRecipeTime(undefined, words)).toBeNull()
    expect(formatRecipeTime(0, words)).toBeNull()
  })
})

describe('tagsByUse', () => {
  it('orders tags by how many recipes carry them, then alphabetically', () => {
    expect(
      tagsByUse(
        [
          { tags: ['pasta', 'snel'] },
          { tags: ['snel', 'vegetarisch'] },
          { tags: ['snel', 'pasta', 'ai'] },
          { tags: ['eenpans'] },
        ],
        ['ai'],
      ),
    ).toEqual(['snel', 'pasta', 'eenpans', 'vegetarisch'])
  })

  it('counts a tag once per recipe', () => {
    expect(tagsByUse([{ tags: ['a', 'a'] }, { tags: ['b'] }, { tags: ['b'] }])).toEqual(['b', 'a'])
  })
})

describe('hasAllTags', () => {
  it('keeps a recipe only when it has every chosen tag', () => {
    const recipe = { tags: ['snel', 'pasta'] }
    expect(hasAllTags(recipe, [])).toBe(true)
    expect(hasAllTags(recipe, ['snel', 'pasta'])).toBe(true)
    expect(hasAllTags(recipe, ['snel', 'vegetarisch'])).toBe(false)
  })
})
