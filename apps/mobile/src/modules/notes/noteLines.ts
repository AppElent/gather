/**
 * Which lines of a note can be sent to a list, and what each one says
 * (APP-350, designs/notes L1).
 *
 * A line is one block of the Markdown body (`@gather/core/note-markdown`). A
 * checklist, bulleted, numbered or plain line can be sent; a heading names
 * the lines under it and is not itself something to buy or do, nor is a
 * photo (APP-349), and an empty line says nothing. What is sent is the line's text as it reads, with no
 * Markdown and no list marker in it.
 *
 * Pure, so the rule is tested without a phone.
 */
import {
  type NoteBlock,
  parseNoteMarkdown,
} from '@gather/core/note-markdown'

export interface NoteLine {
  /** The line's index in the body, which is what a selection holds. */
  index: number
  block: NoteBlock
  /** The text it reads as, trimmed; '' for a line nothing can be made of. */
  text: string
  selectable: boolean
}

function plainText(block: NoteBlock): string {
  return block.spans
    .map((span) => span.text)
    .join('')
    .trim()
}

/** Every line of `body`, and whether it can be sent. */
export function noteLines(body: string): NoteLine[] {
  return parseNoteMarkdown(body).map((block, index) => {
    const text = plainText(block)
    return {
      index,
      block,
      text,
      selectable:
        block.kind !== 'heading' && block.kind !== 'image' && text !== '',
    }
  })
}

/** Whether a note has anything to select. */
export function hasSelectableLines(body: string): boolean {
  return noteLines(body).some((line) => line.selectable)
}

/**
 * The texts of the selected lines, in the note's order, whatever order they
 * were tapped in. A selected index that no longer is a selectable line (the
 * note changed underneath) is left out.
 */
export function selectedTexts(
  body: string,
  selected: ReadonlySet<number>,
): string[] {
  return noteLines(body)
    .filter((line) => line.selectable && selected.has(line.index))
    .map((line) => line.text)
}
