import { describe, expect, test } from 'vitest'
import { hasSelectableLines, noteLines, selectedTexts } from './noteLines'

const BODY = [
  '## Packing',
  '- [x] Rain jackets',
  '- [ ] **Sunscreen**',
  '- Chargers',
  '1. [Stroopwafels](https://example.com) for the trip',
  '',
  'Call the plumber after 9',
].join('\n')

describe('lines of a note that can be sent (APP-350)', () => {
  test('checklist, list and plain lines can; a heading and an empty line cannot', () => {
    expect(
      noteLines(BODY).map((line) => [line.index, line.selectable, line.text]),
    ).toEqual([
      [0, false, 'Packing'],
      [1, true, 'Rain jackets'],
      [2, true, 'Sunscreen'],
      [3, true, 'Chargers'],
      [4, true, 'Stroopwafels for the trip'],
      [5, false, ''],
      [6, true, 'Call the plumber after 9'],
    ])
  })

  test('the texts are what the lines read, in the note order, not tap order', () => {
    expect(selectedTexts(BODY, new Set([6, 2, 3]))).toEqual([
      'Sunscreen',
      'Chargers',
      'Call the plumber after 9',
    ])
  })

  test('an index that is not a sendable line any more is left out', () => {
    expect(selectedTexts(BODY, new Set([0, 5, 42, 1]))).toEqual([
      'Rain jackets',
    ])
  })

  test('a note of only headings has nothing to select', () => {
    expect(hasSelectableLines('# Title\n\n## More')).toBe(false)
    expect(hasSelectableLines('milk')).toBe(true)
  })

  test('a photo is not something to send, captioned or not (APP-349)', () => {
    const body = '![Receipt](note-image:abc)\n![](note-image:def)\nmilk'
    expect(noteLines(body).map((line) => line.selectable)).toEqual([
      false,
      false,
      true,
    ])
    expect(hasSelectableLines('![Receipt](note-image:abc)')).toBe(false)
  })
})
