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

import { MenuView } from '@expo/ui/community/menu'
import {
  insertNoteImage,
  type NoteBlock,
  type NoteSpan,
  noteLinkFromInput,
  noteLinkUrl,
  parseNoteMarkdown,
  removeNoteImage,
  toggleNoteCheck,
} from '@gather/core/note-markdown'
import { Image } from 'expo-image'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ActivityIndicator,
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
import type { PhotoSource } from '../../photo/pickPhoto'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, type Tokens, TYPE } from '../../theme/tokens'
import {
  applyTextChange,
  type CharStyle,
  type Edit,
  formatsAt,
  fromMarkdown,
  isImageHref,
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
  /**
   * Bumped when the field's text is an edit this editor refused (a photo's
   * line joined with another). The field is made again, as the native field
   * keeps its own text when what it is given is unchanged, and takes the
   * keyboard back; losing it meanwhile does not end editing.
   */
  const [redraw, setRedraw] = useState(0)
  const redrawing = useRef(false)
  useEffect(() => {
    if (redraw === 0) return
    input.current?.focus()
    const at = selection.current
    input.current?.setSelection(at.start, at.end)
    // The old field's blur can come after the new one's focus.
    const timer = setTimeout(() => {
      redrawing.current = false
    }, 300)
    return () => clearTimeout(timer)
  }, [redraw])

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
    if (change.doc === docRef.current && next !== change.doc.text) {
      native.current = null
      redrawing.current = true
      setRedraw((n) => n + 1)
    }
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
    redraw,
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
      if (prompting.current || redrawing.current) return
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
      replaceBody(next)
    },
    /** The line the cursor is on, where a photo picked now goes. */
    caretLine() {
      const at = selection.current.start
      return lineStarts(docRef.current.text).filter((start) => start <= at)
        .length - 1
    },
    /** Puts an added photo's line after line `line`, and saves (APP-349). */
    insertImage(line: number, imageId: string) {
      replaceBody(insertNoteImage(known.current, line, imageId))
    },
    /** Takes a photo's line out, and saves: the photo goes with it. */
    removeImage(imageId: string) {
      const next = removeNoteImage(known.current, imageId)
      if (next !== known.current) replaceBody(next)
    },
  }

  /** A change made while reading: saved at once, as leaving the editor does. */
  function replaceBody(next: string) {
    known.current = next
    native.current = null
    const made = fromMarkdown(next)
    docRef.current = made
    setDoc(made)
    latest.current.onChange(next)
    latest.current.onDone()
  }
}

function spanStyle(
  span: NoteSpan,
  tokens: Tokens,
  extra: TextStyle | null = null,
): TextStyle {
  return {
    ...extra,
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

/** A photo as the body shows it: from the note, or the file just picked. */
export interface NotePhotoSource {
  uri: string
  width: number
  height: number
  /** A note's own photo is private: fetched with the caller's token. */
  headers?: Record<string, string>
  /** Kept by its id, as the token in `headers` changes. */
  cacheKey?: string
}

/** What the body needs to show its photos (APP-349). */
export interface NoteBodyPhotos {
  /** The photo of an id, or null when there is none to show. */
  sourceOf: (imageId: string) => NotePhotoSource | null
  /** Still loading: a line shows no "not available" yet. */
  loading: boolean
  /** A photo on its way up, shown after line `line`. */
  pending: { line: number; uri: string; width: number; height: number } | null
  onOpen: (imageId: string) => void
}

/** Wide, or as tall as a phone photo held upright, never taller. */
function photoAspect(photo: { width: number; height: number }) {
  return Math.max(photo.width / photo.height, 3 / 4)
}

function PhotoLine({
  block,
  index,
  editor,
  tokens,
  photos,
}: {
  block: Extract<NoteBlock, { kind: 'image' }>
  index: number
  editor: NoteEditor
  tokens: Tokens
  photos: NoteBodyPhotos | undefined
}) {
  const { t } = useI18n()
  const words = t.notes.photos
  const caption = plainText(block)
  const source = photos?.sourceOf(block.imageId) ?? null
  return (
    <View style={styles.photo}>
      <Pressable
        testID={`note-photo-${index}`}
        accessibilityRole="imagebutton"
        accessibilityLabel={caption || words.photo}
        accessibilityHint={words.open}
        onPress={() => photos?.onOpen(block.imageId)}
        disabled={!source}
      >
        {source ? (
          <Image
            source={{
              uri: source.uri,
              headers: source.headers,
              cacheKey: source.cacheKey,
            }}
            contentFit="cover"
            transition={150}
            style={[
              styles.photoImage,
              { aspectRatio: photoAspect(source), backgroundColor: tokens.hair },
            ]}
          />
        ) : (
          <View
            style={[
              styles.photoImage,
              styles.photoMissing,
              { backgroundColor: tokens.surface, borderColor: tokens.hair },
            ]}
          >
            {photos?.loading ? null : (
              <Text style={[styles.caption, { color: tokens.muted }]}>
                {words.unavailable}
              </Text>
            )}
          </View>
        )}
      </Pressable>
      {caption ? (
        <Text
          onPress={() => editor.start(index)}
          style={[styles.caption, { color: tokens.muted }]}
        >
          {caption}
        </Text>
      ) : null}
    </View>
  )
}

function PendingPhoto({
  pending,
  tokens,
}: {
  pending: NonNullable<NoteBodyPhotos['pending']>
  tokens: Tokens
}) {
  const { t } = useI18n()
  return (
    <View
      testID="note-photo-pending"
      accessibilityLiveRegion="polite"
      accessibilityLabel={t.notes.photos.uploading}
      style={styles.photo}
    >
      <Image
        source={{ uri: pending.uri }}
        contentFit="cover"
        style={[
          styles.photoImage,
          styles.photoPending,
          { aspectRatio: photoAspect(pending), backgroundColor: tokens.hair },
        ]}
      />
      <View style={styles.photoBusy}>
        <ActivityIndicator color={tokens.muted} />
        <Text style={[styles.caption, { color: tokens.muted }]}>
          {t.notes.photos.uploading}
        </Text>
      </View>
    </View>
  )
}

function ReadLine({
  block,
  index,
  editor,
  tokens,
  photos,
}: {
  block: NoteBlock
  index: number
  editor: NoteEditor
  tokens: Tokens
  photos: NoteBodyPhotos | undefined
}) {
  const { t } = useI18n()
  const text = plainText(block)
  const open = () => editor.start(index)
  if (block.kind === 'image')
    return (
      <PhotoLine
        block={block}
        index={index}
        editor={editor}
        tokens={tokens}
        photos={photos}
      />
    )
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
                ...(run.style.href !== null && !isImageHref(run.style.href)
                  ? { href: run.style.href }
                  : {}),
              },
              tokens,
              isImageHref(run.style.href) ? { color: tokens.muted } : null,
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
  photos,
}: {
  editor: NoteEditor
  tokens: Tokens
  placeholder: string
  photos?: NoteBodyPhotos
}) {
  const blocks = useMemo(
    () => parseNoteMarkdown(editor.markdown),
    [editor.markdown],
  )
  const { editing, input } = editor
  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing, input])

  const pending = photos?.pending ?? null
  /** The pending photo goes after this line, or last. */
  const pendingAt =
    pending && blocks.length > 0
      ? Math.min(Math.max(pending.line, 0), blocks.length - 1)
      : -1

  if (!editing)
    return (
      <View testID="note-body-read" style={styles.read}>
        {editor.markdown === '' && !pending ? (
          <Text
            testID="note-body-empty"
            onPress={() => editor.start()}
            style={[styles.line, styles.empty, { color: tokens.muted }]}
          >
            {placeholder}
          </Text>
        ) : (
          blocks.map((block, index) => (
            <View key={index}>
              <ReadLine
                block={block}
                index={index}
                editor={editor}
                tokens={tokens}
                photos={photos}
              />
              {pending && index === pendingAt ? (
                <PendingPhoto pending={pending} tokens={tokens} />
              ) : null}
            </View>
          ))
        )}
        {pending && editor.markdown === '' ? (
          <PendingPhoto pending={pending} tokens={tokens} />
        ) : null}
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
      key={editor.redraw}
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

/**
 * The bar above the keyboard (N1): heading, bold, italic, three lists, link,
 * and, given `onPhoto`, a photo from the camera or the library (I1).
 */
export function NoteFormatBar({
  editor,
  tokens,
  onPhoto,
}: {
  editor: NoteEditor
  tokens: Tokens
  onPhoto?: (source: PhotoSource) => void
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
      {onPhoto ? (
        <MenuView
          testID="note-photo-tool"
          style={styles.tool}
          actions={[
            { id: 'camera', title: t.notes.photos.take, image: 'camera' },
            { id: 'library', title: t.notes.photos.choose, image: 'photo' },
          ]}
          onPressAction={(event) => {
            const id = event.nativeEvent.event
            if (id === 'camera' || id === 'library') onPhoto(id)
          }}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={t.notes.photos.photo}
            style={styles.toolInner}
          >
            <UI_ICONS.Camera color={tokens.ink} {...icon} />
          </View>
        </MenuView>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  read: { gap: 6, minHeight: 320 },
  photo: { gap: 6, marginVertical: 4 },
  photoImage: {
    width: '100%',
    borderRadius: RADIUS.thumb,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  photoMissing: {
    aspectRatio: 4 / 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  photoPending: { opacity: 0.45 },
  photoBusy: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  caption: { ...TYPE.footnote },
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
  toolInner: {
    minHeight: 40,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolText: { ...TYPE.bodyStrong },
  toolBold: { fontWeight: '800' },
  toolItalic: { fontStyle: 'italic', fontWeight: '500' },
})
