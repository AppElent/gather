import { describe, expect, test } from 'vitest'
import {
  applyTextChange,
  type CharStyle,
  formatsAt,
  fromMarkdown,
  PLAIN,
  type RichDoc,
  type Selection,
  setLink,
  styleOf,
  toggleCheck,
  toggleHeading,
  toggleList,
  toggleStyle,
  toMarkdown,
} from './richText'

/** What the field does when a person types `text` over `selection`. */
function type(
  doc: RichDoc,
  selection: Selection,
  text: string,
  typing: CharStyle | null = null,
) {
  const next =
    doc.text.slice(0, selection.start) + text + doc.text.slice(selection.end)
  return applyTextChange(doc, next, selection, typing)
}

const at = (offset: number) => ({ start: offset, end: offset })

describe('a body in the editor', () => {
  test('shows no Markdown', () => {
    const doc = fromMarkdown(
      'Everything for the **Texel weekend**, [tickets](https://x.nl)\n## Packing\n- [x] Rain jackets\n- [ ] Sunscreen\n1. Bikes\n- Paal 17',
    )
    expect(doc.text).toBe(
      'Everything for the Texel weekend, tickets\nPacking\n☑ Rain jackets\n☐ Sunscreen\n1. Bikes\n• Paal 17',
    )
    expect(doc.headings).toEqual([0, 2, 0, 0, 0, 0])
    expect(doc.styles[19]).toBe(styleOf(true, false, null))
    expect(doc.styles[34]).toBe(styleOf(false, false, 'https://x.nl'))
  })

  test.each([
    'Grandma’s wifi password: see fridge\n- melk\n* brood\n\nC:\\temp 2 * 3 snake_case',
    '## Packing\n- [x] a\n- [ ] b\n1) c\n  - d\n**bold** and *italic*',
    '',
    '\n\n',
  ])('is written back unchanged when nothing changed: %j', (body) => {
    expect(toMarkdown(fromMarkdown(body))).toBe(body)
  })

  test('an escaped number stays a paragraph when another line changes', () => {
    const doc = fromMarkdown('1\\. lit\nb')
    const { doc: typed } = type(doc, at(doc.text.length), '!')
    expect(toMarkdown(typed)).toBe('1\\. lit\nb!')
  })

  test('only the line that changed is rewritten', () => {
    const body = '* milk\nC:\\temp\\*'
    const doc = fromMarkdown(body)
    const { doc: typed } = type(doc, at(doc.text.length), '!')
    expect(toMarkdown(typed)).toBe('* milk\nC:\\temp*!')
  })
})

describe('typing', () => {
  test('continues the style of the character before', () => {
    const doc = fromMarkdown('**bold**')
    const { doc: typed } = type(doc, at(4), 'er')
    expect(toMarkdown(typed)).toBe('**bolder**')
  })

  test('stops a link at its end', () => {
    const doc = fromMarkdown('[here](https://x.nl)')
    const { doc: typed } = type(doc, at(4), ' now')
    expect(toMarkdown(typed)).toBe('[here](https://x.nl) now')
  })

  test('takes the style the toolbar chose', () => {
    const doc = fromMarkdown('a ')
    const bold = styleOf(true, false, null)
    const { doc: typed } = type(doc, at(2), 'b', bold)
    expect(toMarkdown(typed)).toBe('a **b**')
  })

  test('Return continues a list, numbered one up', () => {
    let doc = fromMarkdown('- a')
    let change = type(doc, at(doc.text.length), '\n')
    expect(change.doc.text).toBe('• a\n• ')
    expect(change.selection).toEqual(at(6))
    doc = fromMarkdown('- [x] a')
    change = type(doc, at(doc.text.length), '\n')
    expect(toMarkdown(change.doc)).toBe('- [x] a\n- [ ] ')
    doc = fromMarkdown('2. a')
    change = type(doc, at(doc.text.length), '\n')
    expect(toMarkdown(change.doc)).toBe('2. a\n3. ')
  })

  test('Return on an empty list line ends the list', () => {
    const doc = fromMarkdown('- a\n- ')
    const change = type(doc, at(doc.text.length), '\n')
    expect(toMarkdown(change.doc)).toBe('- a\n')
    expect(change.selection).toEqual(at(4))
  })

  test('backspace over a marker takes it away', () => {
    const doc = fromMarkdown('- [ ] a')
    const next = doc.text.slice(0, 1) + doc.text.slice(2)
    const change = applyTextChange(doc, next, at(2))
    expect(toMarkdown(change.doc)).toBe('a')
  })

  test('Markdown typed at a line start becomes what it means', () => {
    let doc = fromMarkdown('x\n-')
    let change = type(doc, at(3), ' ')
    expect(change.doc.text).toBe('x\n• ')
    doc = fromMarkdown('[]')
    change = type(doc, at(2), ' ')
    expect(change.doc.text).toBe('☐ ')
    doc = fromMarkdown('#')
    change = type(doc, at(1), ' ')
    expect(change.doc.text).toBe('')
    expect(change.doc.headings).toEqual([2])
  })

  test('Return in a heading: the new line is plain, unless the heading was split', () => {
    const doc = fromMarkdown('## Packing')
    expect(toMarkdown(type(doc, at(7), '\n').doc)).toBe('## Packing\n')
    expect(toMarkdown(type(doc, at(0), '\n').doc)).toBe('\n## Packing')
    expect(toMarkdown(type(doc, at(3), '\n').doc)).toBe('## Pac\n## king')
  })

  test('joining a line onto an empty one keeps its heading', () => {
    const doc = fromMarkdown('\n## Packing')
    const change = applyTextChange(doc, 'Packing', at(1))
    expect(toMarkdown(change.doc)).toBe('## Packing')
  })

  test('the selection places a letter among repeated ones', () => {
    const doc = fromMarkdown('a**a**')
    // The cursor is after the plain a: what is typed is plain.
    const { doc: typed } = type(doc, at(1), 'a')
    expect(toMarkdown(typed)).toBe('aa**a**')
  })

  test('pasted Markdown reads as Markdown', () => {
    const doc = fromMarkdown('')
    const change = type(doc, at(0), '## Shop\n- [ ] milk\n**now**')
    expect(change.doc.text).toBe('Shop\n☐ milk\nnow')
    expect(toMarkdown(change.doc)).toBe('## Shop\n- [ ] milk\n**now**')
  })

  test('a list pasted mid-line keeps its first marker as text', () => {
    const doc = fromMarkdown('see ')
    const change = type(doc, at(4), '- a\n- b')
    expect(change.doc.text).toBe('see - a\n• b')
  })
})

describe('the toolbar', () => {
  test('bold on a selection, and off again', () => {
    const doc = fromMarkdown('one two')
    const on = toggleStyle(doc, { start: 4, end: 7 }, 'bold', null)
    expect(toMarkdown(on.doc)).toBe('one **two**')
    expect(formatsAt(on.doc, { start: 4, end: 7 }, null).bold).toBe(true)
    const off = toggleStyle(on.doc, { start: 4, end: 7 }, 'bold', null)
    expect(toMarkdown(off.doc)).toBe('one two')
  })

  test('italic with nothing selected styles what is typed next', () => {
    const doc = fromMarkdown('a ')
    const edit = toggleStyle(doc, at(2), 'italic', null)
    expect(edit.typing).toBe(styleOf(false, true, null))
    expect(formatsAt(doc, at(2), edit.typing).italic).toBe(true)
    const { doc: typed } = type(doc, at(2), 'b', edit.typing)
    expect(toMarkdown(typed)).toBe('a *b*')
  })

  test('a heading, and plain again', () => {
    const doc = fromMarkdown('- Packing')
    const on = toggleHeading(doc, at(3))
    expect(toMarkdown(on.doc)).toBe('## Packing')
    expect(on.selection).toEqual(at(1))
    expect(toMarkdown(toggleHeading(on.doc, at(1)).doc)).toBe('Packing')
  })

  test('lists over several lines, numbered in order', () => {
    const doc = fromMarkdown('a\nb\nc')
    const numbered = toggleList(doc, { start: 0, end: 5 }, 'number')
    expect(toMarkdown(numbered.doc)).toBe('1. a\n2. b\n3. c')
    expect(numbered.selection).toEqual({ start: 0, end: 14 })
    const checks = toggleList(numbered.doc, numbered.selection, 'check')
    expect(toMarkdown(checks.doc)).toBe('- [ ] a\n- [ ] b\n- [ ] c')
    const off = toggleList(checks.doc, checks.selection, 'check')
    expect(toMarkdown(off.doc)).toBe('a\nb\nc')
  })

  test('a numbered line goes on from the one above', () => {
    const doc = fromMarkdown('1. a\nb')
    expect(toMarkdown(toggleList(doc, at(6), 'number').doc)).toBe('1. a\n2. b')
  })

  test('a link on a selection, and off again', () => {
    const doc = fromMarkdown('see tickets')
    const on = setLink(doc, { start: 4, end: 11 }, 'https://x.nl')
    expect(toMarkdown(on.doc)).toBe('see [tickets](https://x.nl)')
    expect(formatsAt(on.doc, { start: 4, end: 11 }, null).link).toBe('https://x.nl')
    expect(toMarkdown(setLink(on.doc, at(6), null).doc)).toBe('see tickets')
  })

  test('a link with nothing selected puts the address in', () => {
    const doc = fromMarkdown('see ')
    const edit = setLink(doc, at(4), 'https://x.nl')
    expect(toMarkdown(edit.doc)).toBe('see [https://x.nl](https://x.nl)')
    expect(edit.selection).toEqual(at(16))
    expect(edit.typing).toBe(PLAIN)
  })

  test('ticks a checklist line', () => {
    const doc = fromMarkdown('- [ ] a\nb')
    expect(toMarkdown(toggleCheck(doc, 0))).toBe('- [x] a\nb')
    expect(toggleCheck(doc, 1)).toBe(doc)
  })
})

describe('a photo line (APP-349)', () => {
  const body = 'Packing\n![Beach](note-image:abc123)\nDone'

  test('shows the marker and caption, and writes the line back', () => {
    const doc = fromMarkdown(body)
    expect(doc.text).toBe('Packing\n📷 Beach\nDone')
    expect(toMarkdown(doc)).toBe(body)
  })

  test('typing on it edits the caption', () => {
    const doc = fromMarkdown(body)
    const end = 'Packing\n📷 Beach'.length
    const { doc: next } = type(doc, at(end), 's', null)
    expect(toMarkdown(next)).toBe(
      'Packing\n![Beachs](note-image:abc123)\nDone',
    )
  })

  test('backspace over the marker takes the photo out, keeping the caption', () => {
    const doc = fromMarkdown(body)
    const space = 'Packing\n📷'.length
    const { doc: next } = type(
      doc,
      { start: space, end: space + 1 },
      '',
      null,
    )
    expect(next.text).toBe('Packing\nBeach\nDone')
    expect(toMarkdown(next)).toBe('Packing\nBeach\nDone')
  })

  test('backspace at its start never joins the line above into the photo', () => {
    const heading = fromMarkdown('## Title\n![](note-image:aaa)')
    const start = 'Title\n'.length
    const kept = type(heading, { start: start - 1, end: start }, '')
    expect(toMarkdown(kept.doc)).toBe('## Title\n![](note-image:aaa)')
    expect(kept.selection).toEqual({ start: start - 1, end: start - 1 })

    const two = fromMarkdown('![](note-image:aaa)\n![](note-image:bbb)')
    const second = '📷 \n'.length
    const both = type(two, { start: second - 1, end: second }, '')
    expect(toMarkdown(both.doc)).toBe(
      '![](note-image:aaa)\n![](note-image:bbb)',
    )
    // Delete at a photo line's end does not pull the next line in either.
    const after = fromMarkdown('![](note-image:aaa)\nDone')
    const pulled = type(after, { start: 3, end: 4 }, '')
    expect(toMarkdown(pulled.doc)).toBe('![](note-image:aaa)\nDone')
  })

  test('backspace at its start takes an empty line above away', () => {
    const doc = fromMarkdown('Packing\n\n![](note-image:aaa)')
    const start = 'Packing\n\n'.length
    const next = type(doc, { start: start - 1, end: start }, '')
    expect(toMarkdown(next.doc)).toBe('Packing\n![](note-image:aaa)')
  })

  test('backspace on an empty line below a photo takes that line away', () => {
    const doc = fromMarkdown('![](note-image:aaa)\n\nDone')
    const next = type(doc, { start: 3, end: 4 }, '')
    expect(toMarkdown(next.doc)).toBe('![](note-image:aaa)\nDone')
    expect(next.selection).toEqual({ start: 3, end: 3 })
  })

  test('a link laid over a selection with a photo leaves the photo', () => {
    const doc = fromMarkdown(body)
    const linked = setLink(
      doc,
      { start: 0, end: doc.text.length },
      'https://example.com',
    )
    expect(toMarkdown(linked.doc)).toBe(
      '[Packing](https://example.com)\n![Beach](note-image:abc123)\n[Done](https://example.com)',
    )
  })

  test('a photo address is not a link to the toolbar', () => {
    const doc = fromMarkdown(body)
    expect(formatsAt(doc, at('Packing\n📷 Be'.length), null).link).toBeNull()
  })

  test('the caption copied off the line is plain text', () => {
    const doc = fromMarkdown(body)
    const { doc: next } = type(doc, at(doc.text.length), '\nBea', null)
    expect(toMarkdown(next).endsWith('Done\nBea')).toBe(true)
  })
})
