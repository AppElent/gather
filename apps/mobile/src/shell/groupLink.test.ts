import { describe, expect, test } from 'vitest'

import type { Id } from '../convex/api'
import { groupLinkTarget, nativeDestinationForGroupLink } from './groupLink'

describe('nativeDestinationForGroupLink', () => {
  test('a task or an event opens its detail screen (a notification’s tap)', () => {
    expect(nativeDestinationForGroupLink(['tasks', 'task', 'k57abc'])).toEqual({
      pathname: '/all/tasks/task/[taskId]',
      params: { taskId: 'k57abc' },
    })
    expect(nativeDestinationForGroupLink(['calendar', 'j9xyz'])).toEqual({
      pathname: '/all/calendar/[eventId]',
      params: { eventId: 'j9xyz' },
    })
  })

  test('the cheapest-hours push opens Energy › Prices on its day (APP-499)', () => {
    expect(
      nativeDestinationForGroupLink(['energy', 'prices', '2026-11-24']),
    ).toEqual({ pathname: '/all/energy/prices', params: { day: '2026-11-24' } })
  })

  test('the daily pushes open Calendar on a day, a recipe, or the Meal planner on a day (APP-1261)', () => {
    expect(
      nativeDestinationForGroupLink(['calendar', 'day', '2026-12-09']),
    ).toEqual({ pathname: '/all/calendar', params: { day: '2026-12-09' } })
    expect(nativeDestinationForGroupLink(['recipes', 'r1'])).toEqual({
      pathname: '/all/recipes/recipe',
      params: { recipeId: 'r1' },
    })
    expect(
      nativeDestinationForGroupLink(['meal-planner', '2026-12-08']),
    ).toEqual({
      pathname: '/all/meal-planner',
      params: { day: '2026-12-08', link: expect.any(String) },
    })
    expect(nativeDestinationForGroupLink(['groceries'])).toBe('/all/groceries')
    expect(
      nativeDestinationForGroupLink(['calendar', 'e7', '2026-12-18']),
    ).toEqual({
      pathname: '/all/calendar/[eventId]',
      params: { eventId: 'e7', occurrenceDate: '2026-12-18' },
    })
  })

  // An old `/g/<slug>/…` link's Module and All addresses are retired (APP-81).
  test.each([
    [[]],
    [['all']],
    [['tasks']],
    [['all', 'tasks']],
    [['cheeses']],
    [['baby']],
    [['tasks', 'task', '../settings']],
    [['tasks', 'k57abc']],
    [['calendar', 'j9', 'edit']],
    [['recipes']],
    [['recipes', 'r1', 'edit']],
    [['calendar', 'day', 'tomorrow']],
    [['meal-planner']],
    [['meal-planner', 'next-week']],
    [['energy', 'prices']],
    [['energy', 'prices', 'tomorrow']],
    [['groceries', 'list1']],
  ])('refuses %j, so the Group is left alone', (segments) => {
    expect(nativeDestinationForGroupLink(segments)).toBeNull()
  })
})

describe('groupLinkTarget', () => {
  const groups = [{ _id: 'g_willow' as Id<'groups'>, slug: 'willow' }]

  test('a kit review opens the batch only in a Group the Member belongs to', () => {
    const segments = ['emergency-kit', 'batch', 'j9xyz']
    expect(groupLinkTarget({ groupSlug: 'willow', segments }, groups)).toEqual({
      groupId: 'g_willow',
      href: {
        pathname: '/all/emergency-kit/batch',
        params: { batchId: 'j9xyz' },
      },
    })
    expect(
      groupLinkTarget({ groupSlug: 'unknown', segments }, groups),
    ).toBeNull()
  })

  test('resolves the slug to one of the Member’s Groups', () => {
    expect(
      groupLinkTarget(
        { groupSlug: 'willow', segments: ['calendar', 'j9xyz'] },
        groups,
      ),
    ).toEqual({
      groupId: 'g_willow',
      href: { pathname: '/all/calendar/[eventId]', params: { eventId: 'j9xyz' } },
    })
  })

  test('refuses a Group the Member is not in, and no link at all', () => {
    expect(
      groupLinkTarget(
        { groupSlug: 'elsewhere', segments: ['calendar', 'j9xyz'] },
        groups,
      ),
    ).toBeNull()
    expect(groupLinkTarget(null, groups)).toBeNull()
  })
})
