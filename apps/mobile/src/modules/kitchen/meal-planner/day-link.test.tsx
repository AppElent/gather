// @vitest-environment jsdom
/** A day link shows its day, also in the week already open (APP-1880). */
import { createElement } from 'react'
import { beforeEach, expect, test } from 'vitest'

import { mount } from '../../../testing/dom'
import { type DayLayout, useDayLink } from './day-link'

const state = {
  shown: [] as DayLayout[],
  layout: (_date: string, _layout: DayLayout) => {},
}

function Planner({ day, week }: { day?: string; week: string }) {
  state.layout = useDayLink(day, week, (layout) => state.shown.push(layout))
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
