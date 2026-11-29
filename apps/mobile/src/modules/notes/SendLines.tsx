/**
 * Choosing lines of a note and sending them to a list (APP-350, designs/notes
 * L1–L2).
 *
 * ⋯ › Select lines puts a circle before each line that can be sent; a bar
 * says how many are chosen, and Send to… opens the destinations. Those are
 * the Drop registry's own text targets (`targetsForNoteLines`), and each line
 * is written through the same commit a shared paragraph takes
 * (`useDropCommit`), so a line reaches the grocery list exactly as a Drop
 * does: its amount read off it, the list remembered for Groceries.
 *
 * The note is not touched: the lines stay where they are. Nothing syncs back.
 */
import { moduleById } from '@gather/core/modules'
import { useMutation } from 'convex/react'
import type { Href } from 'expo-router'
import { type ReactNode, useCallback } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { NativeSheet } from '../../components/NativeSheet'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { type NoteLineTarget, targetsForNoteLines } from '../../drop/dropTargets'
import { useDropCommit } from '../../drop/useDropCommit'
import type { AmbientGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { showAlert, usePrompt } from '../../observability/native-presentation'
import { reportError } from '../../observability/report'
import { MODULE_ICONS, UI_ICONS } from '../../theme/icons'
import { RADIUS, SIZE, type Tokens, TYPE, useTokens } from '../../theme/tokens'
import { moduleShown } from '../buildModules'
import { type NoteLine, noteLines } from './noteLines'

/** Where the chosen lines go: a target and one of its lists. */
export interface LineDestination {
  target: NoteLineTarget
  listId: string
  listName: string
}

export type SendResult =
  | { ok: true; sent: number; href: Href }
  | { ok: false; sent: number; error: unknown }

/**
 * Sends `texts` to `destination`, one row per line, in order. Stops at the
 * first failure: what went before it stays on the list, and the answer says
 * how many that was.
 */
export function useSendNoteLines(group: AmbientGroup) {
  const commit = useDropCommit()
  return useCallback(
    async (
      destination: LineDestination,
      texts: readonly string[],
    ): Promise<SendResult> => {
      let sent = 0
      let href: Href | null = null
      for (const text of texts) {
        try {
          const result = await commit({
            target: destination.target,
            drop: { kind: 'text', text },
            group,
            pick: { id: destination.listId },
          })
          if (result.ok !== true) {
            const why = result.ok === false ? result.problem : 'Asked for a list'
            return { ok: false, sent, error: new Error(why) }
          }
          href = result.href
          sent += 1
        } catch (error) {
          return { ok: false, sent, error }
        }
      }
      return href
        ? { ok: true, sent, href }
        : { ok: false, sent, error: new Error('Nothing to send') }
    },
    [commit, group],
  )
}

/** The note's lines with a circle before each one that can be sent (L1). */
export function NoteLineSelect({
  body,
  selected,
  onToggle,
  tokens,
}: {
  body: string
  selected: ReadonlySet<number>
  onToggle: (index: number) => void
  tokens: Tokens
}) {
  const lines = noteLines(body)
  return (
    <View testID="note-lines-select" style={styles.lines}>
      {lines.map((line) => (
        <SelectLine
          key={line.index}
          line={line}
          on={selected.has(line.index)}
          onToggle={onToggle}
          tokens={tokens}
        />
      ))}
    </View>
  )
}

function SelectLine({
  line,
  on,
  onToggle,
  tokens,
}: {
  line: NoteLine
  on: boolean
  onToggle: (index: number) => void
  tokens: Tokens
}) {
  const { block, text } = line
  const content = <LineContent line={line} tokens={tokens} />
  if (!line.selectable)
    return (
      <View style={[styles.lineRow, styles.unselectable]}>{content}</View>
    )
  const Check = UI_ICONS.Check
  return (
    <Pressable
      testID={`note-line-${line.index}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={text}
      onPress={() => onToggle(line.index)}
      style={[
        styles.lineRow,
        { backgroundColor: on ? tokens.tintOf('home').wash : 'transparent' },
        block.kind !== 'paragraph' && 'indent' in block && block.indent
          ? { paddingLeft: 8 + block.indent.length * 8 }
          : null,
      ]}
    >
      <View
        style={[
          styles.ring,
          {
            borderColor: on ? tokens.accent : tokens.muted,
            backgroundColor: on ? tokens.accent : 'transparent',
          },
        ]}
      >
        {on ? (
          <Check size={12} color={tokens.onAccent} strokeWidth={3.4} />
        ) : null}
      </View>
      {content}
    </Pressable>
  )
}

/** A line as it reads, with its list mark: no Markdown, nothing to tap inside. */
function LineContent({ line, tokens }: { line: NoteLine; tokens: Tokens }) {
  const { block, text } = line
  if (block.kind === 'heading')
    return (
      <Text style={[styles.heading, { color: tokens.ink }]}>{text}</Text>
    )
  if (block.kind === 'paragraph')
    return (
      <Text style={[styles.text, { color: tokens.ink }]}>{text || ' '}</Text>
    )
  if (block.kind === 'check') {
    const Check = UI_ICONS.Check
    return (
      <View style={styles.listLine}>
        <View
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={[
            styles.box,
            {
              borderColor: block.checked ? tokens.accent : tokens.muted,
              backgroundColor: block.checked ? tokens.accent : 'transparent',
            },
          ]}
        >
          {block.checked ? (
            <Check size={11} color={tokens.onAccent} strokeWidth={3.6} />
          ) : null}
        </View>
        <Text
          style={[
            styles.text,
            block.checked
              ? { color: tokens.muted, textDecorationLine: 'line-through' }
              : { color: tokens.ink },
          ]}
        >
          {text || ' '}
        </Text>
      </View>
    )
  }
  // A photo reads as it does in the editor: the marker and its caption.
  if (block.kind === 'image')
    return (
      <Text style={[styles.text, { color: tokens.muted }]}>
        {text ? `📷 ${text}` : '📷'}
      </Text>
    )
  return (
    <View style={styles.listLine}>
      <Text
        importantForAccessibility="no"
        accessibilityElementsHidden
        style={[styles.text, styles.marker, { color: tokens.muted }]}
      >
        {block.kind === 'number' ? `${block.number}${block.delim}` : '•'}
      </Text>
      <Text style={[styles.text, { color: tokens.ink }]}>{text || ' '}</Text>
    </View>
  )
}

/** "3 lines selected · Send to…", floating over the bottom of the note. */
export function NoteLineBar({
  count,
  onSend,
  tokens,
}: {
  count: number
  onSend: () => void
  tokens: Tokens
}) {
  const { t } = useI18n()
  const words = t.notes.lines
  const insets = useSafeAreaInsets()
  return (
    <View
      testID="note-lines-bar"
      style={[
        styles.bar,
        {
          bottom: insets.bottom + 12,
          backgroundColor: tokens.surface,
          borderColor: tokens.hair,
        },
      ]}
    >
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.barCount, { color: tokens.ink }]}
      >
        {count === 1
          ? words.selectedOne
          : fmt(words.selected, { count: String(count) })}
      </Text>
      <Pressable
        testID="note-lines-send"
        accessibilityRole="button"
        accessibilityState={{ disabled: count === 0 }}
        disabled={count === 0}
        onPress={onSend}
        style={({ pressed }) => [
          styles.barButton,
          { backgroundColor: tokens.accent },
          count === 0 && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.barButtonText, { color: tokens.onAccent }]}>
          {words.sendTo}
        </Text>
      </Pressable>
    </View>
  )
}

interface ListRow {
  id: string
  name: string
  open?: number
}

/**
 * Send to… (L2): the Drop targets, each with the lists it writes into.
 * Groceries lists its grocery lists; Tasks its other lists, and New task
 * list… to make one. A list Gather can only read is not offered.
 */
export function SendLinesSheet({
  group,
  count,
  busy,
  onPick,
  onClose,
}: {
  group: AmbientGroup
  count: number
  busy: string | null
  onPick: (destination: LineDestination) => void
  onClose: () => void
}) {
  const tokens = useTokens()
  const { height } = useWindowDimensions()
  const { t } = useI18n()
  const words = t.notes.lines
  const prompt = usePrompt()
  const groupSlug = group.slug
  const lists = useQuery(api.taskLists.list, { groupSlug })
  const counts = useQuery(api.tasks.openCounts, { groupSlug })
  const createList = useMutation(api.taskLists.create)
  const targets = targetsForNoteLines(moduleShown)

  const open = new Map(counts?.map((each) => [each.listId, each.open]))
  function rowsFor(target: NoteLineTarget): ListRow[] {
    const grocery = target.id === 'grocery-line'
    return (lists ?? [])
      .filter((list) => list.writable && list.grocery === grocery)
      .map((list) => ({ id: list._id, name: list.name, open: open.get(list._id) }))
  }

  function newList(target: NoteLineTarget) {
    prompt(
      words.newListTitle,
      undefined,
      [
        { text: words.newListCancel, style: 'cancel' },
        {
          text: words.newListCreate,
          onPress: (value?: string) => {
            const name = value?.trim()
            if (!name) return
            void createList({
              groupSlug,
              name,
              provider: 'local',
              keepGroceryList: true,
            }).then(
              (id) => onPick({ target, listId: id, listName: name }),
              (error: unknown) => {
                reportError(error)
                showAlert(words.failed)
              },
            )
          },
        },
      ],
      'plain-text',
    )
  }

  return (
    <NativeSheet
      title={
        count === 1 ? words.sendOne : fmt(words.send, { count: String(count) })
      }
      subtitle={words.stay}
      onClose={onClose}
    >
      {lists === undefined ? (
        <ActivityIndicator color={tokens.muted} style={styles.loading} />
      ) : (
        <ScrollView
          style={{ maxHeight: height * 0.6 }}
          contentContainerStyle={styles.groups}
        >
          {targets.map((target) => {
            const rows = rowsFor(target)
            const tasks = target.id === 'task-new'
            if (rows.length === 0 && !tasks) return null
            const tint = tokens.tintOf(moduleById(target.module)?.group ?? 'home')
            const Icon = MODULE_ICONS[target.icon]
            return (
              <View key={target.id} style={styles.group}>
                <Text
                  accessibilityRole="header"
                  style={[styles.groupHead, { color: tokens.muted }]}
                >
                  {tasks ? words.tasks : words.groceries}
                </Text>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: tokens.ground, borderColor: tokens.hair },
                  ]}
                >
                  {rows.map((row, index) => (
                    <SheetRow
                      key={row.id}
                      testID={`note-lines-to-${row.id}`}
                      label={row.name}
                      detail={
                        tasks && row.open !== undefined
                          ? fmt(words.open, { count: String(row.open) })
                          : undefined
                      }
                      first={index === 0}
                      busy={busy === row.id}
                      disabled={busy !== null}
                      tokens={tokens}
                      tile={tint.fill}
                      onPress={() =>
                        onPick({ target, listId: row.id, listName: row.name })
                      }
                    >
                      <Icon size={18} color={tint.on} strokeWidth={1.9} />
                    </SheetRow>
                  ))}
                  {tasks ? (
                    <SheetRow
                      testID="note-lines-new-list"
                      label={words.newList}
                      first={rows.length === 0}
                      busy={false}
                      disabled={busy !== null}
                      tokens={tokens}
                      tile={tokens.surface2}
                      onPress={() => newList(target)}
                    >
                      <UI_ICONS.Plus size={18} color={tokens.ink} strokeWidth={2} />
                    </SheetRow>
                  ) : null}
                </View>
              </View>
            )
          })}
        </ScrollView>
      )}
    </NativeSheet>
  )
}

function SheetRow({
  testID,
  label,
  detail,
  first,
  busy,
  disabled,
  tile,
  tokens,
  onPress,
  children,
}: {
  testID: string
  label: string
  detail?: string
  first: boolean
  busy: boolean
  disabled: boolean
  tile: string
  tokens: Tokens
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.sheetRow,
        !first && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tokens.hair,
        },
        pressed && styles.pressed,
      ]}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[styles.tile, { backgroundColor: tile }]}
      >
        {children}
      </View>
      <View style={styles.sheetRowText}>
        <Text style={[styles.label, { color: tokens.ink }]}>{label}</Text>
        {detail ? (
          <Text style={[styles.detail, { color: tokens.muted }]}>{detail}</Text>
        ) : null}
      </View>
      {busy ? <ActivityIndicator color={tokens.muted} /> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  lines: { gap: 4, paddingBottom: 96 },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 10,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minHeight: SIZE.hitMin - 12,
  },
  unselectable: { paddingLeft: 40 },
  ring: {
    marginTop: 1,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listLine: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  box: {
    marginTop: 2,
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marker: { flex: 0, minWidth: 14 },
  text: { ...TYPE.body, lineHeight: 24, flex: 1 },
  heading: { ...TYPE.title3, fontWeight: '700', marginTop: 8, flex: 1 },
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 18,
    paddingRight: 8,
    borderRadius: RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  barCount: { ...TYPE.subhead, fontWeight: '600', flex: 1 },
  barButton: {
    minHeight: SIZE.hitMin,
    paddingHorizontal: 18,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barButtonText: { ...TYPE.bodyStrong },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
  loading: { paddingVertical: 24 },
  groups: { gap: 16, paddingBottom: 16 },
  group: { gap: 6 },
  groupHead: { ...TYPE.footnote, fontWeight: '600', paddingHorizontal: 4 },
  card: {
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tile: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetRowText: { flex: 1, gap: 1 },
  label: { ...TYPE.body },
  detail: { ...TYPE.footnote },
})
