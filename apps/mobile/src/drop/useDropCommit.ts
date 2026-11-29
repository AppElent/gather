/**
 * Turning a Drop into a thing, and answering where the person now stands.
 *
 * Nearly every write here already existed before Drops did: the recipe URL
 * import, note create and update, task add, baby event add, tasting subject
 * update. That is the point — a Drop aimed at Recipes *is* an Import as
 * `GLOSSARY.md` already defines one, so this added no second reader of anything.
 * The one exception is `recipes.setPhoto`, and the reason is in that mutation's
 * own docstring: `recipes.update` takes the whole recipe, so a caller holding
 * only a storage id would have to read a recipe back and write it out again to
 * change one field.
 *
 * ## Nothing runs before a person confirms
 *
 * Two destinations need to look something up — a memory needs a Child, a
 * grocery line needs the Group's grocery lists — and both do it with a
 * **one-shot query inside the commit**, never a subscription at hook level. A
 * `useQuery` here would fire the moment the chooser rendered, which is exactly
 * the "nothing expensive before a person confirms" rule of ADR-0028, broken by
 * the file that quotes it.
 *
 * ## The Drop names its Group
 *
 * `group` is a parameter rather than a read of the ambient Group. The chooser
 * lets somebody aim a Drop at a Group they are not standing in, and the app
 * follows it there **after** the write — so the write names its own
 * destination rather than depending on a switch having already happened
 * (ADR-0007).
 *
 * ## The target names its screen
 *
 * Where the person lands is the target's `route` (`dropTargets.ts`), for every
 * target. This file only supplies what the route needs.
 *
 * ## A precondition is a sentence, not a dead end
 *
 * A missing Child or a Group with no grocery list answers with a `DropProblem`
 * rather than throwing or navigating somewhere unhelpful, so the chooser can
 * say what is missing **with the Drop still pending**. Nothing shared is lost
 * by finding out late.
 */
import { groceryAddFields } from '@gather/core/groceries'
import { useConvex, useMutation } from 'convex/react'
import type { Href } from 'expo-router'
import { useCallback } from 'react'

import { api, type Id } from '../convex/api'
import type { AmbientGroup } from '../group/GroupProvider'
import { resolveSelectedChild } from '../modules/baby/selectedChild'
import { preparePhoto, uploadPhoto } from '../photo/pickPhoto'
import {
  babyChildKey,
  lastGroceryListKey,
  readPreference,
  writePreference,
} from '../prefs/localPreference'
import { newSaveKey } from '../ui/composer-drafts'
import { appendToNote } from './appendToNote'
import { type Drop, dropBody, dropTitle } from './drop'
import type { DropTarget } from './dropTargets'

/**
 * A record stage two picked, and enough of it to write with.
 *
 * `name` is carried because `tastings.updateSubject` takes the whole subject
 * rather than a patch, and `body` because appending has to append to something.
 * Both are already on screen in the picker, so reading them back from the
 * server would be a round-trip to learn what somebody just pointed at.
 */
export interface DropPicked {
  id: string
  name?: string
  body?: string
  /** The note version `body` came from, so an append cannot overwrite a newer one. */
  updatedAt?: number
  /** Whether the target already holds a photo, so replacing one can ask first. */
  hasPhoto?: boolean
}

/** Something the household has not set up yet. Reported, never thrown. */
export type DropProblem = 'no-child' | 'no-grocery-list'

export type DropCommit =
  | { ok: true; href: Href }
  | { ok: false; problem: DropProblem }
  /** Stage two has a question after all: several grocery lists. */
  | { ok: 'ask' }

export interface DropCommitInput {
  target: DropTarget
  drop: Drop
  /** The Group the Drop named on the chooser (ADR-0007). */
  group: AmbientGroup
  /** What stage two picked, for the targets that ask. */
  pick?: DropPicked
}

/** What a link becomes when it has to be a line of text. */
function lineOf(drop: Drop): string {
  if (drop.kind === 'url') return drop.title || drop.host || drop.url
  if (drop.kind === 'text') return dropTitle(drop.text)
  return ''
}

/**
 * The body a new note gets.
 *
 * A link keeps its address, because a note whose title is a page name and whose
 * body is empty has thrown away the only part that can be opened again.
 */
function bodyOf(drop: Drop): string {
  if (drop.kind === 'url') return drop.url
  if (drop.kind === 'text') return dropBody(drop.text)
  return ''
}

/** Both lines a Drop contributes to a note it is joining. */
function appendedText(drop: Drop): string {
  if (drop.kind === 'url') {
    return drop.title ? `${drop.title}\n${drop.url}` : drop.url
  }
  if (drop.kind === 'text') return drop.text.trim()
  return ''
}

export function useDropCommit() {
  // The client itself, for the two lookups that must not become subscriptions
  // — see the note at the top.
  const convex = useConvex()

  const createNote = useMutation(api.notes.create)
  const updateNote = useMutation(api.notes.update)
  const addTask = useMutation(api.tasks.add)
  const addBabyEvent = useMutation(api.babyEvents.add)
  const setRecipePhoto = useMutation(api.recipes.setPhoto)
  const updateSubject = useMutation(api.tastings.updateSubject)
  const babyUploadUrl = useMutation(api.babies.generateUploadUrl)
  const recipeUploadUrl = useMutation(api.recipes.generateUploadUrl)
  const tastingUploadUrl = useMutation(api.tastings.generateUploadUrl)
  const noteUploadUrl = useMutation(api.noteImages.generateUploadUrl)
  const addNotePhoto = useMutation(api.noteImages.add)
  const createNoteWithPhoto = useMutation(api.noteImages.createWithPhoto)

  return useCallback(
    async function commit({
      target,
      drop,
      group,
      pick,
    }: DropCommitInput): Promise<DropCommit> {
      const groupSlug = group.slug
      /**
       * Prepare, upload, and answer with the id plus the local file it came
       * from — the recipe form draws that while it has no row to read a stored
       * URL off yet.
       */
      async function storePhoto(
        generate: () => Promise<string>,
        preset: 'memoryPhoto' | 'recipePhoto' | 'notePhoto',
      ): Promise<{
        storageId: Id<'_storage'>
        uri: string
        width: number
        height: number
      }> {
        if (drop.kind !== 'image') throw new Error('Not a photo Drop')
        const prepared = await preparePhoto(drop.uri, preset)
        const storageId = await uploadPhoto(prepared.uri, await generate())
        return {
          storageId: storageId as Id<'_storage'>,
          uri: prepared.uri,
          width: prepared.width,
          height: prepared.height,
        }
      }

      switch (target.id) {
        // Nothing is written here: the importer is the destination, and it
        // reads the page itself exactly as it does when somebody pastes a link
        // into it. The target `keepsDrop`, so the Drop stays pending until
        // that screen saves.
        case 'recipe-import':
          return {
            ok: true,
            href: target.route({ link: drop.kind === 'url' ? drop.url : '' }),
          }

        case 'recipe-new-photo': {
          const { storageId, uri } = await storePhoto(
            recipeUploadUrl,
            'recipePhoto',
          )
          return {
            ok: true,
            href: target.route({ photoId: storageId, photoUri: uri }),
          }
        }

        case 'recipe-photo': {
          if (!pick) throw new Error('A recipe photo needs a recipe')
          const { storageId } = await storePhoto(recipeUploadUrl, 'recipePhoto')
          await setRecipePhoto({
            id: pick.id as Id<'recipes'>,
            imageId: storageId,
          })
          return { ok: true, href: target.route({ id: pick.id }) }
        }

        // A photo becomes a note of its own, or the last line of one
        // (APP-349): stored as a note's photo, its line written with it.
        case 'note-new': {
          if (drop.kind === 'image') {
            const { storageId, width, height } = await storePhoto(
              noteUploadUrl,
              'notePhoto',
            )
            const noteId = await createNoteWithPhoto({
              groupSlug,
              title: '',
              storageId,
              width,
              height,
              idempotencyKey: newSaveKey(),
            })
            return { ok: true, href: target.route({ id: noteId }) }
          }
          const noteId = await createNote({
            groupSlug,
            title: lineOf(drop),
            body: bodyOf(drop),
          })
          return { ok: true, href: target.route({ id: noteId }) }
          }

        case 'note-append': {
          if (!pick) throw new Error('Appending needs a note')
          if (drop.kind === 'image') {
            const { storageId, width, height } = await storePhoto(
              noteUploadUrl,
              'notePhoto',
            )
            // Added at the end in the same write, so no newer version can be
            // overwritten and there is nothing to retry.
            await addNotePhoto({
              groupSlug,
              noteId: pick.id as Id<'notes'>,
              storageId,
              width,
              height,
              append: true,
            })
            return { ok: true, href: target.route({ id: pick.id }) }
          }
          await appendToNote(
            (args) =>
              updateNote({ groupSlug, noteId: pick.id as Id<'notes'>, ...args }),
            { body: pick.body ?? '', updatedAt: pick.updatedAt },
            appendedText(drop),
          )
          return { ok: true, href: target.route({ id: pick.id }) }
        }

        case 'task-new': {
          if (!pick) throw new Error('A task needs a list')
          await addTask({
            groupSlug,
            listId: pick.id as Id<'taskLists'>,
            title: lineOf(drop),
          })
          return { ok: true, href: target.route({ id: pick.id }) }
        }

        case 'grocery-line': {
          // One grocery list is the destination, so nothing is asked. With
          // several, one per store (APP-313), stage two asks which, and its
          // pick comes back through here.
          let listId = pick?.id as Id<'taskLists'> | undefined
          if (!listId) {
            const lists = (
              await convex.query(api.taskLists.list, { groupSlug })
            ).filter((list) => list.grocery && list.writable)
            if (lists.length === 0)
              return { ok: false, problem: 'no-grocery-list' }
            if (lists.length > 1) return { ok: 'ask' }
            listId = lists[0]._id
          }
          // The amount off the line, as the list's own composer does (APP-309).
          await addTask({
            groupSlug,
            listId,
            ...groceryAddFields(lineOf(drop)),
          })
          // The list it went to is the one Groceries opens next.
          writePreference(lastGroceryListKey(groupSlug), listId)
          return { ok: true, href: target.route({ id: listId }) }
        }

        case 'baby-memory': {
          const babies = await convex.query(api.babies.list, { groupSlug })
          // The Child the Baby log itself opens on, resolved against the list
          // rather than trusted: a remembered id can outlive the Child.
          const child = resolveSelectedChild(
            babies,
            readPreference(babyChildKey(groupSlug)),
          )
          if (!child) return { ok: false, problem: 'no-child' }
          const { storageId } = await storePhoto(babyUploadUrl, 'memoryPhoto')
          await addBabyEvent({
            groupSlug,
            babyId: child._id,
            type: 'memory',
            timestamp: Date.now(),
            photoId: storageId,
            // A memory is one sentence about what happened, and a share sheet
            // does not carry one. Left empty for whoever writes it in the
            // timeline rather than filled with a filename.
            data: { what: '' },
          })
          return { ok: true, href: target.route({ id: child._id }) }
        }

        case 'cheese-photo':
        case 'wine-photo':
        case 'beer-photo': {
          if (!pick) throw new Error('A tasting photo needs a subject')
          // `recipePhoto` is the preset the tasting Module already names for a
          // subject's picture (`SubjectScreen`), and a second name for the same
          // numbers is what ADR-0010's one table exists to prevent.
          const { storageId } = await storePhoto(
            tastingUploadUrl,
            'recipePhoto',
          )
          await updateSubject({
            groupSlug,
            id: pick.id as Id<'tastingSubjects'>,
            name: pick.name ?? '',
            photoId: storageId,
          })
          return { ok: true, href: target.route({ id: pick.id }) }
        }
      }
    },
    [
      addBabyEvent,
      addNotePhoto,
      addTask,
      babyUploadUrl,
      convex,
      createNote,
      createNoteWithPhoto,
      noteUploadUrl,
      recipeUploadUrl,
      setRecipePhoto,
      tastingUploadUrl,
      updateNote,
      updateSubject,
    ],
  )
}
