import { describe, expect, it } from 'vitest'

import { onScreen } from './on-screen'

describe('onScreen', () => {
  it('counts a notice in the window', () => {
    expect(onScreen(120, 60, 800)).toBe(true)
  })

  it('does not count one scrolled away above or below', () => {
    expect(onScreen(-200, 60, 800)).toBe(false)
    expect(onScreen(900, 60, 800)).toBe(false)
  })

  it('counts one half on screen, not less', () => {
    expect(onScreen(-30, 60, 800)).toBe(true)
    expect(onScreen(-31, 60, 800)).toBe(false)
    expect(onScreen(770, 60, 800)).toBe(true)
  })

  it('does not count a notice not laid out yet', () => {
    expect(onScreen(0, 0, 800)).toBe(false)
  })
})
