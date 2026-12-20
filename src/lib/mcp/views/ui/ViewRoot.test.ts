import { describe, expect, it } from 'vitest'
import { fullscreenInsets } from './ViewRoot'

const safeAreaInsets = { top: 56, right: 0, bottom: 84, left: 0 }

describe('fullscreenInsets', () => {
  it("pads a fullscreen view by the host's safe area", () => {
    expect(fullscreenInsets({ displayMode: 'fullscreen', safeAreaInsets })).toEqual({
      '--safe-top': '56px',
      '--safe-right': '0px',
      '--safe-bottom': '84px',
      '--safe-left': '0px',
    })
  })

  it('leaves an inline view unchanged', () => {
    expect(fullscreenInsets({ displayMode: 'inline', safeAreaInsets })).toBeUndefined()
  })

  it('leaves a fullscreen view unchanged when the host sends no insets', () => {
    expect(fullscreenInsets({ displayMode: 'fullscreen' })).toBeUndefined()
    expect(fullscreenInsets(undefined)).toBeUndefined()
  })
})
