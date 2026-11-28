import { describe, expect, test } from 'vitest'
import { EXCERPT_MAX, noteExcerpt, noteSearchText } from './noteSearch'

describe('noteExcerpt', () => {
  test('is the first line with anything on it, trimmed', () => {
    expect(noteExcerpt('\n  Call Piet\nthen wait')).toBe('Call Piet')
    expect(noteExcerpt(' \r\n\t\n Boiler \r\nnext')).toBe('Boiler')
    expect(noteExcerpt('')).toBe('')
    expect(noteExcerpt(' \n\t\n')).toBe('')
  })

  test('keeps a first line of exactly the cap whole', () => {
    const line = 'a'.repeat(EXCERPT_MAX)
    expect(noteExcerpt(`${line}\nmore`)).toBe(line)
  })

  test('cuts a note of one long line, so the body is not returned twice', () => {
    const body = 'word '.repeat(20_000)
    const excerpt = noteExcerpt(body)
    expect(excerpt).toBe(`${body.slice(0, EXCERPT_MAX).trimEnd()}…`)
  })

  test('never splits a surrogate pair at the cut', () => {
    const body = `${'a'.repeat(EXCERPT_MAX - 1)}😀😀`
    expect(noteExcerpt(body)).toBe(`${'a'.repeat(EXCERPT_MAX - 1)}…`)
  })
})

describe('Markdown in the body (APP-345)', () => {
  test('the excerpt reads without it', () => {
    expect(noteExcerpt('\n## Texel **weekend**\nmore')).toBe('Texel weekend')
    expect(noteExcerpt('- [ ] [tickets](https://x.nl)')).toBe('tickets')
  })

  test('search reads its words, not its marks or addresses', () => {
    expect(
      noteSearchText({ title: 'Texel', body: '## Plan\n- [x] **Bikes** at [the harbour](https://x.nl)' }),
    ).toBe('Texel\nPlan\nBikes at the harbour')
  })

  test('a plain note is searched as it was', () => {
    const body = 'Call the plumber after 9\n2 * 3 file_name'
    expect(noteSearchText({ title: 'T', body })).toBe(`T\n${body}`)
  })
})
