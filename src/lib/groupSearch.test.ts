import { en } from '@gather/core/messages'
import { describe, expect, test } from 'vitest'
import {
  inModule,
  moduleArgs,
  resultContext,
  resultLink,
  resultModule,
  type SearchResult,
} from './groupSearch'

/** Web Group search (APP-1262): where each result opens and how it reads. */

const row = (fields: Partial<SearchResult>): SearchResult => ({
  id: 'r1',
  type: 'recipe',
  title: 'Pea soup',
  tags: [],
  excerpt: '',
  creationTime: 0,
  ...fields,
})

const task = row({ type: 'task', title: 'Call plumber', listName: 'Home' })
const grocery = row({
  type: 'task',
  title: 'Milk',
  listName: 'Shopping',
  listKind: 'groceries',
})

describe('groupSearch', () => {
  test('a grocery item opens in Groceries, a task in Tasks', () => {
    expect(resultModule(grocery)).toBe('groceries')
    expect(resultLink(grocery)).toEqual({
      to: '/groceries/item/$itemId',
      params: { itemId: 'r1' },
    })
    expect(resultModule(task)).toBe('tasks')
    expect(resultLink(task)).toEqual({
      to: '/tasks/task/$taskId',
      params: { taskId: 'r1' },
    })
  })

  test('a tasting opens in its own Module, and one with no Kind nowhere', () => {
    expect(resultLink(row({ type: 'tasting', kind: 'wine' }))).toEqual({
      to: '/wines/$subjectId',
      params: { subjectId: 'r1' },
    })
    expect(resultLink(row({ type: 'tasting' }))).toBeNull()
  })

  test('says what a result is and where it sits', () => {
    expect(resultContext(grocery, en, 'en')).toBe('Grocery item · Shopping')
    expect(
      resultContext(
        row({ type: 'calendarEvent', calendarName: 'Family', date: '2026-12-24' }),
        en,
        'en',
      ),
    ).toBe('Event · Family · Dec 24, 2026')
    expect(resultContext(row({ tags: ['soup', 'winter'] }), en, 'en')).toBe(
      'Recipe · soup, winter',
    )
    expect(resultContext(row({ type: 'note', excerpt: 'Buy paint' }), en, 'en')).toBe(
      'Note · Buy paint',
    )
  })

  test('asks every web type by default, and one type per Module', () => {
    expect(moduleArgs(undefined).accepts).toContain('loyaltyCard')
    expect(moduleArgs('groceries')).toEqual({
      accepts: ['task'],
      lists: 'groceries',
    })
    expect(moduleArgs('beers')).toEqual({ accepts: ['tasting'], kind: 'beer' })
  })

  test('Tasks and Groceries split the task rows between them', () => {
    expect(inModule([task, grocery], 'groceries')).toEqual([grocery])
    expect(inModule([task, grocery], 'tasks')).toEqual([task])
    expect(inModule([task, grocery], undefined)).toEqual([task, grocery])
  })
})
