import {
  type CalendarEvent,
  type CalendarFieldErrors,
  type CalendarFieldValues,
  hasCalendarErrors,
  validateCalendarFields,
} from '@gather/core/calendar'
import type { CalendarRefusalCode } from '@gather/core/refusals'

export const CALENDAR_DRAFT_VERSION = 1

/** A refusal from the server, or a failure only this device knows about. */
export type CalendarDraftError =
  | CalendarRefusalCode
  | 'offline'
  | 'storage'
  | 'save'

export type CalendarDraft = {
  version: typeof CALENDAR_DRAFT_VERSION
  draftId: string
  userId: string
  groupId: string
  mode: 'create' | 'edit'
  eventId: string | null
  /** The occurrence of a repeating event being edited (APP-330). */
  occurrenceDate?: string | null
  baseRevision: number
  values: Required<CalendarFieldValues>
  original: Required<CalendarFieldValues> | null
  status: 'editing' | 'saving' | 'conflict' | 'error' | 'dismissed'
  error: CalendarDraftError | null
}

/** Any one of a draft's values, as a field sets it. */
export type DraftValue = CalendarDraft['values'][keyof CalendarDraft['values']]

export type DraftAction =
  | { type: 'open'; draft: CalendarDraft }
  | {
      type: 'change'
      field: keyof CalendarDraft['values']
      value: DraftValue
    }
  | { type: 'expand' }
  | { type: 'dismiss' }
  | { type: 'resume' }
  | { type: 'saveStart' }
  | { type: 'saveFailure'; error: CalendarDraftError }
  | { type: 'saveSuccess' }
  | { type: 'duplicate'; draftId: string }
  | { type: 'discard' }

export interface CalendarDraftState {
  draft: CalendarDraft | null
  presentation: 'card' | 'sheet'
}

export function emptyDraftValues(
  date: string,
  calendarId: string | null,
): Required<CalendarFieldValues> {
  return {
    calendarId,
    title: '',
    date,
    endDate: null,
    allDay: true,
    startMinutes: null,
    endMinutes: null,
    assigneeIds: [],
    location: '',
    notes: '',
    repeat: null,
  }
}

function valuesFromEvent(event: CalendarEvent): Required<CalendarFieldValues> {
  return {
    calendarId: event.calendarId,
    title: event.title,
    date: event.date,
    endDate: event.endDate ?? null,
    allDay: event.allDay,
    startMinutes: event.startMinutes ?? null,
    endMinutes: event.endMinutes ?? null,
    assigneeIds: [...event.assigneeIds],
    location: event.location,
    notes: event.notes,
    repeat: event.repeat ?? null,
  }
}

export function createCalendarDraft(
  userId: string,
  groupId: string,
  date: string,
  calendarId: string | null,
): CalendarDraft {
  return {
    version: CALENDAR_DRAFT_VERSION,
    draftId: `create:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    userId,
    groupId,
    mode: 'create',
    eventId: null,
    baseRevision: 0,
    values: emptyDraftValues(date, calendarId),
    original: null,
    status: 'editing',
    error: null,
  }
}

export function editCalendarDraft(
  userId: string,
  groupId: string,
  event: CalendarEvent,
): CalendarDraft {
  const values = valuesFromEvent(event)
  return {
    version: CALENDAR_DRAFT_VERSION,
    draftId: `edit:${event.id}:${event.revision}`,
    userId,
    groupId,
    mode: 'edit',
    // An occurrence's id names its date too; the series is what is written.
    eventId: event.eventId ?? event.id,
    occurrenceDate: event.occurrenceDate ?? null,
    baseRevision: event.revision,
    values,
    original: values,
    status: 'editing',
    error: null,
  }
}

export function isDraftDirty(draft: CalendarDraft): boolean {
  if (!draft.original)
    return (
      draft.values.title.trim() !== '' ||
      JSON.stringify(draft.values) !==
        JSON.stringify(
          emptyDraftValues(draft.values.date, draft.values.calendarId),
        )
    )
  return JSON.stringify(draft.values) !== JSON.stringify(draft.original)
}

export function validateDraft(draft: CalendarDraft): CalendarFieldErrors {
  return validateCalendarFields(draft.values)
}

export function reduceCalendarDraft(
  state: CalendarDraftState,
  action: DraftAction,
): CalendarDraftState {
  if (action.type === 'open')
    return { ...state, draft: action.draft, presentation: 'card' }
  if (!state.draft && action.type !== 'discard') return state
  if (action.type === 'expand') return { ...state, presentation: 'sheet' }
  if (action.type === 'discard') return { ...state, draft: null }
  const draft = state.draft!
  // Being saved: a change or a copy made now would go when the save lands.
  if (
    draft.status === 'saving' &&
    (action.type === 'change' || action.type === 'duplicate')
  )
    return state
  switch (action.type) {
    case 'change':
      return {
        ...state,
        draft: {
          ...draft,
          values: { ...draft.values, [action.field]: action.value },
          status: 'editing',
          error: null,
        },
      }
    case 'dismiss':
      return { ...state, draft: { ...draft, status: 'dismissed' } }
    case 'resume':
      // Back as it was left, but editable: a dismissed draft stays hidden.
      return {
        ...state,
        draft: { ...draft, status: 'editing', error: null },
        presentation: 'card',
      }
    case 'saveStart':
      return { ...state, draft: { ...draft, status: 'saving', error: null } }
    case 'saveFailure':
      return {
        ...state,
        draft: {
          ...draft,
          status:
            action.error === 'conflict' || action.error === 'deleted'
              ? 'conflict'
              : 'error',
          error: action.error,
        },
      }
    case 'saveSuccess':
      return { ...state, draft: null }
    case 'duplicate':
      return {
        ...state,
        draft: {
          ...draft,
          draftId: action.draftId,
          mode: 'create',
          eventId: null,
          occurrenceDate: null,
          baseRevision: 0,
          original: null,
          status: 'editing',
          error: null,
        },
      }
  }
}

export function serializeCalendarDraft(draft: CalendarDraft): string {
  return JSON.stringify(draft)
}

export function restoreCalendarDraft(
  raw: string,
  userId: string,
  groupId: string,
): CalendarDraft {
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object') throw new Error('invalid-draft')
  const draft = parsed as Partial<CalendarDraft>
  if (
    draft.version !== CALENDAR_DRAFT_VERSION ||
    draft.userId !== userId ||
    draft.groupId !== groupId ||
    !draft.values ||
    !draft.draftId
  )
    throw new Error('unknown-draft-version')
  // Kept before an event could span days or repeat (APP-330, 331).
  const withSpan = (values: Partial<CalendarDraft['values']>) =>
    ({ endDate: null, repeat: null, ...values }) as CalendarDraft['values']
  return {
    ...draft,
    values: withSpan(draft.values),
    original: draft.original ? withSpan(draft.original) : null,
  } as CalendarDraft
}

/** Which part of a repeating event a save or a delete is for (APP-330). */
export type EventScope = 'this' | 'following' | 'series'

/**
 * Whether a save needs the scope question: an occurrence of a repeating event
 * whose rule was not changed in this draft. A changed rule is the series'.
 */
export function asksScope(draft: CalendarDraft): boolean {
  return Boolean(
    draft.mode === 'edit' &&
      draft.occurrenceDate &&
      draft.original?.repeat &&
      JSON.stringify(draft.original.repeat) ===
        JSON.stringify(draft.values.repeat),
  )
}

/** Keep a native button press from becoming a silent no-op. */
export function calendarSaveBlocker(
  draft: CalendarDraft,
  connected: boolean,
  submitting: boolean,
): 'saving' | 'unchanged' | 'invalid' | 'offline' | null {
  if (submitting || draft.status === 'saving') return 'saving'
  if (!isDraftDirty(draft)) return 'unchanged'
  if (hasCalendarErrors(validateDraft(draft))) return 'invalid'
  if (!connected) return 'offline'
  return null
}

export function draftPayload(draft: CalendarDraft) {
  return {
    ...draft.values,
    calendarId: draft.values.calendarId,
    endDate:
      draft.values.endDate && draft.values.endDate !== draft.values.date
        ? draft.values.endDate
        : null,
    startMinutes: draft.values.allDay ? null : draft.values.startMinutes,
    endMinutes: draft.values.allDay ? null : draft.values.endMinutes,
    location: (draft.values.location ?? '').trim() || null,
    notes: (draft.values.notes ?? '').trim() || null,
  }
}
