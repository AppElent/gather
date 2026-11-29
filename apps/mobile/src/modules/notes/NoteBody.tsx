/**
 * A note's body with formatting (APP-345, designs/notes N1–N3): read as it
 * looks, never as Markdown, and edited the same way.
 *
 * Reading, a checklist line ticks with a tap and a link opens; a tap on the
 * text opens the editor at that line. Editing, the field shows the text with
 * its styles and the bar above the keyboard sets them. Both read and write
 * the body as Markdown (`@gather/core/note-markdown`), which the screen saves
 * as it saved plain text.
 */
import {
  type NoteBlock,
  type NoteSpan,
  noteLinkFromInput,
  noteLinkUrl,
  parseNoteMarkdown,
  toggleNoteCheck,
} from '@gather/core/note-markdown'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  type TextStyle,
  View,
} from 'react-native'

import { haptics } from '../../feedback/haptics'
import { useI18n } from '../../i18n'
import {
  openBrowserAsync,
  showAlert,
  usePrompt,
} from '../../observability/native-presentation'
import { UI_ICONS } from '../../theme/icons'
import { type Tokens, TYPE } from '../../theme/tokens'
import {
  applyTextChange,
  type CharStyle,
  type Edit,
  formatsAt,
  fromMarkdown,
  type ListKind,
  lineEnd,
  lineMarker,
  lineStarts,
  type RichDoc,
  runs,
  type Selection,
  setLink,
  toggleHeading,
  toggleList,
  toggleStyle,
  toMarkdown,
} from './richText'

export type NoteEditor = ReturnType<typeof useNoteEditor>

/**
 * The body's editing state. `markdown` is the body as the screen holds it;
 * `onChange` gets every edit as Markdown. `onDone` runs when editing ends.
 */
export function useNoteEditor(
  markdown: string,
  onChange: (next: string) => void,
  onDone: () => void,
) {
  const [editing, setEditing] = useState(false)
  const [doc, setDoc] = useState<RichDoc>(() => fromMarkdown(markdown))
  const docRef = useRef(doc)
  docRef.current = doc
  /** The body this editor last made or took, to tell an edit from elsewhere. */
  const known = useRef(markdown)
  /**
   * The field's own text as it last reported it, until this editor changes
   * the text itself: only a repeat of that report is not a new edit.
   */
  const native = useRef<string | null>(null)
  if (markdown !== known.current) {
    known.current = markdown
    native.current = null
    const next = fromMarkdown(markdown)
    docRef.current = next
    setDoc(next)
  }
  const selection = useRef<Selection>({ start: 0, end: 0 })
  const [shown, setShown] = useState<Selection>(selection.current)
  /** A selection the field is told to take, once, after an edit moved it. */
  const [forced, setForcedState] = useState<Selection | null>(null)
  const forcedRef = useRef<Selection | null>(null)
  const setForced = useCallback((next: Selection | null) => {
    forcedRef.current = next
    setForcedState(next)
  }, [])
  const [typing, setTypingState] = useState<CharStyle | null>(null)
  /** The same, for events that arrive before the next render. */
  const typingRef = useRef<CharStyle | null>(null)
  const setTyping = useCallback((next: CharStyle | null) => {
    typingRef.current = next
    setTypingState(next)
  }, [])
  const typed = useRef(false)
  /** A prompt is up: the field losing focus to it does not end editing. */
  const prompting = useRef(false)
  const input = useRef<TextInputInstance>(null)

  useEffect(() => {
    if (!forced) return
    const timer = setTimeout(() => setForced(null), 250)
    return () => clearTimeout(timer)
  }, [forced, setForced])

  const latest = useRef({ onChange, onDone })
  latest.current = { onChange, onDone }

  const commit = useCallback((next: RichDoc, moved?: Selection) => {
    const body = toMarkdown(next)
    const kept = { ...next, source: body }
    docRef.current = kept
    setDoc(kept)
    if (moved) {
      selection.current = moved
      setShown(moved)
      setForced(moved)
    }
    if (body !== known.current) {
      known.current = body
      latest.current.onChange(body)
    }
  }, [setForced])

  function onChangeText(next: string) {
    // iOS reports a keystroke twice; the second time it may still hold the
    // text from before this editor's own change, which is not a new edit.
    if (next === native.current) return
    native.current = next
    typed.current = true
    setForced(null)
    const change = applyTextChange(
      docRef.current,
      next,
      selection.current,
      typingRef.current,
    )
    commit(change.doc, change.selection)
  }

  function onSelectionChange(event: TextInputSelectionChangeEvent) {
    const next = event.nativeEvent.selection
    const was = selection.current
    const told = forcedRef.current
    if (told) {
      // Until the field takes the caret it was told, it reports where its
      // own caret was before this editor's change.
      if (told.start !== next.start || told.end !== next.end) return
      setForced(null)
    }
    selection.current = next
    setShown(next)
    // The style chosen for what is typed next lasts while typing goes on,
    // and while the field only reports the caret where it already was.
    const stayed = next.start === was.start && next.end === was.end
    if (typed.current) typed.current = false
    else if (
      !stayed &&
      (next.start !== next.end || next.start !== was.start + 1)
    )
      setTyping(null)
  }

  function act(edit: Edit) {
    native.current = null
    commit(edit.doc, edit.selection)
    setTyping(edit.typing)
    haptics.selectionChanged()
  }

  const prompt = usePrompt()
  const { t } = useI18n()
  const words = t.notes.format

  function link() {
    const at = selection.current
    const current = formatsAt(docRef.current, at, typingRef.current).link
    const answered = () => {
      prompting.current = false
      input.current?.focus()
    }
    prompting.current = true
    prompt(
      words.linkTitle,
      words.linkMessage,
      [
        { text: words.linkCancel, style: 'cancel', onPress: answered },
        ...(current
          ? [
              {
                text: words.linkRemove,
                style: 'destructive' as const,
                onPress: () => {
                  answered()
                  act(setLink(docRef.current, at, null))
                },
              },
            ]
          : []),
        {
          text: words.linkAdd,
          onPress: (value?: string) => {
            answered()
            const href = noteLinkFromInput(value ?? '')
            if (href === null) {
              if ((value ?? '').trim() !== '') showAlert(words.linkInvalid)
              return
            }
            act(setLink(docRef.current, at, href))
          },
        },
      ],
      'plain-text',
      current ?? '',
    )
  }

  const formats = formatsAt(doc, shown, typing)

  return {
    editing,
    doc,
    formats,
    forced,
    input,
    markdown,
    /** Opens the editor with the cursor at the end of line `line`. */
    start(line?: number) {
      const at =
        line === undefined
          ? docRef.current.text.length
          : lineEnd(docRef.current, line)
      const place = { start: at, end: at }
      selection.current = place
      setShown(place)
      setForced(place)
      setEditing(true)
    },
    /** Ends editing: the keyboard goes, and the note reads again. */
    done() {
      input.current?.blur()
    },
    onFocus() {
      setEditing(true)
    },
    onBlur() {
      if (prompting.current) return
      setEditing(false)
      setTyping(null)
      latest.current.onDone()
    },
    onChangeText,
    onSelectionChange,
    bold: () =>
      act(
        toggleStyle(docRef.current, selection.current, 'bold', typingRef.current),
      ),
    italic: () =>
      act(
        toggleStyle(
          docRef.current,
          selection.current,
          'italic',
          typingRef.current,
        ),
      ),
    heading: () => act(toggleHeading(docRef.current, selection.current)),
    list: (kind: ListKind) =>
      act(toggleList(docRef.current, selection.current, kind)),
    link,
    /** Ticks a checklist line while reading. */
    tick(line: number) {
      const next = toggleNoteCheck(known.current, line)
      if (next === known.current) return
      haptics.selectionChanged()
      known.current = next
      native.current = null
      const made = fromMarkdown(next)
      docRef.current = made
      setDoc(made)
      latest.current.onChange(next)
      latest.current.onDone()
    },
  }
}

function spanStyle(span: NoteSpan, tokens: Tokens): TextStyle {
  return {
    ...(span.bold ? { fontWeight: '700' as const } : {}),
    ...(span.italic ? { fontStyle: 'italic' as const } : {}),
    ...(span.href !== undefined
      ? { color: tokens.accentText, textDecorationLine: 'underline' as const }
      : {}),
  }
}

function openLink(href: string) {
  const url = noteLinkUrl(href)
  if (url === null) return
  if (/^https?:/i.test(url)) void openBrowserAsync(url)
  else void Linking.openURL(url).catch(() => {})
}

function Spans({ spans, tokens }: { spans: NoteSpan[]; tokens: Tokens }) {
  return spans.map((span, i) => (
    <Text
      key={i}
      style={spanStyle(span, tokens)}
      onPress={
        span.href !== undefined && noteLinkUrl(span.href) !== null
          ? () => openLink(span.href as string)
          : undefined
      }
      accessibilityRole={span.href !== undefined ? 'link' : undefined}
    >
      {span.text}
    </Text>
  ))
}

function plainText(block: NoteBlock) {
  return block.spans.map((span) => span.text).join('')
}

function ReadLine({
  block,
  index,
  editor,
  tokens,
}: {
  block: NoteBlock
  index: number
  editor: NoteEditor
  tokens: Tokens
}) {
  const { t } = useI18n()
  const text = plainText(block)
  const open = () => editor.start(index)
  const indent =
    'indent' in block ? { paddingLeft: block.indent.length * 8 } : null
  if (block.kind === 'heading')
    return (
      <Text
        onPress={open}
        style={[styles.heading, { color: tokens.ink }]}
        accessibilityRole="header"
      >
        <Spans spans={block.spans} tokens={tokens} />
      </Text>
    )
  if (block.kind === 'paragraph')
    return (
      <Text onPress={open} style={[styles.line, { color: tokens.ink }]}>
        {text === '' ? ' ' : <Spans spans={block.spans} tokens={tokens} />}
      </Text>
    )
  if (block.kind === 'check')
    return (
      <View style={[styles.row, indent]}>
        <Pressable
          testID={`note-check-${index}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: block.checked }}
          accessibilityLabel={text || t.notes.format.check}
          onPress={() => editor.tick(index)}
          hitSlop={12}
          style={[
            styles.box,
            {
              borderColor: block.checked ? tokens.accent : tokens.muted,
              backgroundColor: block.checked ? tokens.accent : 'transparent',
            },
          ]}
        >
          {block.checked ? (
            <UI_ICONS.Check size={12} color={tokens.onAccent} strokeWidth={3.6} />
          ) : null}
        </Pressable>
        <Text
          onPress={open}
          style={[
            styles.line,
            styles.rowText,
            block.checked
              ? { color: tokens.muted, textDecorationLine: 'line-through' }
              : { color: tokens.ink },
          ]}
        >
          {text === '' ? ' ' : <Spans spans={block.spans} tokens={tokens} />}
        </Text>
      </View>
    )
  return (
    <View style={[styles.row, indent]}>
      <Text
        style={[styles.line, styles.marker, { color: tokens.muted }]}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {block.kind === 'number' ? `${block.number}${block.delim}` : '•'}
      </Text>
      <Text
        onPress={open}
        style={[styles.line, styles.rowText, { color: tokens.ink }]}
      >
        {text === '' ? ' ' : <Spans spans={block.spans} tokens={tokens} />}
      </Text>
    </View>
  )
}

/** The editor's text with its styles, as the field's children. */
function EditorText({ doc, tokens }: { doc: RichDoc; tokens: Tokens }) {
  const starts = lineStarts(doc.text)
  const lines: ReactNode[] = []
  starts.forEach((start, index) => {
    const end =
      index + 1 < starts.length ? starts[index + 1] - 1 : doc.text.length
    const line = doc.text.slice(start, end)
    const level = doc.headings[index] ?? 0
    const marker = level > 0 ? null : lineMarker(line)
    const checked = marker?.kind === 'check' && marker.checked === true
    const from = start + (marker?.end ?? 0)
    lines.push(
      <Text
        key={`l${index}`}
        style={
          level > 0
            ? styles.heading
            : checked
              ? { color: tokens.muted, textDecorationLine: 'line-through' }
              : undefined
        }
      >
        {marker ? (
          <Text
            style={{
              color: marker.kind === 'check' ? tokens.accentText : tokens.muted,
              textDecorationLine: 'none',
            }}
          >
            {line.slice(0, marker.end)}
          </Text>
        ) : null}
        {runs(doc.text, doc.styles, from, end).map((run, i) => (
          <Text
            key={i}
            style={spanStyle(
              {
                text: run.text,
                ...(run.style.bold ? { bold: true } : {}),
                ...(run.style.italic ? { italic: true } : {}),
                ...(run.style.href !== null ? { href: run.style.href } : {}),
              },
              tokens,
            )}
          >
            {run.text}
          </Text>
        ))}
        {index + 1 < starts.length ? '\n' : null}
      </Text>,
    )
  })
  return <Text>{lines}</Text>
}

export function NoteBody({
  editor,
  tokens,
  placeholder,
}: {
  editor: NoteEditor
  tokens: Tokens
  placeholder: string
}) {
  const blocks = useMemo(
    () => parseNoteMarkdown(editor.markdown),
    [editor.markdown],
  )
  const { editing, input } = editor
  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing, input])

  if (!editing)
    return (
      <View testID="note-body-read" style={styles.read}>
        {editor.markdown === '' ? (
          <Text
            testID="note-body-empty"
            onPress={() => editor.start()}
            style={[styles.line, styles.empty, { color: tokens.muted }]}
          >
            {placeholder}
          </Text>
        ) : (
          blocks.map((block, index) => (
            <ReadLine
              key={index}
              block={block}
              index={index}
              editor={editor}
              tokens={tokens}
            />
          ))
        )}
        <Pressable
          accessibilityElementsHidden
          importantForAccessibility="no"
          onPress={() => editor.start()}
          style={styles.below}
        />
      </View>
    )

  return (
    <TextInput
      testID="note-body"
      ref={input}
      onChangeText={editor.onChangeText}
      onSelectionChange={editor.onSelectionChange}
      selection={editor.forced ?? undefined}
      onFocus={editor.onFocus}
      onBlur={editor.onBlur}
      placeholder={placeholder}
      placeholderTextColor={tokens.muted}
      multiline
      scrollEnabled={false}
      accessibilityLabel={placeholder}
      style={[styles.field, { color: tokens.ink }]}
    >
      <EditorText doc={editor.doc} tokens={tokens} />
    </TextInput>
  )
}

function Tool({
  label,
  on,
  onPress,
  tokens,
  children,
}: {
  label: string
  on: boolean
  onPress: () => void
  tokens: Tokens
  children: (color: string) => ReactNode
}) {
  const color = on ? tokens.accentText : tokens.ink
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[
        styles.tool,
        { backgroundColor: on ? tokens.tintOf('home').wash : 'transparent' },
      ]}
    >
      {children(color)}
    </Pressable>
  )
}

/** The bar above the keyboard (N1): heading, bold, italic, three lists, link. */
export function NoteFormatBar({
  editor,
  tokens,
}: {
  editor: NoteEditor
  tokens: Tokens
}) {
  const { t } = useI18n()
  const words = t.notes.format
  const { formats } = editor
  const icon = { size: 20, strokeWidth: 2 }
  return (
    <View
      testID="note-format-bar"
      accessibilityRole="toolbar"
      accessibilityLabel={words.bar}
      style={styles.bar}
    >
      <Tool label={words.heading} on={formats.heading} onPress={editor.heading} tokens={tokens}>
        {(color) => <Text style={[styles.toolText, { color }]}>Aa</Text>}
      </Tool>
      <Tool label={words.bold} on={formats.bold} onPress={editor.bold} tokens={tokens}>
        {(color) => (
          <Text style={[styles.toolText, styles.toolBold, { color }]}>B</Text>
        )}
      </Tool>
      <Tool label={words.italic} on={formats.italic} onPress={editor.italic} tokens={tokens}>
        {(color) => (
          <Text style={[styles.toolText, styles.toolItalic, { color }]}>I</Text>
        )}
      </Tool>
      <Tool
        label={words.bullets}
        on={formats.bullet}
        onPress={() => editor.list('bullet')}
        tokens={tokens}
      >
        {(color) => <UI_ICONS.List color={color} {...icon} />}
      </Tool>
      <Tool
        label={words.numbers}
        on={formats.number}
        onPress={() => editor.list('number')}
        tokens={tokens}
      >
        {(color) => <UI_ICONS.ListOrdered color={color} {...icon} />}
      </Tool>
      <Tool
        label={words.checklist}
        on={formats.check}
        onPress={() => editor.list('check')}
        tokens={tokens}
      >
        {(color) => <UI_ICONS.Checklist color={color} {...icon} />}
      </Tool>
      <Tool
        label={words.link}
        on={formats.link !== null}
        onPress={editor.link}
        tokens={tokens}
      >
        {(color) => <UI_ICONS.Link color={color} {...icon} />}
      </Tool>
    </View>
  )
}

const styles = StyleSheet.create({
  read: { gap: 6, minHeight: 320 },
  line: { ...TYPE.body, lineHeight: 24 },
  empty: { minHeight: 24 },
  heading: { ...TYPE.title3, fontWeight: '700', marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  rowText: { flex: 1 },
  marker: { minWidth: 14 },
  box: {
    width: 20,
    height: 20,
    marginTop: 2,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  below: { flexGrow: 1, minHeight: 120 },
  field: {
    ...TYPE.body,
    minHeight: 320,
    padding: 0,
    textAlignVertical: 'top',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingTop: 6,
  },
  tool: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolText: { ...TYPE.bodyStrong },
  toolBold: { fontWeight: '800' },
  toolItalic: { fontStyle: 'italic', fontWeight: '500' },
})
