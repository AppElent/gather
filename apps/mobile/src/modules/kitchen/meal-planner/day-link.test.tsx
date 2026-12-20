// @vitest-environment jsdom
/**
 * A day link shows its day, also in the week already open (APP-1880), and a
 * repeat link for the same day shows it again (APP-1883).
 */
import { createElement } from 'react'
import { beforeEach, expect, test } from 'vitest'

import { mount } from '../../../testing/dom'
import { type DayLayout, plannerDayParams, useDayLink } from './day-link'

const state = {
  shown: [] as DayLayout[],
  layout: (_date: string, _layout: DayLayout) => {},
}

function Planner({
  day,
  link,
  week,
}: {
  day?: string
  link?: string
  week: string
}) {
  state.layout = useDayLink(day, link, week, (layout) =>
    state.shown.push(layout),
  )
  return null
}

const monday = { y: 0, height: 100 }
const wednesday = { y: 200, height: 100 }

beforeEach(() => {
  state.shown = []
})

test('shows the linked day once it is laid out, and only then', () => {
  mount(createElement(Planner, { day: '2026-12-09', week: '2026-12-07' }))
  state.layout('2026-12-07', monday)
  expect(state.shown).toEqual([])
  state.layout('2026-12-09', wednesday)
  state.layout('2026-12-09', { y: 200, height: 140 })
  expect(state.shown).toEqual([wednesday])
})

test('a new day in the week already open shows it from its layout', () => {
  const { rerender } = mount(
    createElement(Planner, { day: '2026-12-09', week: '2026-12-07' }),
  )
  state.layout('2026-12-07', monday)
  state.layout('2026-12-09', wednesday)
  rerender(createElement(Planner, { day: '2026-12-07', week: '2026-12-07' }))
  expect(state.shown).toEqual([wednesday, monday])
})

test('a day in another week waits for that week’s rows', () => {
  const { rerender } = mount(
    createElement(Planner, { day: '2026-12-09', week: '2026-12-07' }),
  )
  state.layout('2026-12-09', wednesday)
  state.layout('2026-12-16', wednesday)
  rerender(createElement(Planner, { day: '2026-12-16', week: '2026-12-14' }))
  expect(state.shown).toEqual([wednesday])
  state.layout('2026-12-16', { y: 300, height: 80 })
  expect(state.shown).toEqual([wednesday, { y: 300, height: 80 }])
})

test('without a link nothing is shown', () => {
  mount(createElement(Planner, { week: '2026-12-07' }))
  state.layout('2026-12-07', monday)
  expect(state.shown).toEqual([])
})

test('a repeat link for the day already shown shows it again', () => {
  const { rerender } = mount(
    createElement(Planner, { day: '2026-12-09', link: 'a', week: '2026-12-07' }),
  )
  state.layout('2026-12-07', monday)
  state.layout('2026-12-09', wednesday)
  rerender(
    createElement(Planner, { day: '2026-12-09', link: 'b', week: '2026-12-07' }),
  )
  expect(state.shown).toEqual([wednesday, wednesday])
})

test('a repeat link from another week waits for the day’s week again', () => {
  const { rerender } = mount(
    createElement(Planner, { day: '2026-12-09', link: 'a', week: '2026-12-07' }),
  )
  state.layout('2026-12-09', wednesday)
  // The reader turns to the next week; its rows replace the linked week's.
  rerender(
    createElement(Planner, { day: '2026-12-09', link: 'a', week: '2026-12-14' }),
  )
  state.layout('2026-12-16', wednesday)
  rerender(
    createElement(Planner, { day: '2026-12-09', link: 'b', week: '2026-12-07' }),
  )
  expect(state.shown).toEqual([wednesday])
  state.layout('2026-12-09', { y: 200, height: 120 })
  expect(state.shown).toEqual([wednesday, { y: 200, height: 120 }])
})

test('rendering again without a new link shows nothing more', () => {
  const { rerender } = mount(
    createElement(Planner, { day: '2026-12-09', link: 'a', week: '2026-12-07' }),
  )
  state.layout('2026-12-09', wednesday)
  rerender(
    createElement(Planner, { day: '2026-12-09', link: 'a', week: '2026-12-07' }),
  )
  state.layout('2026-12-09', { y: 200, height: 140 })
  expect(state.shown).toEqual([wednesday])
})

test('every planner link is a new one', () => {
  const first = plannerDayParams('2026-12-09')
  const second = plannerDayParams('2026-12-09', 'meal1')
  expect(first.day).toBe('2026-12-09')
  expect(second).toMatchObject({ day: '2026-12-09', meal: 'meal1' })
  expect(first.link).not.toBe(second.link)
})
