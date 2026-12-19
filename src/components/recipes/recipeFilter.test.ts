import { describe, expect, test } from 'vitest'
import { filterRecipes, recipeTags } from './recipeFilter'

const collection = [
  { title: 'Stamppot', tags: ['winter', 'Dutch'] },
  { title: 'Pea soup', tags: ['winter', 'soup', 'Dutch'] },
  { title: 'Gazpacho', tags: ['soup', 'summer'] },
  { title: 'Pancakes', tags: [] },
]

const titles = (query: string, tags: string[] = []) =>
  filterRecipes(collection, { query, tags }).map((r) => r.title)

describe('recipeTags', () => {
  test('lists each tag once, most used first, then alphabetically', () => {
    expect(recipeTags(collection)).toEqual([
      'Dutch',
      'soup',
      'winter',
      'summer',
    ])
  })

  test('never offers the AI marker, as the phone does not', () => {
    expect(
      recipeTags([
        { title: 'A', tags: ['AI', 'soup'] },
        { title: 'B', tags: ['AI'] },
      ]),
    ).toEqual(['soup'])
  })

  test('is empty for a collection without tags', () => {
    expect(recipeTags([{ title: 'Pancakes', tags: [] }])).toEqual([])
  })
})

describe('filterRecipes', () => {
  test('a blank search and no tag keep everything, in order', () => {
    expect(titles('')).toEqual(['Stamppot', 'Pea soup', 'Gazpacho', 'Pancakes'])
    expect(titles('   ')).toEqual(titles(''))
  })

  test('the search matches the title case-insensitively', () => {
    expect(titles('SOUP')).toEqual(['Pea soup'])
    expect(titles('  pan ')).toEqual(['Pancakes'])
  })

  test('the search reads the title only, not the tags', () => {
    expect(titles('winter')).toEqual([])
  })

  test('a tag keeps the recipes carrying it', () => {
    expect(titles('', ['soup'])).toEqual(['Pea soup', 'Gazpacho'])
  })

  test('several tags keep only the recipes carrying them all', () => {
    expect(titles('', ['winter', 'soup'])).toEqual(['Pea soup'])
    expect(titles('', ['summer', 'winter'])).toEqual([])
  })

  test('search and tags all have to match', () => {
    expect(titles('pa', ['soup'])).toEqual(['Gazpacho'])
    expect(titles('stamp', ['soup'])).toEqual([])
  })
})
