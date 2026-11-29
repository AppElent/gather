import { useState } from 'react'
import { useErrorMessage } from '../../lib/errorMessage'
import { useMessages } from '../../lib/i18n'
import { useConfirmAction } from '../app/ConfirmAction'
import { announceDeleted } from './deletedNotice'
import { type Note, useNoteActions } from './useNotes'

type Target = Pick<Note, '_id' | 'title' | 'pinned'>

/** Pin and delete, the same from a row, the panel and a note's own page. */
export function useNoteCommands() {
  const messages = useMessages()
  const actions = useNoteActions()
  const errorText = useErrorMessage()
  const { confirm, dialog } = useConfirmAction()
  const [error, setError] = useState<string | null>(null)

  return {
    dialog,
    error,
    setError,
    createEmpty: actions.createEmpty,
    togglePin: async (note: Target) => {
      setError(null)
      try {
        await actions.togglePin(note)
      } catch (caught) {
        setError(errorText(caught, messages.common.errors.didNotWork))
      }
    },
    /**
     * Into Recently deleted (APP-346): nothing is asked, and the Notes list
     * says so with an Undo (`useDeletedNotice`).
     */
    remove: async (note: Target, onDeleted: () => void) => {
      setError(null)
      try {
        await actions.remove(note._id)
      } catch (caught) {
        setError(errorText(caught, messages.common.errors.didNotWork))
        return
      }
      onDeleted()
      announceDeleted({ _id: note._id, title: note.title })
    },
    confirm,
  }
}
