/**
 * Recently deleted (APP-346, artboards D2 and D3): the Group's deleted notes,
 * most recently deleted first. Each row says who deleted it and how many days
 * it has left, in the danger colour under three. Its ⋯ asks Restore or Delete
 * for good; "Empty" in the header deletes them all, after a confirmation.
 *
 * The list is the Group's: every Member sees it and can restore. A deleted
 * note is not opened from here; restoring it is how to read it again.
 */
import { NOTE_FEW_DAYS_LEFT, noteDaysLeft } from '@gather/core/notes'
import { Stack } from 'expo-router'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, type Messages, plural, useI18n } from '../../i18n'
import { showActionSheet } from '../../observability/native-presentation'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'
import { useUndoToast } from '../../ui/undo-toast'
import { type DeletedNote, useDeletedNotes, useNoteActions } from './store'

export function RecentlyDeleted() {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const words = t.notes.deleted
  const deleted = useDeletedNotes()
  const actions = useNoteActions()
  const { show, toast } = useUndoToast()
  const now = Date.now()

  const failed = () => show({ message: words.failed })
  const titleOf = (note: DeletedNote) => note.title || t.notes.untitled

  const restore = (note: DeletedNote) => {
    actions
      .restoreNote(note.id)
      .then(() => {
        haptics.itemSaved()
        show({ message: fmt(words.restored, { title: titleOf(note) }) })
      })
      .catch(failed)
  }

  const choose = (note: DeletedNote) =>
    showActionSheet(
      {
        title: titleOf(note),
        message: deletedOn(note, t, locale, group.timeZone),
        options: [words.restore, words.deleteForGood, t.common.actions.cancel],
        destructiveButtonIndex: 1,
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) restore(note)
        // It cannot be undone, so it asks first, as the web does.
        if (index === 1)
          confirmDestructive({
            title: fmt(words.deleteForGoodTitle, { title: titleOf(note) }),
            message: words.emptyBody.one,
            confirm: words.deleteForGood,
            cancel: t.common.actions.cancel,
            onConfirm: () => {
              actions.deleteForGood(note.id).catch(failed)
            },
          })
      },
    )

  const count = deleted?.notes.length ?? 0
  const empty = () =>
    confirmDestructive({
      title: words.emptyTitle,
      message: deleted?.more
        ? fmt(words.emptyBodyMore, { count })
        : plural(locale, count, words.emptyBody),
      confirm: words.emptyLabel,
      cancel: t.common.actions.cancel,
      onConfirm: () => {
        actions.emptyDeleted().catch(failed)
      },
    })

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: words.title,
          headerRight: () =>
            count > 0 ? (
              <Pressable
                testID="notes-deleted-empty"
                accessibilityRole="button"
                accessibilityLabel={words.emptyLabel}
                hitSlop={12}
                onPress={empty}
                style={({ pressed }) => [styles.header, pressed && styles.pressed]}
              >
                <Text style={[styles.headerLabel, { color: tokens.danger }]}>
                  {words.empty}
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        testID="notes-deleted-list"
        data={deleted?.notes ?? []}
        keyExtractor={(note) => note.id}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
        ListHeaderComponent={
          <Text style={[styles.intro, { color: tokens.muted }]}>
            {fmt(words.intro, { group: group.name })}
          </Text>
        }
        renderItem={({ item: note, index }) => {
          const left = noteDaysLeft(note.deletedAt, now)
          const first = index === 0
          const last = index === count - 1
          return (
            <View
              style={[
                styles.slice,
                { backgroundColor: tokens.surface, borderColor: tokens.hair },
                first && styles.sliceFirst,
                last && styles.sliceLast,
              ]}
            >
              <Pressable
                testID={`notes-deleted-${note.id}`}
                accessibilityRole="button"
                accessibilityLabel={titleOf(note)}
                accessibilityHint={deletedLine(note, left, t, locale)}
                onPress={() => choose(note)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    borderBottomColor: tokens.hair,
                    borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
                  },
                  pressed && { backgroundColor: tokens.surface2 },
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.title, { color: tokens.ink }]}>
                    {titleOf(note)}
                  </Text>
                  <Text
                    style={[
                      styles.sub,
                      {
                        color:
                          left < NOTE_FEW_DAYS_LEFT ? tokens.danger : tokens.muted,
                      },
                    ]}
                  >
                    {deletedLine(note, left, t, locale)}
                  </Text>
                </View>
                <UI_ICONS.Ellipsis
                  size={20}
                  color={tokens.muted}
                  strokeWidth={2.2}
                />
              </Pressable>
            </View>
          )
        }}
        ListEmptyComponent={
          deleted === undefined ? (
            <LoadingSkeleton rows={3} label={t.actions.loading} />
          ) : (
            <Text style={[styles.none, { color: tokens.muted }]}>
              {words.none}
            </Text>
          )
        }
      />
      {toast}
    </>
  )
}

/** "Deleted by Anne · 12 days left". */
export function deletedLine(
  note: DeletedNote,
  daysLeft: number,
  t: Messages,
  locale: string,
): string {
  const words = t.notes.deleted
  const left = plural(locale, daysLeft, words.daysLeft)
  if (note.deletedByMe) return fmt(words.byYou, { left })
  if (note.deletedByName)
    return fmt(words.byName, { name: note.deletedByName, left })
  return fmt(words.bySomeone, { left })
}

/** "Deleted by Anne on 9 November.", in the Group's time zone. */
function deletedOn(
  note: DeletedNote,
  t: Messages,
  locale: string,
  timeZone: string | undefined,
): string {
  const words = t.notes.deleted
  let date: string
  try {
    date = new Date(note.deletedAt).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'long',
      ...(timeZone ? { timeZone } : {}),
    })
  } catch {
    date = new Date(note.deletedAt).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'long',
    })
  }
  if (note.deletedByMe) return fmt(words.onDayByYou, { date })
  if (note.deletedByName)
    return fmt(words.onDayByName, { name: note.deletedByName, date })
  return fmt(words.onDay, { date })
}

const styles = StyleSheet.create({
  content: { paddingTop: 4 },
  intro: { ...TYPE.subhead, paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 4, paddingVertical: 4 },
  headerLabel: { ...TYPE.bodyStrong },
  pressed: { opacity: 0.6 },
  slice: {
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  sliceFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
  },
  sliceLast: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 62,
    marginHorizontal: -14,
    paddingHorizontal: 14,
  },
  rowText: { flex: 1, gap: 3, paddingVertical: 10 },
  title: { ...TYPE.bodyStrong },
  sub: { ...TYPE.footnote },
  none: { ...TYPE.subhead, textAlign: 'center', paddingHorizontal: 16 },
})
