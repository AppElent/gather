import { describe, expect, it } from 'vitest'

import { onScreen } from './on-screen'

// A window 800 high, under a header that ends at 100.
const TOP = 100
const BOTTOM = 800

describe('onScreen', () => {
  it('counts a notice in the open part of the window', () => {
    expect(onScreen(120, 60, TOP, BOTTOM)).toBe(true)
  })

  it('does not count one scrolled away above or below', () => {
    expect(onScreen(-200, 60, TOP, BOTTOM)).toBe(false)
    expect(onScreen(900, 60, TOP, BOTTOM)).toBe(false)
  })

  it('does not count one behind the header', () => {
    expect(onScreen(20, 40, TOP, BOTTOM)).toBe(false)
  })

  it('counts one half in view, not less', () => {
    expect(onScreen(70, 60, TOP, BOTTOM)).toBe(true)
    expect(onScreen(69, 60, TOP, BOTTOM)).toBe(false)
    expect(onScreen(770, 60, TOP, BOTTOM)).toBe(true)
  })

  it('does not count a notice not laid out yet', () => {
    expect(onScreen(TOP, 0, TOP, BOTTOM)).toBe(false)
  })
})
