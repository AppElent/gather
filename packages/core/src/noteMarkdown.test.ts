import { describe, expect, test } from 'vitest'
import {
  insertNoteImage,
  type NoteBlock,
  type NoteSpan,
  noteImageIds,
  noteImageLine,
  noteLinkFromInput,
  noteLinkUrl,
  noteMarkdownText,
  notePreview,
  parseInline,
  parseNoteLine,
  parseNoteMarkdown,
  removeNoteImage,
  toggleNoteCheck,
  writeInlineMarkdown,
  writeNoteLine,
  writeNoteMarkdown,
} from './noteMarkdown'

describe('reading a line', () => {
  test.each([
    ['## Packing', { kind: 'heading', level: 2 }],
    ['# Title', { kind: 'heading', level: 1 }],
    ['- milk', { kind: 'bullet', indent: '' }],
    ['* milk', { kind: 'bullet', indent: '' }],
    ['• milk', { kind: 'bullet', indent: '' }],
    ['  - milk', { kind: 'bullet', indent: '  ' }],
    ['3. eggs', { kind: 'number', number: 3, delim: '.' }],
    ['3) eggs', { kind: 'number', number: 3, delim: ')' }],
    ['- [ ] jackets', { kind: 'check', checked: false }],
    ['- [x] jackets', { kind: 'check', checked: true }],
    ['* [X] jackets', { kind: 'check', checked: true }],
    ['☑ jackets', { kind: 'check', checked: true }],
    ['#hashtag', { kind: 'paragraph' }],
    ['-5 degrees', { kind: 'paragraph' }],
    ['**bold** start', { kind: 'paragraph' }],
    ['2021 was a year', { kind: 'paragraph' }],
  ])('%s', (line, expected) => {
    expect(parseNoteLine(line)).toMatchObject(expected)
  })
})

describe('inline marks', () => {
  test('bold, italic, both, and a link', () => {
    expect(
      parseInline('a **b** *c* ***d*** [e](https://x.nl) _f_'),
    ).toEqual([
      { text: 'a ' },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'c', italic: true },
      { text: ' ' },
      { text: 'd', bold: true, italic: true },
      { text: ' ' },
      { text: 'e', href: 'https://x.nl' },
      { text: ' ' },
      { text: 'f', italic: true },
    ])
  })

  test('italic inside bold, bold inside a link', () => {
    expect(parseInline('**a *b* c**')).toEqual([
      { text: 'a ', bold: true },
      { text: 'b', bold: true, italic: true },
      { text: ' c', bold: true },
    ])
    expect(parseInline('[**t**](https://x.nl)')).toEqual([
      { text: 't', bold: true, href: 'https://x.nl' },
    ])
  })

  test.each([
    '2 * 3 = 6',
    'snake_case_name',
    'C:\\Users\\anne',
    'a * b * c',
    '[not a link]',
    '[x](has space)',
    '**unclosed',
    'mail me: anne_b@example.com',
  ])('%s stays literal', (text) => {
    expect(parseInline(text)).toEqual([{ text }])
  })

  test('an escape is literal', () => {
    expect(parseInline('\\*not\\*')).toEqual([{ text: '*not*' }])
  })
})

describe('writing', () => {
  test('writes as typed where that reads back the same', () => {
    expect(writeInlineMarkdown([{ text: '2 * 3' }])).toBe('2 * 3')
    expect(writeInlineMarkdown([{ text: '*not*' }])).toBe('\\*not\\*')
  })

  test('every mix of bold, italic and a link reads back the same', () => {
    const marks: Omit<NoteSpan, 'text'>[] = []
    for (const bold of [false, true])
      for (const italic of [false, true])
        for (const href of [undefined, 'https://x.nl'])
          marks.push({
            ...(bold ? { bold: true } : {}),
            ...(italic ? { italic: true } : {}),
            ...(href ? { href } : {}),
          })
    const key = (spans: NoteSpan[]) =>
      spans.map((s) => `${s.text}|${s.bold ?? ''}|${s.italic ?? ''}|${s.href ?? ''}`).join(' ')
    const lost: string[] = []
    const check = (spans: NoteSpan[]) => {
      const written = writeInlineMarkdown(spans)
      if (spans.length > 1 && key(parseInline(written)) !== key(spans)) lost.push(written)
      if (spans.length === 3) return
      for (const mark of marks) {
        const last = spans.at(-1)
        if (last && key([{ ...last, text: '' }]) === key([{ text: '', ...mark }])) continue
        check([...spans, { text: 'abc'[spans.length], ...mark }])
      }
    }
    check([])
    expect(lost).toEqual([])
  })

  test('keeps white space outside a mark', () => {
    expect(
      writeInlineMarkdown([{ text: 'a ' }, { text: 'bold ', bold: true }, { text: 'b' }]),
    ).toBe('a **bold** b')
  })

  test('a paragraph that looks like a list is escaped', () => {
    const line = writeNoteLine({ kind: 'paragraph', spans: [{ text: '- not' }] })
    expect(parseNoteLine(line)).toEqual({ kind: 'paragraph', spans: [{ text: '- not' }] })
    const numbered = writeNoteLine({ kind: 'paragraph', spans: [{ text: '1. not' }] })
    expect(parseNoteLine(numbered).kind).toBe('paragraph')
  })

  test.each([
    '## Packing',
    '- [ ] Rain jackets',
    '- [x] Sunscreen',
    '1. Rent bikes',
    '- Dinner at **Paal 17**',
    'Everything for the **Texel weekend**. Tickets: [here](https://x.nl)',
    '***both***',
  ])('%s reads back the same', (line) => {
    expect(writeNoteLine(parseNoteLine(line))).toBe(line)
  })

  test('a bullet whose text starts like a checkbox stays a bullet', () => {
    const line = writeNoteLine({ kind: 'bullet', indent: '', spans: [{ text: '[x] done' }] })
    expect(parseNoteLine(line)).toEqual({ kind: 'bullet', indent: '', spans: [{ text: '[x] done' }] })
    const link: NoteBlock = { kind: 'bullet', indent: '', spans: [{ text: 'x', href: 'https://a.b' }] }
    expect(writeNoteLine(link)).toBe('- [x](https://a.b)')
    expect(parseNoteLine(writeNoteLine(link))).toEqual(link)
  })

  test('lines nobody changed are written as they were', () => {
    const before = '* milk\n\\- literal\nC:\\Users\\x\n  1) a'
    const blocks = parseNoteMarkdown(before)
    expect(writeNoteMarkdown(blocks, before)).toBe(before)
    blocks.push({ kind: 'bullet', indent: '', spans: [{ text: 'bread' }] })
    expect(writeNoteMarkdown(blocks, before)).toBe(`${before}\n- bread`)
  })
})

describe('plain text', () => {
  const plain = [
    'Grandma’s wifi password: see fridge',
    '- milk',
    '- bread',
    'Call the plumber after 9',
    '',
    '2 * 3, file_name.txt, C:\\temp',
  ].join('\n')

  test('opens and saves unchanged', () => {
    expect(writeNoteMarkdown(parseNoteMarkdown(plain), plain)).toBe(plain)
  })

  test('its words are what search reads', () => {
    expect(noteMarkdownText('## Packing\n- [ ] **Rain** jackets\n[tickets](https://x.nl)')).toBe(
      'Packing\nRain jackets\ntickets',
    )
    const words = 'Call the plumber after 9\n2 * 3, file_name.txt'
    expect(noteMarkdownText(words)).toBe(words)
  })

  test('a preview is the first line with words, without Markdown', () => {
    expect(notePreview('\n## \n## Texel **weekend**\nmore')).toBe('Texel weekend')
    expect(notePreview('   ')).toBe('')
  })
})

describe('ticking', () => {
  test('flips one line and leaves the rest', () => {
    const body = '* [ ] a\n- [x] b\n☐ c\nd'
    expect(toggleNoteCheck(body, 0)).toBe('* [x] a\n- [x] b\n☐ c\nd')
    expect(toggleNoteCheck(body, 1)).toBe('* [ ] a\n- [ ] b\n☐ c\nd')
    expect(toggleNoteCheck(body, 2)).toBe('* [ ] a\n- [x] b\n☑ c\nd')
    expect(toggleNoteCheck(body, 3)).toBe(body)
    expect(toggleNoteCheck(body, 9)).toBe(body)
  })
})

describe('links', () => {
  test.each([
    ['https://x.nl/a', 'https://x.nl/a'],
    ['www.x.nl', 'https://www.x.nl'],
    ['mailto:a@b.nl', 'mailto:a@b.nl'],
    ['tel:+31612345678', 'tel:+31612345678'],
    ['javascript:alert(1)', null],
    ['gather://notes/1', null],
    ['x.nl', null],
  ])('%s opens as %s', (href, url) => {
    expect(noteLinkUrl(href)).toBe(url)
  })

  test.each([
    ['https://x.nl/a_(b)', 'https://x.nl/a_%28b%29'],
    ['x.nl/tickets', 'https://x.nl/tickets'],
    [' anne@example.com ', 'mailto:anne@example.com'],
    ['+31 6 1234 5678', 'tel:+31612345678'],
    ['mailto:a@b.nl', 'mailto:a@b.nl'],
    ['javascript:alert(1)', null],
    ['two words', null],
    ['', null],
  ])('typed %j links to %s', (input, url) => {
    expect(noteLinkFromInput(input)).toBe(url)
  })
})

test('a long line of unclosed marks reads in linear time', () => {
  const line = '*a '.repeat(30_000)
  const started = performance.now()
  expect(noteMarkdownText(line)).toBe(line)
  expect(performance.now() - started).toBeLessThan(1000)
})

describe('a photo line (APP-349)', () => {
  test('reads as a photo with its caption', () => {
    expect(parseNoteLine('![The ferry](note-image:abc123)')).toEqual({
      kind: 'image',
      imageId: 'abc123',
      spans: [{ text: 'The ferry' }],
    })
    expect(parseNoteLine('![](note-image:abc123)')).toEqual({
      kind: 'image',
      imageId: 'abc123',
      spans: [],
    })
  })

  test('anything else stays text', () => {
    for (const line of [
      '![x](https://example.com/a.png)',
      'see ![x](note-image:abc)',
      '![x](note-image:abc) after',
    ])
      expect(parseNoteLine(line).kind).toBe('paragraph')
  })

  test('a caption with brackets reads back the same', () => {
    const line = noteImageLine('abc', 'a [b] \\ c')
    expect(parseNoteLine(line)).toEqual({
      kind: 'image',
      imageId: 'abc',
      spans: [{ text: 'a [b] \\ c' }],
    })
    expect(writeNoteLine(parseNoteLine(line))).toBe(line)
  })

  test('text that looks like a photo is written as text', () => {
    const block: NoteBlock = {
      kind: 'paragraph',
      spans: [{ text: '![x](note-image:abc)' }],
    }
    const written = writeNoteLine(block)
    expect(parseNoteLine(written)).toEqual(block)
  })

  test('search and previews read the caption, not the address', () => {
    const body = '![](note-image:a)\n![The ferry](note-image:b)'
    expect(noteMarkdownText(body)).toBe('\nThe ferry')
    expect(notePreview(body)).toBe('The ferry')
  })

  test('lists the photos a body shows, once each', () => {
    expect(
      noteImageIds('a\n![](note-image:x)\n![c](note-image:y)\n![](note-image:x)'),
    ).toEqual(['x', 'y'])
  })

  test('a photo goes after the cursor line, or in place of an empty one', () => {
    expect(insertNoteImage('', 0, 'p')).toBe('![](note-image:p)')
    expect(insertNoteImage('a\nb', 0, 'p')).toBe('a\n![](note-image:p)\nb')
    expect(insertNoteImage('a\n\nb', 1, 'p')).toBe('a\n![](note-image:p)\nb')
    expect(insertNoteImage('a', 9, 'p')).toBe('a\n![](note-image:p)')
  })

  test('removing a photo leaves every other line as it was', () => {
    expect(
      removeNoteImage('a\n![x](note-image:p)\n*b*\n![](note-image:q)', 'p'),
    ).toBe('a\n*b*\n![](note-image:q)')
  })
})
