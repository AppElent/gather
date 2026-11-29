/**
 * A note's `body` is Markdown (APP-345, ADR-0054): headings, bold, italic,
 * links, bulleted and numbered lists and `- [ ]` checklist lines. Plain text
 * is valid Markdown, so a note from before reads as it did.
 *
 * One line is one block. A line break in a note is a line break, as it always
 * was in Gather, not the soft wrap CommonMark makes of it; anything this
 * module does not know stays literal text. Both clients and Convex read the
 * body through here, so they agree on what a line is.
 */

export interface NoteSpan {
  text: string
  bold?: true
  italic?: true
  /** A link's address, as written; open it through `noteLinkUrl`. */
  href?: string
}

export type NoteBlock =
  | { kind: 'paragraph'; spans: NoteSpan[] }
  | { kind: 'heading'; level: number; spans: NoteSpan[] }
  | { kind: 'bullet'; indent: string; spans: NoteSpan[] }
  | {
      kind: 'number'
      indent: string
      number: number
      delim: '.' | ')'
      spans: NoteSpan[]
    }
  | { kind: 'check'; indent: string; checked: boolean; spans: NoteSpan[] }
  /**
   * A photo on a line of its own (APP-349): `![caption](note-image:<id>)`,
   * where the id is a `noteImages` row of the same note. `spans` is the
   * caption, plain text, so search and previews read it like any line.
   */
  | { kind: 'image'; imageId: string; spans: NoteSpan[] }

/** The address a photo line points at: a `noteImages` id after it. */
export const NOTE_IMAGE_SCHEME = 'note-image:'

const IMAGE = /^!\[((?:\\.|[^\\\]])*)\]\(note-image:([a-z0-9]+)\)$/i
const HEADING = /^(#{1,6})[ \t]+(.*)$/
const CHECK = /^([ \t]*)[-*+•] \[([ xX])\](?: (.*))?$/
const CHECK_GLYPH = /^([ \t]*)([☐☑]) (.*)$/
const BULLET = /^([ \t]*)[-*+•] (.*)$/
const NUMBER = /^([ \t]*)(\d{1,9})([.)]) (.*)$/

/** CommonMark's escapable characters: ASCII punctuation. */
const PUNCTUATION = /[!-/:-@[-`{-~]/
const ALNUM = /[\p{L}\p{N}]/u
const SPACE = /\s/

/** One line of a note as a block. */
export function parseNoteLine(line: string): NoteBlock {
  let m = IMAGE.exec(line)
  if (m) {
    const caption = m[1].replace(/\\([!-/:-@[-`{-~])/g, '$1')
    return {
      kind: 'image',
      imageId: m[2],
      spans: caption === '' ? [] : [{ text: caption }],
    }
  }
  m = HEADING.exec(line)
  if (m) return { kind: 'heading', level: m[1].length, spans: parseInline(m[2]) }
  m = CHECK.exec(line)
  if (m)
    return {
      kind: 'check',
      indent: m[1],
      checked: m[2] !== ' ',
      spans: parseInline(m[3] ?? ''),
    }
  m = CHECK_GLYPH.exec(line)
  if (m)
    return {
      kind: 'check',
      indent: m[1],
      checked: m[2] === '☑',
      spans: parseInline(m[3]),
    }
  m = BULLET.exec(line)
  if (m) return { kind: 'bullet', indent: m[1], spans: parseInline(m[2]) }
  m = NUMBER.exec(line)
  if (m)
    return {
      kind: 'number',
      indent: m[1],
      number: Number(m[2]),
      delim: m[3] as '.' | ')',
      spans: parseInline(m[4]),
    }
  return { kind: 'paragraph', spans: parseInline(line) }
}

/** A note's body, one block per line. */
export function parseNoteMarkdown(body: string): NoteBlock[] {
  return body.split('\n').map(parseNoteLine)
}

type Marks = Omit<NoteSpan, 'text'>

function runLength(s: string, at: number) {
  let end = at
  while (s[end] === s[at]) end += 1
  return end - at
}

function canOpen(s: string, at: number, size: number, char: string) {
  const next = s[at + size]
  if (next === undefined || SPACE.test(next)) return false
  // `snake_case` and a path's `_` are not emphasis.
  return char !== '_' || at === 0 || !ALNUM.test(s[at - 1])
}

function canClose(s: string, at: number, size: number, char: string) {
  const before = s[at - 1]
  if (before === undefined || SPACE.test(before)) return false
  const after = s[at + size]
  return char !== '_' || after === undefined || !ALNUM.test(after)
}

/** The run of `size` `char`s that closes one opened before `from`. */
function closer(s: string, from: number, size: number, char: string) {
  let at = from
  while (at < s.length) {
    if (s[at] === '\\' && at + 1 < s.length) {
      at += 2
      continue
    }
    if (s[at] === char) {
      const run = runLength(s, at)
      if (run === size && at > from && canClose(s, at, size, char)) return at
      at += run
      continue
    }
    at += 1
  }
  return -1
}

/** `[label](address)` at `at`: its parts and where it ends, or null. */
function link(s: string, at: number) {
  let end = at + 1
  while (end < s.length && s[end] !== ']') {
    if (s[end] === '[') return null
    end += s[end] === '\\' ? 2 : 1
  }
  if (end >= s.length || end === at + 1 || s[end + 1] !== '(') return null
  const close = s.indexOf(')', end + 2)
  if (close === -1) return null
  const href = s.slice(end + 2, close)
  if (href === '' || /[\s()]/.test(href)) return null
  return { label: s.slice(at + 1, end), href, end: close + 1 }
}

function sameMarks(a: Marks, b: Marks) {
  return a.bold === b.bold && a.italic === b.italic && a.href === b.href
}

function push(out: NoteSpan[], text: string, marks: Marks) {
  if (text === '') return
  const last = out.at(-1)
  if (last && sameMarks(last, marks)) last.text += text
  else out.push({ text, ...marks })
}

function inline(s: string, marks: Marks, out: NoteSpan[]) {
  let text = ''
  const flush = () => {
    push(out, text, marks)
    text = ''
  }
  /**
   * Where a search for each closer last came up empty: none is found from
   * there on either, so a line of unclosed `*`s is read once, not once each.
   */
  const none = new Map<string, number>()
  let at = 0
  while (at < s.length) {
    const char = s[at]
    if (char === '\\' && at + 1 < s.length && PUNCTUATION.test(s[at + 1])) {
      text += s[at + 1]
      at += 2
      continue
    }
    if (char === '[' && marks.href === undefined) {
      const found = link(s, at)
      if (found) {
        flush()
        inline(found.label, { ...marks, href: found.href }, out)
        at = found.end
        continue
      }
    }
    if (char === '*' || char === '_') {
      const run = runLength(s, at)
      let matched = false
      for (const size of [3, 2, 1]) {
        if (size > run || !canOpen(s, at, size, char)) continue
        const key = `${char}${size}`
        if (at + size >= (none.get(key) ?? Number.POSITIVE_INFINITY)) continue
        const end = closer(s, at + size, size, char)
        if (end === -1) {
          none.set(key, at + size)
          continue
        }
        flush()
        inline(
          s.slice(at + size, end),
          {
            ...marks,
            ...(size !== 1 ? { bold: true } : {}),
            ...(size !== 2 ? { italic: true } : {}),
          },
          out,
        )
        at = end + size
        matched = true
        break
      }
      if (!matched) {
        text += s.slice(at, at + run)
        at += run
      }
      continue
    }
    text += char
    at += 1
  }
  flush()
}

/** The text of one line, after its block marker, as styled runs. */
export function parseInline(s: string): NoteSpan[] {
  const out: NoteSpan[] = []
  inline(s, {}, out)
  return out
}

function spansEqual(a: NoteSpan[], b: NoteSpan[]) {
  return (
    a.length === b.length &&
    a.every((span, i) => span.text === b[i].text && sameMarks(span, b[i]))
  )
}

function escapeText(text: string) {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '\\') out += PUNCTUATION.test(text[i + 1] ?? '') ? '\\\\' : '\\'
    else if ('*_[]'.includes(char)) out += `\\${char}`
    else out += char
  }
  return out
}

/** `text` wrapped in `mark`, with its outer white space outside the mark. */
function wrap(text: string, mark: string) {
  const lead = /^\s*/.exec(text)?.[0] ?? ''
  const trail = /\s*$/.exec(text.slice(lead.length))?.[0] ?? ''
  const core = text.slice(lead.length, text.length - trail.length)
  return core === '' ? text : `${lead}${mark}${core}${mark}${trail}`
}

/**
 * How bold and italic are written: with `**`/`*` or `__`/`_`, and with
 * neighbouring bold runs in one mark or each in its own, `**` and `__` in
 * turn so two marks never touch.
 */
type Markers = { bold: string; italic: string; group: boolean }
const MARKERS: Markers[] = [true, false].flatMap((group) =>
  ['**', '__'].flatMap((bold) =>
    ['*', '_'].map((italic) => ({ bold, italic, group })),
  ),
)

function emphasis(
  spans: NoteSpan[],
  escape: (text: string) => string,
  marks: Markers,
) {
  let out = ''
  let i = 0
  let runs = 0
  while (i < spans.length) {
    const bold = spans[i].bold === true
    let j = i
    let inner = ''
    while (
      j < spans.length &&
      (spans[j].bold === true) === bold &&
      (marks.group || j === i)
    ) {
      const text = escape(spans[j].text)
      inner += spans[j].italic ? wrap(text, marks.italic) : text
      j += 1
    }
    const mark =
      marks.group || runs % 2 === 0
        ? marks.bold
        : marks.bold === '**'
          ? '__'
          : '**'
    if (bold) runs += 1
    out += bold ? wrap(inner, mark) : inner
    i = j
  }
  return out
}

function writeInline(
  spans: NoteSpan[],
  escape: (text: string) => string,
  marks: Markers,
) {
  let out = ''
  let i = 0
  while (i < spans.length) {
    const href = spans[i].href
    let j = i
    while (j < spans.length && spans[j].href === href) j += 1
    const run = spans.slice(i, j).map(({ href: _, ...rest }) => rest)
    const text = emphasis(run, escape, marks)
    out += href === undefined ? text : `[${text}](${href})`
    i = j
  }
  return out
}

/**
 * Styled runs as Markdown. Written as typed where that reads back the same,
 * so `2 * 3` stays `2 * 3`; escaped where it would not.
 */
export function writeInlineMarkdown(spans: NoteSpan[]): string {
  // Bold and italic that overlap without nesting can need `__` or `_` to
  // read back, so each set of markers is tried, unescaped and then escaped.
  for (const escape of [(text: string) => text, escapeText])
    for (const marks of MARKERS) {
      const written = writeInline(spans, escape, marks)
      if (spansEqual(parseInline(written), spans)) return written
    }
  return writeInline(spans, escapeText, MARKERS[0])
}

function blockEqual(a: NoteBlock, b: NoteBlock) {
  if (a.kind !== b.kind || !spansEqual(a.spans, b.spans)) return false
  if (a.kind === 'heading' && b.kind === 'heading') return a.level === b.level
  if (a.kind === 'bullet' && b.kind === 'bullet') return a.indent === b.indent
  if (a.kind === 'number' && b.kind === 'number')
    return a.indent === b.indent && a.number === b.number && a.delim === b.delim
  if (a.kind === 'check' && b.kind === 'check')
    return a.indent === b.indent && a.checked === b.checked
  if (a.kind === 'image' && b.kind === 'image') return a.imageId === b.imageId
  return true
}

/** One block as one line of Markdown. */
export function writeNoteLine(block: NoteBlock): string {
  if (block.kind === 'image')
    return noteImageLine(
      block.imageId,
      block.spans.map((span) => span.text).join(''),
    )
  const text = writeInlineMarkdown(block.spans)
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${text}`
    case 'bullet':
      // A bullet whose text starts like a checkbox keeps it as text.
      return `${block.indent}- ${text.replace(/^\[([ xX])\](?= |$)/, '\\[$1]')}`
    case 'number':
      return `${block.indent}${block.number}${block.delim} ${text}`
    case 'check':
      return `${block.indent}- [${block.checked ? 'x' : ' '}] ${text}`
    case 'paragraph': {
      if (parseNoteLine(text).kind === 'paragraph') return text
      // Text that would read as a photo: its `!` escaped.
      if (text.startsWith('!')) return `\\${text}`
      // Text that would read as a list or a heading: its marker escaped.
      const escaped = text.replace(/^(\s*)(\d+)([.)])/, '$1$2\\$3')
      if (escaped !== text) return escaped
      return text.replace(/^(\s*)([-*+#])/, '$1\\$2')
    }
  }
}

/**
 * Blocks as a body. A line that reads the same as one of `previous`'s is
 * written as it was there, so text nobody changed is saved unchanged, down
 * to its `*` bullets and its escapes.
 */
export function writeNoteMarkdown(
  blocks: NoteBlock[],
  previous?: string,
): string {
  const pool = previous === undefined ? [] : previous.split('\n')
  const parsed = pool.map(parseNoteLine)
  const used = new Set<number>()
  return blocks
    .map((block, index) => {
      const same = (at: number) =>
        !used.has(at) && at < parsed.length && blockEqual(parsed[at], block)
      let found = same(index) ? index : -1
      if (found === -1) found = parsed.findIndex((_, at) => same(at))
      if (found === -1) return writeNoteLine(block)
      used.add(found)
      return pool[found]
    })
    .join('\n')
}

/** A photo's line: `![caption](note-image:<id>)`, the caption kept as text. */
export function noteImageLine(imageId: string, caption = ''): string {
  const text = caption.replace(/\n/g, ' ').replace(/[\\[\]]/g, '\\$&')
  return `![${text}](${NOTE_IMAGE_SCHEME}${imageId})`
}

/** The photos a body shows, by `noteImages` id, in order, each once. */
export function noteImageIds(body: string): string[] {
  const ids = new Set<string>()
  for (const line of body.split('\n')) {
    const block = parseNoteLine(line)
    if (block.kind === 'image') ids.add(block.imageId)
  }
  return [...ids]
}

/**
 * The body with a photo's line after line `line` (APP-349), or in its place
 * when that line is empty, every other line as it was. A line past the end
 * puts it last.
 */
export function insertNoteImage(
  body: string,
  line: number,
  imageId: string,
): string {
  const photo = noteImageLine(imageId)
  if (body === '') return photo
  const lines = body.split('\n')
  const at = Math.min(Math.max(line, 0), lines.length - 1)
  if (lines[at].trim() === '') lines[at] = photo
  else lines.splice(at + 1, 0, photo)
  return lines.join('\n')
}

/** The body with photo `imageId`'s lines taken out, every other line as it was. */
export function removeNoteImage(body: string, imageId: string): string {
  return body
    .split('\n')
    .filter((line) => {
      const block = parseNoteLine(line)
      return block.kind !== 'image' || block.imageId !== imageId
    })
    .join('\n')
}

/** The words of a body without its Markdown: for search and previews. */
export function noteMarkdownText(body: string): string {
  return parseNoteMarkdown(body)
    .map((block) => block.spans.map((span) => span.text).join(''))
    .join('\n')
}

/** The first line with anything on it, without its Markdown. */
export function notePreview(body: string): string {
  for (const line of body.split('\n')) {
    if (line.trim() === '') continue
    const text = parseNoteLine(line)
      .spans.map((span) => span.text)
      .join('')
      .trim()
    if (text !== '') return text
  }
  return ''
}

/**
 * The body with checklist line `line` ticked or unticked, every other
 * character as it was.
 */
export function toggleNoteCheck(body: string, line: number): string {
  const lines = body.split('\n')
  const text = lines[line]
  if (text === undefined) return body
  if (CHECK.test(text))
    lines[line] = text.replace(/\[([ xX])\]/, (_, mark: string) =>
      mark === ' ' ? '[x]' : '[ ]',
    )
  else if (CHECK_GLYPH.test(text))
    lines[line] = text.replace(/[☐☑]/, (mark) => (mark === '☐' ? '☑' : '☐'))
  else return body
  return lines.join('\n')
}

/**
 * Where a link may take the reader: web, mail and phone addresses only, so a
 * note cannot open an app's own scheme or run script. `www.` gets `https://`.
 */
export function noteLinkUrl(href: string): string | null {
  const address = /^www\./i.test(href) ? `https://${href}` : href
  return /^(https?:\/\/|mailto:|tel:)\S+$/i.test(address) ? address : null
}

/**
 * What a person typed for a link, as an address `noteLinkUrl` opens: a phone
 * number gets `tel:`, an email address `mailto:` and a bare domain
 * `https://`. `null` when it is none of those.
 */
export function noteLinkFromInput(input: string): string | null {
  const text = input.trim()
  if (/^\+?[\d\s()-]{6,}$/.test(text))
    return `tel:${text.replace(/[\s()-]/g, '')}`
  if (/^[^\s@/:]+@[^\s@]+\.[^\s@]+$/.test(text)) return `mailto:${text}`
  const address = /^[a-z][a-z\d+.-]*:/i.test(text)
    ? text
    : /^[^\s/]+\.[^\s/]+/.test(text)
      ? `https://${text}`
      : text
  // Parentheses would end the Markdown link early.
  const url = address.replace(/\(/g, '%28').replace(/\)/g, '%29')
  return !/\s/.test(url) && noteLinkUrl(url) !== null ? url : null
}
