/**
 * What the note editor holds while someone types (APP-345): the text as it
 * shows, with no Markdown in it, and beside it the style of every character
 * and the heading level of every line. The body stays Markdown; this is the
 * editor's view of it, made from it and written back to it.
 *
 * A list marker is shown as text: `• `, `☐ `, `☑ ` or `1. ` at a line's start,
 * so the cursor moves over it and backspace takes it away. A heading and the
 * bold, italic and link styles are not in the text at all.
 *
 * A photo's line (APP-349) shows as `IMAGE_MARKER` and its caption, every
 * character of it carrying the photo's address as its link, which is how the
 * line remembers which photo it is. Typing on it edits the caption; backspace
 * over the marker takes the photo out.
 *
 * Pure, so every keystroke's rule is tested without a phone.
 */
import {
  NOTE_IMAGE_SCHEME,
  type NoteBlock,
  type NoteSpan,
  parseNoteMarkdown,
  writeNoteMarkdown,
} from '@gather/core/note-markdown'

export interface CharStyle {
  readonly bold: boolean
  readonly italic: boolean
  readonly href: string | null
}

const styles = new Map<string, CharStyle>()

/** One shared object per style, so a run of text compares by reference. */
export function styleOf(
  bold: boolean,
  italic: boolean,
  href: string | null,
): CharStyle {
  const key = `${bold ? 1 : 0}${italic ? 1 : 0}${href ?? ''}`
  let style = styles.get(key)
  if (!style) {
    style = Object.freeze({ bold, italic, href })
    styles.set(key, style)
  }
  return style
}

export const PLAIN = styleOf(false, false, null)

export interface RichDoc {
  /** What the field shows: lines joined by `\n`, list markers included. */
  readonly text: string
  /** One per character of `text`. */
  readonly styles: readonly CharStyle[]
  /** One per line: 0, or the heading level. */
  readonly headings: readonly number[]
  /** The body this was made from, so lines nobody changed are kept as written. */
  readonly source: string
}

export interface Selection {
  start: number
  end: number
}

export type ListKind = 'bullet' | 'number' | 'check'

export const BULLET = '• '
export const OPEN = '☐ '
export const DONE = '☑ '
export const HEADING_LEVEL = 2
/** What a photo's line shows before its caption while editing. */
export const IMAGE_MARKER = '📷 '

/** Whether a character's link is a photo's address rather than a link. */
export function isImageHref(href: string | null | undefined): href is string {
  return href?.startsWith(NOTE_IMAGE_SCHEME) === true
}

/** The photo line `line` (starting at `start` in `doc`) is, if it is one. */
export function imageOfLine(
  doc: Pick<RichDoc, 'styles'>,
  line: string,
  start: number,
): { imageId: string; at: number } | null {
  const at = line.indexOf(IMAGE_MARKER)
  if (at === -1) return null
  const href = doc.styles[start + at]?.href
  if (!isImageHref(href)) return null
  return { imageId: href.slice(NOTE_IMAGE_SCHEME.length), at }
}

const MARKER = /^([ \t]*)(• |☐ |☑ |(\d{1,9})([.)]) )/

/** A line's list marker, where it ends, and what kind of list it makes. */
export function lineMarker(line: string): {
  kind: ListKind
  indent: string
  end: number
  number?: number
  delim?: '.' | ')'
  checked?: boolean
} | null {
  const m = MARKER.exec(line)
  if (!m) return null
  const indent = m[1]
  const end = m[0].length
  if (m[2] === BULLET) return { kind: 'bullet', indent, end }
  if (m[2] === OPEN || m[2] === DONE)
    return { kind: 'check', indent, end, checked: m[2] === DONE }
  return {
    kind: 'number',
    indent,
    end,
    number: Number(m[3]),
    delim: m[4] as '.' | ')',
  }
}

function spanStyle(span: NoteSpan) {
  return styleOf(span.bold === true, span.italic === true, span.href ?? null)
}

function markerText(block: NoteBlock): string {
  switch (block.kind) {
    case 'bullet':
      return `${block.indent}${BULLET}`
    case 'number':
      return `${block.indent}${block.number}${block.delim} `
    case 'check':
      return `${block.indent}${block.checked ? DONE : OPEN}`
    default:
      return ''
  }
}

/** The editor's view of a body. */
export function fromMarkdown(body: string): RichDoc {
  const lines: string[] = []
  const out: CharStyle[] = []
  const headings: number[] = []
  for (const block of parseNoteMarkdown(body)) {
    if (lines.length > 0) out.push(PLAIN)
    if (block.kind === 'image') {
      const line = `${IMAGE_MARKER}${block.spans.map((span) => span.text).join('')}`
      const style = styleOf(false, false, `${NOTE_IMAGE_SCHEME}${block.imageId}`)
      for (let i = 0; i < line.length; i += 1) out.push(style)
      lines.push(line)
      headings.push(0)
      continue
    }
    const marker = markerText(block)
    let line = marker
    for (let i = 0; i < marker.length; i += 1) out.push(PLAIN)
    for (const span of block.spans) {
      line += span.text
      const style = spanStyle(span)
      for (let i = 0; i < span.text.length; i += 1) out.push(style)
    }
    lines.push(line)
    headings.push(block.kind === 'heading' ? block.level : 0)
  }
  return { text: lines.join('\n'), styles: out, headings, source: body }
}

export function emptyDoc(): RichDoc {
  return fromMarkdown('')
}

/** Characters as runs of one style. */
export function runs(
  text: string,
  of: readonly CharStyle[],
  from = 0,
  to = text.length,
): { text: string; style: CharStyle }[] {
  const out: { text: string; style: CharStyle }[] = []
  let start = from
  for (let i = from + 1; i <= to; i += 1)
    if (i === to || of[i] !== of[start]) {
      if (i > start) out.push({ text: text.slice(start, i), style: of[start] })
      start = i
    }
  return out
}

function spansOf(
  text: string,
  of: readonly CharStyle[],
  from: number,
  to: number,
): NoteSpan[] {
  return runs(text, of, from, to).map(({ text: part, style }) => ({
    text: part,
    ...(style.bold ? { bold: true as const } : {}),
    ...(style.italic ? { italic: true as const } : {}),
    // A photo's address off its line is nothing: the text stays, plain.
    ...(style.href !== null && !isImageHref(style.href)
      ? { href: style.href }
      : {}),
  }))
}

/** Where each line starts in `text`. */
export function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1)
    if (text[i] === '\n') starts.push(i + 1)
  return starts
}

/** The editor's text as a body. */
export function toMarkdown(doc: RichDoc): string {
  const starts = lineStarts(doc.text)
  // A paragraph written as `1\. text` shows as `1. text`; it stays a paragraph.
  const paragraphs = new Set(
    parseNoteMarkdown(doc.source)
      .filter((block) => block.kind === 'paragraph')
      .map((block) => block.spans.map((span) => span.text).join('')),
  )
  const blocks: NoteBlock[] = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1] - 1 : doc.text.length
    const line = doc.text.slice(start, end)
    const image = imageOfLine(doc, line, start)
    if (image)
      return {
        kind: 'image',
        imageId: image.imageId,
        spans: [
          {
            text:
              line.slice(0, image.at) +
              line.slice(image.at + IMAGE_MARKER.length),
          },
        ].filter((span) => span.text !== ''),
      }
    const level = doc.headings[index] ?? 0
    if (level > 0)
      return {
        kind: 'heading',
        level,
        spans: spansOf(doc.text, doc.styles, start, end),
      }
    const marker = lineMarker(line)
    if (!marker || (marker.kind === 'number' && paragraphs.has(line)))
      return { kind: 'paragraph', spans: spansOf(doc.text, doc.styles, start, end) }
    const spans = spansOf(doc.text, doc.styles, start + marker.end, end)
    switch (marker.kind) {
      case 'bullet':
        return { kind: 'bullet', indent: marker.indent, spans }
      case 'check':
        return {
          kind: 'check',
          indent: marker.indent,
          checked: marker.checked === true,
          spans,
        }
      default:
        return {
          kind: 'number',
          indent: marker.indent,
          number: marker.number ?? 1,
          delim: marker.delim ?? '.',
          spans,
        }
    }
  })
  return writeNoteMarkdown(blocks, doc.source)
}

function countLines(text: string) {
  let n = 0
  for (const char of text) if (char === '\n') n += 1
  return n
}

function lineAt(text: string, offset: number) {
  return countLines(text.slice(0, offset))
}

/**
 * `text` put in for `[start, end)`, in `style` (or the styles of `fragment`),
 * with the heading levels of the lines it makes.
 */
function splice(
  doc: RichDoc,
  start: number,
  end: number,
  insert: { text: string; styles: readonly CharStyle[]; headings: readonly number[] },
): RichDoc {
  const text = doc.text.slice(0, start) + insert.text + doc.text.slice(end)
  const nextStyles = [
    ...doc.styles.slice(0, start),
    ...insert.styles,
    ...doc.styles.slice(end),
  ]
  const first = lineAt(doc.text, start)
  const removed = countLines(doc.text.slice(start, end))
  const last = first + removed
  const starts = lineStarts(doc.text)
  const headEmpty = start === starts[first]
  const lastEnd =
    last + 1 < starts.length ? starts[last + 1] - 1 : doc.text.length
  const tailEmpty = end === lastEnd
  const made = insert.headings.length
  const fragLines = insert.text.split('\n')
  const levels: number[] = []
  for (let i = 0; i < made; i += 1) {
    const own = insert.headings[i] ?? 0
    const empty = fragLines[i] === ''
    if (i === 0) {
      if (!headEmpty) levels.push(doc.headings[first] ?? 0)
      else if (!empty) levels.push(own || (made === 1 ? (doc.headings[first] ?? 0) : 0))
      else if (made === 1)
        levels.push(
          tailEmpty ? (doc.headings[first] ?? 0) : (doc.headings[last] ?? 0),
        )
      else levels.push(own)
    } else if (i === made - 1) {
      levels.push(tailEmpty || !empty ? own : (doc.headings[last] ?? 0))
    } else levels.push(own)
  }
  const headings = [
    ...doc.headings.slice(0, first),
    ...levels,
    ...doc.headings.slice(last + 1),
  ]
  return { text, styles: nextStyles, headings, source: doc.source }
}

function plainInsert(text: string, style: CharStyle = PLAIN) {
  return {
    text,
    styles: Array.from({ length: text.length }, () => style),
    headings: Array.from({ length: countLines(text) + 1 }, () => 0),
  }
}

/** `text` put in for `[start, end)`, every character in `style`. */
export function replaceRange(
  doc: RichDoc,
  start: number,
  end: number,
  text: string,
  style: CharStyle = PLAIN,
): RichDoc {
  return splice(doc, start, end, plainInsert(text, style))
}

/** Where `offset` is after `[start, end)` became `length` characters. */
export function moveOffset(
  offset: number,
  start: number,
  end: number,
  length: number,
) {
  if (offset <= start) return offset
  if (offset >= end) return offset + length - (end - start)
  return start + length
}

/** Pasted text, read as Markdown, so a pasted list stays a list. */
function pasted(text: string, atLineStart: boolean): RichDoc {
  if (atLineStart) return fromMarkdown(text)
  const [head, ...rest] = text.split('\n')
  // The first line goes on a line already begun: a marker there is text.
  const first = fromMarkdown(
    head
      .replace(/^(\s*)([-*+#])/, '$1\\$2')
      .replace(/^(\s*)(\d+)([.)])/, '$1$2\\$3'),
  )
  if (rest.length === 0) return first
  const doc = fromMarkdown(rest.join('\n'))
  return {
    text: `${first.text}\n${doc.text}`,
    styles: [...first.styles, PLAIN, ...doc.styles],
    headings: [0, ...doc.headings],
    source: '',
  }
}

export interface Change {
  doc: RichDoc
  /** Where the cursor goes, when the change moved it past what was typed. */
  selection?: Selection
}

/**
 * The field's text changed to `next`. `before` is the selection the change
 * was made at, which places it among repeated letters; `typing` is the style
 * the toolbar chose for what is typed next.
 */
export function applyTextChange(
  doc: RichDoc,
  next: string,
  before: Selection | null,
  typing: CharStyle | null = null,
): Change {
  const old = doc.text
  if (next === old) return { doc }
  let start = 0
  const limit = Math.min(old.length, next.length)
  while (start < limit && old[start] === next[start]) start += 1
  if (before) start = Math.min(start, before.start)
  let suffix = 0
  while (
    suffix < limit - start &&
    old[old.length - 1 - suffix] === next[next.length - 1 - suffix]
  )
    suffix += 1
  const end = old.length - suffix
  const inserted = next.slice(start, next.length - suffix)
  const removed = old.slice(start, end)
  const starts = lineStarts(old)
  const line = lineAt(old, start)
  const lineStart = starts[line]
  const lineEnd = line + 1 < starts.length ? starts[line + 1] - 1 : old.length
  const lineText = old.slice(lineStart, lineEnd)

  if (inserted === '\n' && removed === '') {
    const marker = lineMarker(lineText)
    if (marker && start >= lineStart + marker.end) {
      // Return on an empty list line ends the list.
      if (lineText.length === marker.end && start === lineEnd) {
        const cleared = replaceRange(doc, lineStart, lineEnd, '')
        return {
          doc: cleared,
          selection: { start: lineStart, end: lineStart },
        }
      }
      const continued =
        marker.kind === 'bullet'
          ? `${marker.indent}${BULLET}`
          : marker.kind === 'check'
            ? `${marker.indent}${OPEN}`
            : `${marker.indent}${(marker.number ?? 0) + 1}${marker.delim ?? '.'} `
      const made = replaceRange(doc, start, end, `\n${continued}`)
      const at = start + 1 + continued.length
      return { doc: made, selection: { start: at, end: at } }
    }
  }

  // A photo's line is never joined with another (APP-349): backspace at its
  // start takes an empty line above away, and otherwise only moves the cursor.
  if (inserted === '' && removed === '\n') {
    const nextEnd = line + 2 < starts.length ? starts[line + 2] - 1 : old.length
    const nextText = old.slice(start + 1, nextEnd)
    const intoPhoto = imageOfLine(doc, nextText, start + 1)
    const fromPhoto = imageOfLine(doc, lineText, lineStart)
    // An empty line next to a photo goes, as any empty line does.
    if ((intoPhoto && lineText === '') || (fromPhoto && nextText === '')) {
      const made = replaceRange(doc, start, start + 1, '')
      return { doc: made, selection: { start, end: start } }
    }
    if (intoPhoto || fromPhoto) return { doc, selection: { start, end: start } }
  }

  // Backspace over a photo's marker takes the photo out (APP-349); its
  // caption stays, as text.
  if (inserted === '' && end <= lineEnd) {
    const image = imageOfLine(doc, lineText, lineStart)
    const from = image ? lineStart + image.at : -1
    if (image && start < from + IMAGE_MARKER.length && end > from) {
      const caption =
        lineText.slice(0, image.at) +
        lineText.slice(image.at + IMAGE_MARKER.length)
      const made = replaceRange(doc, lineStart, lineEnd, caption)
      return { doc: made, selection: { start: from, end: from } }
    }
  }

  // Backspace over a marker's space takes the whole marker away.
  if (inserted === '' && removed === ' ') {
    const marker = lineMarker(lineText)
    if (marker && start === lineStart + marker.end - 1) {
      const made = replaceRange(doc, lineStart, lineStart + marker.end, '')
      return { doc: made, selection: { start: lineStart, end: lineStart } }
    }
  }

  // Markdown typed at a line's start becomes what it means.
  if (inserted === ' ' && removed === '') {
    const typed = old.slice(lineStart, start)
    const shortcut =
      typed === '-' || typed === '*'
        ? BULLET
        : typed === '[]' || typed === '[ ]'
          ? OPEN
          : null
    if (shortcut) {
      const made = replaceRange(doc, lineStart, start, shortcut)
      const at = lineStart + shortcut.length
      return { doc: made, selection: { start: at, end: at } }
    }
    if (/^#{1,6}$/.test(typed) && (doc.headings[line] ?? 0) === 0) {
      const made = replaceRange(doc, lineStart, start, '')
      const headings = [...made.headings]
      headings[line] = HEADING_LEVEL
      return {
        doc: { ...made, headings },
        selection: { start: lineStart, end: lineStart },
      }
    }
  }

  if (inserted.length > 1) {
    const fragment = pasted(inserted, start === lineStart)
    // Typed by the keyboard (a suggestion, a dictation): plain, and in the
    // style it was typed in. Pasted Markdown: as it reads.
    if (fragment.text === inserted && fragment.styles.every((s) => s === PLAIN))
      return {
        doc: splice(doc, start, end, plainInsert(inserted, typing ?? inherit(doc, start))),
      }
    const made = splice(doc, start, end, fragment)
    const at = start + fragment.text.length
    return { doc: made, selection: { start: at, end: at } }
  }

  return {
    doc: splice(
      doc,
      start,
      end,
      plainInsert(inserted, inserted === '\n' ? PLAIN : (typing ?? inherit(doc, start))),
    ),
  }
}

/** The style text typed at `offset` takes: the character before it, not its link. */
function inherit(doc: RichDoc, offset: number): CharStyle {
  if (offset === 0 || doc.text[offset - 1] === '\n') return PLAIN
  const before = doc.styles[offset - 1] ?? PLAIN
  if (before.href === null) return before
  const after = doc.styles[offset]
  // Inside a link it grows; at its end the link stops.
  return after === before ? before : styleOf(before.bold, before.italic, null)
}

/** The line indexes `selection` touches. */
function linesOf(doc: RichDoc, { start, end }: Selection) {
  const first = lineAt(doc.text, start)
  const last = lineAt(doc.text, Math.max(start, end))
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

function lineRange(doc: RichDoc, index: number) {
  const starts = lineStarts(doc.text)
  const start = starts[index]
  const end = index + 1 < starts.length ? starts[index + 1] - 1 : doc.text.length
  return { start, end, text: doc.text.slice(start, end) }
}

export interface Formats {
  bold: boolean
  italic: boolean
  heading: boolean
  bullet: boolean
  number: boolean
  check: boolean
  link: string | null
}

function covered(
  doc: RichDoc,
  { start, end }: Selection,
  test: (style: CharStyle) => boolean,
) {
  let any = false
  for (let i = start; i < end; i += 1) {
    if (doc.text[i] === '\n') continue
    any = true
    if (!test(doc.styles[i])) return false
  }
  return any
}

/** A photo's address is not a link the toolbar shows or edits. */
function shownLink(href: string | null) {
  return isImageHref(href) ? null : href
}

/** What the toolbar shows as on, for this selection. */
export function formatsAt(
  doc: RichDoc,
  selection: Selection,
  typing: CharStyle | null,
): Formats {
  const lines = linesOf(doc, selection)
  const markers = lines.map((i) => lineMarker(lineRange(doc, i).text))
  const all = (kind: ListKind) => markers.every((m) => m?.kind === kind)
  const here =
    selection.end > selection.start
      ? null
      : (typing ?? inherit(doc, selection.start))
  const styleAt =
    doc.styles[selection.start] ?? doc.styles[selection.start - 1] ?? PLAIN
  return {
    bold: here ? here.bold : covered(doc, selection, (s) => s.bold),
    italic: here ? here.italic : covered(doc, selection, (s) => s.italic),
    heading: lines.every((i) => (doc.headings[i] ?? 0) > 0),
    bullet: all('bullet'),
    number: all('number'),
    check: all('check'),
    link: shownLink(
      selection.end > selection.start
        ? covered(doc, selection, (s) => s.href !== null)
          ? styleAt.href
          : null
        : (doc.styles[selection.start - 1]?.href ?? null),
    ),
  }
}

export interface Edit {
  doc: RichDoc
  selection: Selection
  /** The style what is typed next takes, when nothing was selected. */
  typing: CharStyle | null
}

/** Bold or italic on or off: on the selection, or on what is typed next. */
export function toggleStyle(
  doc: RichDoc,
  selection: Selection,
  mark: 'bold' | 'italic',
  typing: CharStyle | null,
): Edit {
  const on = formatsAt(doc, selection, typing)[mark]
  const change = (s: CharStyle) =>
    styleOf(
      mark === 'bold' ? !on : s.bold,
      mark === 'italic' ? !on : s.italic,
      s.href,
    )
  if (selection.end === selection.start)
    return {
      doc,
      selection,
      typing: change(typing ?? inherit(doc, selection.start)),
    }
  const next = doc.styles.map((s, i) =>
    i >= selection.start && i < selection.end && doc.text[i] !== '\n'
      ? change(s)
      : s,
  )
  return { doc: { ...doc, styles: next }, selection, typing: null }
}

/**
 * A link on the selection; with nothing selected, the address itself is put
 * in as the link's text. `null` takes the link off the selection, or off the
 * link the cursor is in.
 */
export function setLink(
  doc: RichDoc,
  selection: Selection,
  href: string | null,
): Edit {
  let { start, end } = selection
  if (href === null && start === end) {
    const at = doc.styles[start - 1]?.href ? start - 1 : start
    const link = doc.styles[at]?.href
    if (!link) return { doc, selection, typing: null }
    start = at
    while (start > 0 && doc.styles[start - 1]?.href === link) start -= 1
    end = at
    while (end < doc.text.length && doc.styles[end]?.href === link) end += 1
  }
  if (href !== null && start === end) {
    const made = replaceRange(
      doc,
      start,
      end,
      href,
      styleOf(false, false, href),
    )
    const at = start + href.length
    return { doc: made, selection: { start: at, end: at }, typing: PLAIN }
  }
  // A photo's line keeps its address: a link is not laid over it (APP-349).
  const next = doc.styles.map((s, i) =>
    i >= start && i < end && doc.text[i] !== '\n' && !isImageHref(s.href)
      ? styleOf(s.bold, s.italic, href)
      : s,
  )
  return { doc: { ...doc, styles: next }, selection, typing: null }
}

/** Rewrites the start of each line in `lines`, keeping the selection on its text. */
function reprefix(
  doc: RichDoc,
  selection: Selection,
  lines: number[],
  prefix: (index: number, line: string, nth: number) => string,
  headings: (index: number) => number,
): Edit {
  let next = doc
  let { start, end } = selection
  // Bottom up, so the offsets of the lines still to do stay put.
  for (let k = lines.length - 1; k >= 0; k -= 1) {
    const index = lines[k]
    const range = lineRange(next, index)
    const marker = lineMarker(range.text)
    const from = range.start + (marker ? marker.indent.length : 0)
    const to = range.start + (marker ? marker.end : 0)
    const text = prefix(index, range.text, k)
    next = replaceRange(next, from, to, text)
    start = moveOffset(start, from, to, text.length)
    end = moveOffset(end, from, to, text.length)
  }
  const levels = [...next.headings]
  for (const index of lines) levels[index] = headings(index)
  return {
    doc: { ...next, headings: levels },
    selection: { start, end },
    typing: null,
  }
}

/** The lines a heading, or plain text again when they all are one. */
export function toggleHeading(doc: RichDoc, selection: Selection): Edit {
  const lines = linesOf(doc, selection)
  const on = formatsAt(doc, selection, null).heading
  return reprefix(
    doc,
    selection,
    lines,
    () => '',
    () => (on ? 0 : HEADING_LEVEL),
  )
}

/** The lines a list of `kind`, or plain text again when they all are one. */
export function toggleList(
  doc: RichDoc,
  selection: Selection,
  kind: ListKind,
): Edit {
  const lines = linesOf(doc, selection)
  const on = formatsAt(doc, selection, null)[kind]
  const above =
    lines[0] > 0 ? lineMarker(lineRange(doc, lines[0] - 1).text) : null
  const first = above?.kind === 'number' ? (above.number ?? 0) + 1 : 1
  return reprefix(
    doc,
    selection,
    lines,
    (_, __, nth) =>
      on
        ? ''
        : kind === 'bullet'
          ? BULLET
          : kind === 'check'
            ? OPEN
            : `${first + nth}. `,
    () => 0,
  )
}

/** Ticks or unticks checklist line `index`. */
export function toggleCheck(doc: RichDoc, index: number): RichDoc {
  const range = lineRange(doc, index)
  const marker = lineMarker(range.text)
  if (marker?.kind !== 'check') return doc
  const at = range.start + marker.indent.length
  return replaceRange(doc, at, at + 2, marker.checked ? OPEN : DONE)
}

/** Where line `index` ends: the cursor's place when a tap opens it. */
export function lineEnd(doc: RichDoc, index: number): number {
  const starts = lineStarts(doc.text)
  if (index + 1 >= starts.length) return doc.text.length
  return Math.max(0, starts[index + 1] - 1)
}
