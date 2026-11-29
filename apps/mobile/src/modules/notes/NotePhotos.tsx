/**
 * Photos in a note (APP-349, designs/notes I1): added from the format bar,
 * shown full width on their own line, opened large, and deleted from there.
 *
 * A photo is prepared (`notePhoto`) and uploaded before it becomes a row of
 * the note, as every photo in Gather is; only then does its line go into the
 * body, where the cursor was, and the body saves as any edit does. Until then
 * the note shows the picked file, dimmed, with "Uploading…". Taking the line
 * out, here or by deleting it in the editor, deletes the photo on the save.
 */
import { noteRefusalSentence } from '@gather/core/refusals'
import { Image } from 'expo-image'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useConvexToken } from '../../convex/ClerkConvexAuth'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { reportError } from '../../observability/report'
import { type PhotoSource, pickPhoto, uploadPhoto } from '../../photo/pickPhoto'
import { NEUTRALS } from '../../theme/palette'
import { TYPE } from '../../theme/tokens'
import { Modal } from '../../ui/modal'
import type { NoteBodyPhotos, NoteEditor, NotePhotoSource } from './NoteBody'
import { useNoteActions, useNoteImages } from './store'

export function useNotePhotos(noteId: string, editor: NoteEditor) {
  const { t } = useI18n()
  const words = t.notes.photos
  const actions = useNoteActions()
  const images = useNoteImages(noteId)
  /** A note's photo is private to its Group: asked for with this token. */
  const token = useConvexToken()
  /** Photos added on this screen: their local file shows at once. */
  const [local, setLocal] = useState<ReadonlyMap<string, NotePhotoSource>>(
    () => new Map(),
  )
  const [pending, setPending] = useState<NoteBodyPhotos['pending']>(null)
  const [open, setOpen] = useState<string | null>(null)
  const busy = useRef(false)

  const sourceOf = useCallback(
    (imageId: string): NotePhotoSource | null => {
      const mine = local.get(imageId)
      if (mine) return mine
      const image = images?.get(imageId)
      return image?.url && token
        ? {
            uri: image.url,
            width: image.width,
            height: image.height,
            headers: { Authorization: `Bearer ${token}` },
            cacheKey: `note-image:${imageId}`,
          }
        : null
    },
    [images, local, token],
  )

  async function add(source: PhotoSource) {
    if (busy.current) return
    busy.current = true
    const line = editor.caretLine()
    // The keyboard goes, and the note reads, with the photo coming in place.
    editor.done()
    try {
      const picked = await pickPhoto(source, 'notePhoto')
      if (picked === null) return
      if (picked === 'denied') {
        showAlert(words.denied)
        return
      }
      setPending({ line, ...picked })
      const storageId = await uploadPhoto(
        picked.uri,
        await actions.photoUploadUrl(),
      )
      const id = await actions.addPhoto(noteId, {
        storageId,
        width: picked.width,
        height: picked.height,
      })
      setLocal((was) => new Map(was).set(id, picked))
      editor.insertImage(line, id)
      haptics.itemSaved()
    } catch (error) {
      const sentence = noteRefusalSentence(error, t.notes.refusals)
      if (sentence === null) reportError(error)
      haptics.actionFailed()
      showAlert(sentence ?? words.failed)
    } finally {
      setPending(null)
      busy.current = false
    }
  }

  const photos = useMemo<NoteBodyPhotos>(
    () => ({
      sourceOf,
      loading: images === undefined || token === null,
      pending,
      onOpen: setOpen,
    }),
    [sourceOf, images, token, pending],
  )

  const shown = open ? sourceOf(open) : null
  const viewer =
    open && shown ? (
      <NotePhotoViewer
        photo={shown}
        onClose={() => setOpen(null)}
        onDelete={() =>
          confirmDestructive({
            title: words.deleteTitle,
            message: words.deleteBody,
            confirm: words.delete,
            cancel: t.common.actions.cancel,
            onConfirm: () => {
              setOpen(null)
              editor.removeImage(open)
              haptics.selectionChanged()
            },
          })
        }
      />
    ) : null

  return { photos, add, viewer }
}

/** One photo, large, on black: Close, and Delete (I1). */
function NotePhotoViewer({
  photo,
  onClose,
  onDelete,
}: {
  photo: NotePhotoSource
  onClose: () => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const words = t.notes.photos
  const insets = useSafeAreaInsets()
  return (
    <Modal
      visible
      animationType="fade"
      presentationStyle="overFullScreen"
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View testID="note-photo-viewer" style={styles.viewer}>
        <Image
          source={{
            uri: photo.uri,
            headers: photo.headers,
            cacheKey: photo.cacheKey,
          }}
          contentFit="contain"
          style={styles.full}
          accessibilityIgnoresInvertColors
        />
        <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
          <Pressable
            testID="note-photo-close"
            accessibilityRole="button"
            onPress={onClose}
            hitSlop={8}
            style={styles.button}
          >
            <Text style={styles.buttonText}>{words.close}</Text>
          </Pressable>
          <Pressable
            testID="note-photo-delete"
            accessibilityRole="button"
            onPress={onDelete}
            hitSlop={8}
            style={styles.button}
          >
            <Text style={[styles.buttonText, styles.danger]}>
              {words.delete}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

/** A photo is looked at on dark, in light and dark alike, as in Photos. */
const DARK = NEUTRALS.dark

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: DARK.ground },
  full: { flex: 1 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  button: { minHeight: 44, justifyContent: 'center' },
  buttonText: { ...TYPE.bodyStrong, color: DARK.ink },
  danger: { color: DARK.danger },
})
