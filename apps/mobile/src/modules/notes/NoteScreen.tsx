/**
 * One note, which opens straight into its body.
 *
 * There is no view mode and no edit mode. A note in a household app is opened
 * to change it about as often as it is opened to read it, and a screen that
 * needs an Edit button first has decided otherwise on the reader's behalf.
 * Typing writes; leaving is done.
 *
 * The body is Markdown, shown formatted and edited with the bar above the
 * keyboard (APP-345, `NoteBody`); this screen saves it as text, as before.
 * A photo is a line of it (APP-349, `NotePhotos`).
 */
import { useAuth } from '@clerk/expo'
import { MenuView } from '@expo/ui/community/menu'
import {
  isNoteTooLong,
  NOTE_MAX_CHARS,
  noteLength,
} from '@gather/core/notes'
import { noteRefusalSentence } from '@gather/core/refusals'
import { type Href, Stack, usePathname, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { reportError } from '../../observability/report'
import { useRecordRecent } from '../../search/recentRecordsStore'
import { UI_ICONS } from '../../theme/icons'
import { TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { draftKey } from '../../ui/composer-drafts'
import { useUndoToast } from '../../ui/undo-toast'
import { useDebouncedText } from '../../ui/use-debounced-text'
import {
  announceHeld,
  forgetHeldField,
  type HeldNote,
  heldSession,
  holdsText,
  onHeld,
  readHeld,
  writeHeld,
} from './heldText'
import { NoteBody, NoteFormatBar, useNoteEditor } from './NoteBody'
import { NoteConflictSheet } from './NoteConflictSheet'
import { useNotePhotos } from './NotePhotos'
import {
  isOwnSave,
  type NoteBase,
  nextBase,
  overlaps,
  rememberOwnSave,
  type TheirNote,
} from './noteConflict'
import { hasSelectableLines, selectedTexts } from './noteLines'
import { announceDeleted } from './notesActions'
import { type NoteText, noteWhen, preview, unsavedText } from './noteText'
import {
  type LineDestination,
  NoteLineBar,
  NoteLineSelect,
  SendLinesSheet,
  useSendNoteLines,
} from './SendLines'
import { useNote, useNoteActions } from './store'

/** From here on the note says how full it is. */
const COUNT_FROM = NOTE_MAX_CHARS * 0.95

const FIELDS = ['title', 'body'] as const

export function Note({ noteId }: { noteId: string }) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const router = useRouter()
  const actions = useNoteActions()
  const note = useNote(noteId)

  useRecordRecent(
    note
      ? {
          id: note.id,
          type: 'note',
          title: note.title,
          detail: preview(note.body),
        }
      : null,
  )

  // A note is the longest thing anybody types in this app, so it is the one
  // that would cost the most in per-keystroke writes — see `useDebouncedText`.
  const title = useDebouncedText(note?.title ?? '', (next) =>
    save('title', next),
  )
  const body = useDebouncedText(note?.body ?? '', (next) => save('body', next))
  const editor = useNoteEditor(
    body.draft,
    (next) => {
      setRefused(null)
      body.change(next)
    },
    body.flush,
  )
  const photos = useNotePhotos(noteId, editor)

  // Text the note has no room for (APP-805), or whose save failed (APP-829):
  // on screen, not saved. It goes with the next edit that makes it fit, and is
  // kept on this phone until then, past leaving and past a quit (`heldText`).
  const held = useRef<Partial<NoteText>>({})
  /** The saved texts each held field was written over: the note's and the sent. */
  const heldOver = useRef<Partial<Record<keyof NoteText, string[]>>>({})
  /** Kept text put back on opening, with what it may go back over. */
  const restored = useRef<HeldNote>({})
  /** Sent and not yet answered: kept if the screen closes before it lands. */
  const inFlight = useRef<HeldNote>({})
  /** Kept text not put back, because its field changed since. */
  const clash = useRef<HeldNote>({})
  /** Held text the server refused, with why: kept with it (APP-970). */
  const refusal = useRef<
    Partial<Record<keyof NoteText, { text: string; sentence: string }>>
  >({})
  const [clashed, setClashed] = useState<HeldNote>({})
  /** Sent, and not yet in `note`: the next save is compared with it too. */
  const sent = useRef<Partial<NoteText>>({})
  const seen = useRef(note)
  if (seen.current !== note) {
    if (
      seen.current?.title !== note?.title ||
      seen.current?.body !== note?.body
    )
      sent.current = {}
    seen.current = note
  }
  const mounted = useRef(false)
  /** The note loaded and its kept text was read: leaving may write it back. */
  const ready = useRef(false)
  const [refused, setRefused] = useState<string | null>(null)
  /** The text a late refusal's sentence is about: saved, the sentence goes. */
  const refusedFor = useRef<Partial<NoteText>>({})
  /** The saved version this screen's text is typed on (APP-347). */
  const baseRef = useRef<NoteBase | null>(null)
  /** Another Member's save this screen's text met, until the person chooses. */
  const conflictRef = useRef<{ from: NoteBase; theirs: TheirNote } | null>(null)
  const [conflict, setConflict] = useState(conflictRef.current)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [copying, setCopying] = useState(false)
  /** Saves sent and not yet answered. */
  const saving = useRef(0)
  const [status, setStatus] = useState<'saving' | 'saved' | null>(null)
  const pathname = usePathname()

  const { userId } = useAuth()
  const { group } = useGroup()

  // Select lines (APP-350): a selection by line index, and the sheet that
  // sends them. The note itself is never changed by it.
  const [selecting, setSelecting] = useState(false)
  // The body as it was when selecting began: an edit arriving from someone
  // else must not shift which lines the indices point at.
  const [frozen, setFrozen] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set())
  const [sendOpen, setSendOpen] = useState(false)
  const [sendingTo, setSendingTo] = useState<string | null>(null)
  const sendLines = useSendNoteLines(group)
  const linesToast = useUndoToast()
  function stopSelecting() {
    setSelecting(false)
    setChosen(new Set())
    setSendOpen(false)
  }
  function toggleLine(index: number) {
    haptics.selectionChanged()
    setChosen((was) => {
      const next = new Set(was)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }
  async function sendTo(destination: LineDestination) {
    if (sendingTo) return
    const texts = selectedTexts(frozen, chosen)
    if (texts.length === 0) return
    setSendingTo(destination.listId)
    const result = await sendLines(destination, texts)
    if (!mounted.current) return
    setSendingTo(null)
    const words = t.notes.lines
    if (result.sent > 0) {
      const href = result.ok
        ? result.href
        : destination.target.route({ id: destination.listId })
      linesToast.show({
        message: fmt(words.sent, {
          count: String(result.sent),
          list: destination.listName,
        }),
        undo: { label: words.view, onPress: () => router.push(href) },
      })
    }
    if (result.ok) {
      haptics.itemSaved()
      stopSelecting()
      return
    }
    haptics.actionFailed()
    reportError(result.error)
    if (result.sent > 0) stopSelecting()
    showAlert(
      result.sent > 0
        ? fmt(words.partly, {
            sent: String(result.sent),
            count: String(texts.length),
          })
        : words.failed,
    )
  }
  const key = draftKey(userId, group._id, `notes:${noteId}`)
  /** After a sign-out, what this screen still writes is dropped. */
  const session = useRef(heldSession())

  function heldNote(): HeldNote {
    const out: HeldNote = { ...clash.current, ...inFlight.current }
    for (const field of FIELDS) {
      const text = held.current[field]
      if (text === undefined) continue
      out[field] = { text, over: heldOver.current[field] ?? [] }
      // Refused as it is now: the sentence goes with it. Changed since, not.
      const why = refusal.current[field]
      if (why?.text === text) out[field].refused = why.sentence
    }
    return out
  }
  function keepHeld() {
    writeHeld(key, heldNote(), session.current)
  }
  /** `patch` is unsaved; `saved` and `base` are what it was written over. */
  function holdText(
    patch: Partial<NoteText>,
    saved: NoteText,
    base: NoteText,
    { merge = false, write = true } = {},
  ) {
    const next = merge ? { ...patch, ...held.current } : patch
    const over: Partial<Record<keyof NoteText, string[]>> = {}
    for (const field of FIELDS) {
      if (next[field] === undefined) continue
      const text = next[field]
      const was =
        held.current[field] === text ? (heldOver.current[field] ?? []) : []
      // Put back on opening and held again: it still goes over what it did.
      const kept =
        restored.current[field]?.text === text
          ? restored.current[field].over
          : []
      over[field] = [
        ...new Set([...was, ...kept, saved[field], base[field]]),
      ]
    }
    held.current = next
    heldOver.current = over
    if (write) keepHeld()
  }

  function save(field: keyof NoteText, next: string) {
    if (!note) return
    const base = { title: note.title, body: note.body }
    const saved = { ...base, ...sent.current }
    const patch = unsavedText(saved, { ...held.current, [field]: next })
    // A conflict waits for the person's choice: nothing is sent meanwhile, and
    // the text is kept as typed over the version it started from.
    const open = conflictRef.current
    if (open) {
      if (Object.keys(patch).length > 0) holdText(patch, open.from, open.from)
      return false
    }
    if (Object.keys(patch).length > 0 && isNoteTooLong({ ...saved, ...patch })) {
      holdText(patch, saved, base)
      return false
    }
    const wasHeld = Object.keys(held.current).length > 0
    held.current = {}
    heldOver.current = {}
    // Nothing unsaved: what this phone kept goes.
    if (Object.keys(patch).length === 0) return keepHeld()
    // With a save on its way, it goes when that lands: a close or a quit
    // before then still has it.
    for (const each of FIELDS) {
      const text = patch[each]
      if (text === undefined) continue
      const kept =
        restored.current[each]?.text === text ? restored.current[each].over : []
      inFlight.current = {
        ...inFlight.current,
        [each]: { text, over: [...new Set([...kept, saved[each], base[each]])] },
      }
    }
    if (wasHeld) keepHeld()
    sent.current = { ...sent.current, ...patch }
    // The held text of the other field went along: it is no longer unsaved.
    if (patch.title !== undefined) title.settle(patch.title)
    if (patch.body !== undefined) body.settle(patch.body)
    send(note.id, patch, saved, base)
  }

  /** Sends `patch`, written over `saved` (and `base`), from the screen's base. */
  function send(
    id: string,
    patch: Partial<NoteText>,
    saved: NoteText,
    base: NoteText,
  ) {
    const from = baseRef.current ?? { ...base, updatedAt: 0 }
    saving.current += 1
    setStatus('saving')
    const settled = () => {
      saving.current -= 1
      return saving.current === 0
    }
    actions.editNote(id, patch, from.updatedAt).then(
      (result) => {
        if (result?.status === 'conflict') {
          const done = settled()
          const theirs = result.note
          // This screen's own save may have landed since this one was sent.
          const now = baseRef.current
          const typedOn = now && now.updatedAt > from.updatedAt ? now : from
          // They changed the other field only, or it is this phone's own
          // save: sent again from that version.
          if (
            isOwnSave(id, theirs) ||
            !overlaps(patch, typedOn, theirs)
          ) {
            // A field sent again since has newer text on its way: this older
            // text is not sent after it (APP-996 review).
            const latest: Partial<NoteText> = {}
            for (const each of FIELDS)
              if (
                patch[each] !== undefined &&
                inFlight.current[each]?.text === patch[each]
              )
                latest[each] = patch[each]
            if (Object.keys(latest).length === 0) {
              if (done && mounted.current) setStatus('saved')
              return
            }
            baseRef.current = {
              title: theirs.title,
              body: theirs.body,
              updatedAt: theirs.updatedAt,
            }
            send(id, latest, saved, base)
            return
          }
          conflicted(patch, saved, base, from, theirs)
          return
        }
        if (settled() && mounted.current) setStatus('saved')
        if (result)
          rememberOwnSave(id, result.updatedAt, { ...saved, ...patch })
        if (result && result.updatedAt >= (baseRef.current?.updatedAt ?? 0))
          baseRef.current = { ...saved, ...patch, updatedAt: result.updatedAt }
        landed(patch)
        if (mounted.current) {
          cleared(patch)
          if (holdsText(key)) keepHeld()
        } else
          for (const each of FIELDS) {
            const text = patch[each]
            if (text !== undefined)
              forgetHeldField(key, each, text, session.current)
          }
      },
      (error: unknown) => {
      if (settled() && mounted.current) setStatus(null)
      landed(patch)
      sent.current = {}
      const sentence = noteRefusalSentence(error, t.notes.refusals)
      // Refused, the sentence is kept with the text, past a quit (APP-970).
      // Failed without one, it is sent again on the next open.
      for (const each of FIELDS) {
        const text = patch[each]
        if (text === undefined) continue
        if (sentence === null) delete refusal.current[each]
        else refusal.current[each] = { text, sentence }
      }
      // Refused or failed, the text stays: on screen to send again on leaving,
      // and on this phone for the next open (APP-829).
      // Closed since: `announceHeld` writes it, into what a reopened screen
      // may have kept meanwhile, rather than this screen's copy over it.
      holdText(toHold(patch), saved, base, {
        write: mounted.current,
      })
      if (!mounted.current)
        announceHeld(key, heldNote(), sentence, session.current)
      else {
        if (patch.title !== undefined) title.hold(patch.title)
        if (patch.body !== undefined) body.hold(patch.body)
        refusedFor.current = {}
        setRefused(sentence ?? t.notes.notSaved)
      }
      if (sentence === null) reportError(error)
      },
    )
  }

  /**
   * Another Member saved over the version `patch` was typed on (APP-347):
   * nothing was written. The text stays, held as any unsaved text is, and the
   * person chooses in the sheet; a screen closed since shows it on reopening.
   */
  function conflicted(
    patch: Partial<NoteText>,
    saved: NoteText,
    base: NoteText,
    from: NoteBase,
    theirs: TheirNote,
  ) {
    landed(patch)
    sent.current = {}
    holdText(toHold(patch), saved, base, { write: mounted.current })
    if (!mounted.current) {
      announceHeld(
        key,
        heldNote(),
        t.notes.conflict.changedSince,
        session.current,
      )
      return
    }
    if (patch.title !== undefined) title.hold(patch.title)
    if (patch.body !== undefined) body.hold(patch.body)
    const open = { from, theirs }
    conflictRef.current = open
    setConflict(open)
    setSheetOpen(true)
    setStatus(null)
    haptics.actionFailed()
  }

  function resolved(theirs: TheirNote) {
    baseRef.current = {
      title: theirs.title,
      body: theirs.body,
      updatedAt: theirs.updatedAt,
    }
    conflictRef.current = null
    setConflict(null)
    setSheetOpen(false)
  }
  /** Saves this screen's text over their version. */
  function keepMine() {
    const open = conflictRef.current
    if (!open) return
    resolved(open.theirs)
    save('title', drafts.current.title)
    save('body', drafts.current.body)
  }
  /**
   * Drops this screen's unsaved text in the fields they changed; the note shows
   * their version there. A field they left alone keeps this screen's text, and
   * it is saved over their version (APP-997). `everything` drops both.
   */
  function keepTheirs({ everything = false } = {}) {
    const open = conflictRef.current
    if (!open) return
    resolved(open.theirs)
    const mine = drafts.current
    held.current = {}
    heldOver.current = {}
    const kept: (keyof NoteText)[] = []
    for (const field of FIELDS) {
      if (everything || open.theirs[field] !== open.from[field])
        (field === 'title' ? title : body).discard()
      else kept.push(field)
    }
    keepHeld()
    for (const field of kept) save(field, mine[field])
  }
  /** This screen's text becomes a note of its own; this one keeps theirs. */
  function copyMine() {
    if (!conflictRef.current) return
    setCopying(true)
    actions.copyNote(drafts.current).then(
      (id) => {
        setCopying(false)
        keepTheirs({ everything: true })
        router.replace(pathname.replace(/[^/]+$/, id) as Href)
      },
      (error: unknown) => {
        setCopying(false)
        reportError(error)
        showAlert(t.notes.conflict.copyFailed)
      },
    )
  }

  /**
   * What to hold once `patch` was refused or failed. Answers come in the order
   * sent, so `patch` is newer than what an earlier answer held; but text held
   * as the field shows it was typed since, and stays (APP-998).
   */
  function toHold(patch: Partial<NoteText>): Partial<NoteText> {
    const latest = { ...held.current, ...patch }
    for (const field of FIELDS)
      if (
        held.current[field] !== undefined &&
        held.current[field] === drafts.current[field]
      )
        latest[field] = held.current[field]
    return latest
  }

  /** `patch` was answered: no longer in flight, unless sent again since. */
  function landed(patch: Partial<NoteText>) {
    const rest = { ...inFlight.current }
    for (const each of FIELDS) {
      if (patch[each] !== undefined && rest[each]?.text === patch[each])
        delete rest[each]
      // Answered anew: an older refusal of it no longer says why.
      if (refusal.current[each]?.text === patch[each])
        delete refusal.current[each]
    }
    inFlight.current = rest
  }

  /** `patch` was saved: a late refusal of that text no longer holds (APP-969). */
  function cleared(patch: Partial<NoteText>) {
    const about = refusedFor.current
    if (Object.keys(about).length === 0) return
    const rest = { ...about }
    for (const each of FIELDS)
      if (patch[each] !== undefined && rest[each] === patch[each])
        delete rest[each]
    refusedFor.current = rest
    if (Object.keys(rest).length === 0) setRefused(null)
  }

  const keep = useRef(keepHeld)
  keep.current = keepHeld
  // Declared after the two fields, so their last save has run when it cleans up.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // Left before the note loaded: what is kept was never read, so stays.
      if (ready.current) keep.current()
    }
  }, [])
  const loaded = note != null
  const latestNote = useRef(note)
  latestNote.current = note
  const drafts = useRef({ title: title.draft, body: body.draft })
  drafts.current = { title: title.draft, body: body.draft }
  if (note && !conflictRef.current)
    baseRef.current = nextBase(
      baseRef.current,
      { title: note.title, body: note.body, updatedAt: note.updatedAt },
      drafts.current,
    )
  const { change: changeTitle } = title
  const { change: changeBody } = body
  const { keepRefused: keepRefusedTitle } = title
  const { keepRefused: keepRefusedBody } = body

  /** Puts kept text back where its field is as it was left; the rest clashes. */
  const restore = useRef(
    (_kept: HeldNote, _sentence: string | null, _opening = false) => {},
  )
  restore.current = (kept, sentence, opening = false) => {
    const now = latestNote.current
    if (!now) return
    const clashes: HeldNote = {}
    let why: string | undefined
    for (const field of FIELDS) {
      const each = kept[field]
      // Saved already, or on screen already: nothing to put back or offer.
      if (!each || each.text === now[field] || drafts.current[field] === each.text)
        continue
      // A field someone else has changed since stays theirs, and so does one
      // typed in on this screen; the kept text is offered instead. On opening
      // nothing was typed: the field may not show the note yet.
      const untouched = opening || drafts.current[field] === now[field]
      if (untouched && each.over.includes(now[field])) {
        restored.current = { ...restored.current, [field]: each }
        // Held from now, not from the typing pause: a save of the other field
        // in that pause takes it along, or keeps it on the phone (APP-968).
        held.current = { ...held.current, [field]: each.text }
        heldOver.current = { ...heldOver.current, [field]: each.over }
        // Refused by the server: shown with why, and not sent again until
        // changed, since it would be refused again (APP-970).
        if (each.refused !== undefined) {
          refusal.current[field] = { text: each.text, sentence: each.refused }
          ;(field === 'title' ? keepRefusedTitle : keepRefusedBody)(each.text)
          why ??= each.refused
        } else (field === 'title' ? changeTitle : changeBody)(each.text)
      } else clashes[field] = each
    }
    if (Object.keys(clashes).length > 0) {
      clash.current = { ...clash.current, ...clashes }
      setClashed(clash.current)
    }
    const shown = sentence ?? why
    if (shown) {
      const about: Partial<NoteText> = {}
      for (const field of FIELDS) {
        const each = kept[field]
        if (each && each.text !== now[field]) about[field] = each.text
      }
      refusedFor.current = about
      setRefused(shown)
    }
  }
  useEffect(() => {
    if (!loaded) return
    ready.current = true
    const kept = readHeld(key)
    if (kept) restore.current(kept, null, true)
    return onHeld(key, (each, sentence) => restore.current(each, sentence))
  }, [loaded, key])

  function putBack() {
    const kept = clash.current
    clash.current = {}
    setClashed({})
    setRefused(null)
    // Typed back in: it saves, or is held again, as any edit is.
    restored.current = { ...restored.current, ...kept }
    if (kept.title) changeTitle(kept.title.text)
    if (kept.body) changeBody(kept.body.text)
  }
  function discardKept() {
    clash.current = {}
    setClashed({})
    keepHeld()
  }

  if (!note) return <View style={{ flex: 1, backgroundColor: tokens.ground }} />

  const text = { title: title.draft, body: body.draft }
  const length = noteLength(text)
  const problem =
    isNoteTooLong(text) && Object.keys(unsavedText(note, text)).length > 0
      ? t.notes.refusals['notes:too-long']
      : refused

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: selecting ? t.notes.lines.select : '',
          headerRight: () =>
            selecting ? (
              <Pressable
                testID="note-lines-done"
                accessibilityRole="button"
                onPress={stopSelecting}
                hitSlop={8}
                style={styles.headerButton}
              >
                <Text style={[styles.done, { color: tokens.accentText }]}>
                  {t.notes.lines.done}
                </Text>
              </Pressable>
            ) : editor.editing ? (
              <Pressable
                testID="note-done"
                accessibilityRole="button"
                onPress={editor.done}
                hitSlop={8}
                style={styles.headerButton}
              >
                <Text style={[styles.done, { color: tokens.accentText }]}>
                  {t.notes.format.done}
                </Text>
              </Pressable>
            ) : (
            <MenuView
              testID="note-menu"
              actions={[
                {
                  id: 'pin',
                  title: note.pinned ? t.notes.unpin : t.notes.pin,
                  image: 'pin',
                },
                ...(hasSelectableLines(body.draft)
                  ? [
                      {
                        id: 'select',
                        title: t.notes.lines.select,
                        image: 'checkmark.circle' as const,
                      },
                    ]
                  : []),
                {
                  id: 'delete',
                  title: t.notes.delete,
                  image: 'trash',
                  attributes: { destructive: true },
                },
              ]}
              onPressAction={(event) => {
                const action = event.nativeEvent.event
                if (action === 'pin') {
                  actions.togglePin(note)
                  haptics.selectionChanged()
                }
                if (action === 'select') {
                  setChosen(new Set())
                  setFrozen(body.draft)
                  setSelecting(true)
                }
                if (action === 'delete') {
                  // To Recently deleted (APP-346): the list says so, with Undo.
                  actions.deleteNote(note.id).catch((error: unknown) =>
                    reportError(error),
                  )
                  announceDeleted(note)
                  router.back()
                }
              }}
            >
              <View style={styles.headerButton}>
                <UI_ICONS.Ellipsis
                  size={22}
                  color={tokens.ink}
                  strokeWidth={2.2}
                />
              </View>
            </MenuView>
            ),
        }}
      />
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: tokens.ground }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <TextInput
            testID="note-title"
            value={title.draft}
            onChangeText={(next) => {
              setRefused(null)
              title.change(next)
            }}
            onBlur={title.flush}
            editable={!selecting}
            placeholder={t.notes.titlePlaceholder}
            placeholderTextColor={tokens.muted}
            multiline
            accessibilityLabel={t.notes.titlePlaceholder}
            style={[styles.title, { color: tokens.ink }]}
          />

          <View style={styles.meta}>
            {note.pinned ? (
              <UI_ICONS.Pin
                size={13}
                color={tokens.muted}
                strokeWidth={2.2}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            ) : null}
            <Text style={[styles.metaText, { color: tokens.muted }]}>
              {note.updatedByMe || note.updatedByName === null
                ? fmt(note.updatedByMe ? t.notes.editedByYou : t.notes.edited, {
                    when: noteWhen(
                      note.updatedAt,
                      locale,
                      t.notes.today,
                      group.timeZone,
                    ),
                  })
                : fmt(t.notes.editedBy, {
                    when: noteWhen(
                      note.updatedAt,
                      locale,
                      t.notes.today,
                      group.timeZone,
                    ),
                    name: note.updatedByName,
                  })}
            </Text>
            {conflict ? (
              <Pressable
                testID="note-save-status"
                accessibilityRole="button"
                accessibilityLiveRegion="polite"
                onPress={() => setSheetOpen(true)}
                hitSlop={8}
              >
                <Text style={[styles.metaText, { color: tokens.danger }]}>
                  {`· ${t.notes.conflicted}`}
                </Text>
              </Pressable>
            ) : status ? (
              <Text
                testID="note-save-status"
                accessibilityLiveRegion="polite"
                style={[styles.metaText, { color: tokens.muted }]}
              >
                {`· ${status === 'saving' ? t.notes.saving : t.notes.saved}`}
              </Text>
            ) : null}
          </View>

          {selecting ? (
            <NoteLineSelect
              body={frozen}
              selected={chosen}
              onToggle={toggleLine}
              tokens={tokens}
            />
          ) : (
            <NoteBody
              editor={editor}
              tokens={tokens}
              placeholder={t.notes.bodyPlaceholder}
              photos={photos.photos}
            />
          )}
        </ScrollView>

        {clashed.title || clashed.body ? (
          <View
            style={[
              styles.room,
              { backgroundColor: tokens.surface, borderTopColor: tokens.hair },
            ]}
          >
            <Text
              testID="note-clash"
              accessibilityLiveRegion="polite"
              style={[styles.roomText, { color: tokens.ink }]}
            >
              {t.notes.keptNotPutBack}
            </Text>
            <View style={styles.clashActions}>
              <Pressable
                testID="note-put-back"
                accessibilityRole="button"
                onPress={putBack}
                style={styles.clashAction}
              >
                <Text style={[styles.clashActionText, { color: tokens.accent }]}>
                  {t.notes.putBack}
                </Text>
              </Pressable>
              <Pressable
                testID="note-discard-kept"
                accessibilityRole="button"
                onPress={discardKept}
                style={styles.clashAction}
              >
                <Text style={[styles.clashActionText, { color: tokens.danger }]}>
                  {t.notes.discardKept}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {problem || length >= COUNT_FROM ? (
          <View
            style={[
              styles.room,
              { backgroundColor: tokens.surface, borderTopColor: tokens.hair },
            ]}
          >
            {problem ? (
              <Text
                testID="note-problem"
                accessibilityLiveRegion="polite"
                style={[styles.roomText, { color: tokens.danger }]}
              >
                {problem}
              </Text>
            ) : null}
            <Text
              testID="note-length"
              style={[
                styles.roomText,
                TABULAR,
                { color: problem ? tokens.danger : tokens.muted },
              ]}
            >
              {fmt(t.notes.length, {
                count: length.toLocaleString(locale),
                max: NOTE_MAX_CHARS.toLocaleString(locale),
              })}
            </Text>
          </View>
        ) : null}

        {editor.editing ? (
          <View
            style={[
              styles.toolbar,
              { backgroundColor: tokens.surface, borderTopColor: tokens.hair },
            ]}
          >
            <NoteFormatBar
              editor={editor}
              tokens={tokens}
              onPhoto={(source) => void photos.add(source)}
            />
          </View>
        ) : null}
        {selecting ? (
          <NoteLineBar
            count={selectedTexts(frozen, chosen).length}
            onSend={() => setSendOpen(true)}
            tokens={tokens}
          />
        ) : null}
        {linesToast.toast}
      </KeyboardAvoidingView>

      {selecting && sendOpen ? (
        <SendLinesSheet
          group={group}
          count={selectedTexts(frozen, chosen).length}
          busy={sendingTo}
          onPick={(destination) => void sendTo(destination)}
          onClose={() => setSendOpen(false)}
        />
      ) : null}

      {photos.viewer}

      {conflict && sheetOpen ? (
        <NoteConflictSheet
          mine={text}
          theirs={conflict.theirs}
          busy={copying}
          onKeepMine={keepMine}
          onKeepTheirs={() => keepTheirs()}
          onCopyMine={copyMine}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 10,
  },
  headerButton: { paddingHorizontal: 6, paddingVertical: 6 },
  title: {
    ...TYPE.title2,
    letterSpacing: -0.6,
    padding: 0,
    marginTop: 6,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  metaText: { ...TYPE.footnote },
  room: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  roomText: { ...TYPE.footnote },
  clashActions: { flexDirection: 'row', gap: 16 },
  clashAction: { minHeight: 44, justifyContent: 'center' },
  clashActionText: { ...TYPE.footnoteStrong },
  toolbar: {
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  done: { ...TYPE.bodyStrong },
})
