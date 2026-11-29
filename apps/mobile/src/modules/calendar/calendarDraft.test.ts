import { normalizeCalendarEvent } from '@gather/core/calendar'
import { describe, expect, test } from 'vitest'
import {
  asksScope,
  type CalendarDraftState,
  calendarSaveBlocker,
  createCalendarDraft,
  draftPayload,
  editCalendarDraft,
  reduceCalendarDraft,
  restoreCalendarDraft,
  serializeCalendarDraft,
} from './calendarDraft'

const event = normalizeCalendarEvent({
  id: 'event-1',
  calendarId: 'calendar-1',
  title: 'Dentist',
  date: '2026-09-12',
  allDay: false,
  startMinutes: 540,
  endMinutes: 600,
  assigneeIds: ['person-1'],
  location: 'Town',
  notes: 'Bring card',
  revision: 2,
})

describe('calendar drafts', () => {
  test('changes and dismissals do not call a backend and retain all fields', () => {
    let state: CalendarDraftState = { draft: null, presentation: 'card' }
    state = reduceCalendarDraft(state, {
      type: 'open',
      draft: editCalendarDraft('user', 'group', event),
    })
    state = reduceCalendarDraft(state, {
      type: 'change',
      field: 'title',
      value: 'New dentist',
    })
    state = reduceCalendarDraft(state, { type: 'dismiss' })
    expect(state.draft).toMatchObject({
      status: 'dismissed',
      values: { title: 'New dentist', location: 'Town', notes: 'Bring card' },
    })
    // Resuming has to make it editable again, or the editor stays hidden.
    state = reduceCalendarDraft(state, { type: 'resume' })
    expect(state.draft).toMatchObject({
      status: 'editing',
      values: { title: 'New dentist' },
    })
  })

  test('only dirty valid connected drafts can save and all-day clears times', () => {
    const draft = createCalendarDraft(
      'user',
      'group',
      '2026-09-12',
      'calendar-1',
    )
    expect(calendarSaveBlocker(draft, true, false)).toBe('unchanged')
    const changed = reduceCalendarDraft(
      { draft, presentation: 'card' },
      { type: 'change', field: 'title', value: 'Party' },
    ).draft!
    const timed = reduceCalendarDraft(
      { draft: changed, presentation: 'card' },
      { type: 'change', field: 'allDay', value: false },
    ).draft!
    const withTime = reduceCalendarDraft(
      reduceCalendarDraft(
        { draft: timed, presentation: 'card' },
        { type: 'change', field: 'startMinutes', value: 60 },
      ),
      { type: 'change', field: 'endMinutes', value: 120 },
    ).draft!
    expect(calendarSaveBlocker(withTime, true, false)).toBeNull()
    const allDay = reduceCalendarDraft(
      { draft: withTime, presentation: 'card' },
      { type: 'change', field: 'allDay', value: true },
    ).draft!
    expect(draftPayload(allDay)).toMatchObject({
      startMinutes: null,
      endMinutes: null,
    })
  })

  test('reports connection loss instead of silently refusing a dirty save', () => {
    const draft = createCalendarDraft(
      'user',
      'group',
      '2026-09-12',
      'calendar-1',
    )
    const dirty = reduceCalendarDraft(
      { draft, presentation: 'card' },
      { type: 'change', field: 'title', value: 'Party' },
    ).draft!

    expect(calendarSaveBlocker(dirty, false, false)).toBe('offline')
    expect(calendarSaveBlocker(dirty, true, false)).toBeNull()
  })

  test('guards one in-flight submit and preserves failed/conflict states', () => {
    const draft = createCalendarDraft(
      'user',
      'group',
      '2026-09-12',
      'calendar-1',
    )
    const base = {
      draft: reduceCalendarDraft(
        { draft, presentation: 'card' },
        { type: 'change', field: 'title', value: 'Party' },
      ).draft!,
      presentation: 'card' as const,
    }
    expect(reduceCalendarDraft(base, { type: 'saveStart' }).draft?.status).toBe(
      'saving',
    )
    expect(
      reduceCalendarDraft(base, { type: 'saveFailure', error: 'save' }).draft
        ?.error,
    ).toBe('save')
    expect(
      reduceCalendarDraft(base, {
        type: 'saveFailure',
        error: 'conflict',
      }).draft?.status,
    ).toBe('conflict')
  })

  test('a draft being saved refuses changes and copies', () => {
    const open = {
      draft: createCalendarDraft('user', 'group', '2026-09-12', 'calendar-1'),
      presentation: 'card' as const,
    }
    const saving = reduceCalendarDraft(open, { type: 'saveStart' })
    for (const action of [
      { type: 'change', field: 'title', value: 'Late' },
      { type: 'duplicate', draftId: 'create:1' },
    ] as const)
      expect(reduceCalendarDraft(saving, action)).toBe(saving)
    const failed = reduceCalendarDraft(saving, {
      type: 'saveFailure',
      error: 'save',
    })
    expect(
      reduceCalendarDraft(failed, {
        type: 'change',
        field: 'title',
        value: 'Late',
      }).draft?.values.title,
    ).toBe('Late')
  })

  test('serializes and rejects cross-user, cross-group and unknown drafts', () => {
    const draft = createCalendarDraft(
      'user',
      'group',
      '2026-09-12',
      'calendar-1',
    )
    const raw = serializeCalendarDraft(draft)
    expect(restoreCalendarDraft(raw, 'user', 'group')).toMatchObject({
      userId: 'user',
      groupId: 'group',
    })
    expect(() => restoreCalendarDraft(raw, 'other', 'group')).toThrow()
    expect(() => restoreCalendarDraft(raw, 'user', 'other')).toThrow()
    expect(() =>
      restoreCalendarDraft('{"version":99}', 'user', 'group'),
    ).toThrow()
  })
})

describe('multi-day and repeating drafts (APP-330, 331)', () => {
  const swim = normalizeCalendarEvent({
    id: 'series-1:2026-11-10',
    eventId: 'series-1',
    occurrenceDate: '2026-11-10',
    calendarId: 'calendar-1',
    title: 'Swim',
    date: '2026-11-10',
    startMinutes: 1020,
    endMinutes: 1080,
    repeat: { unit: 'week', every: 1, weekdays: [2], ends: { never: true } },
    revision: 1,
  })

  test('an occurrence is edited on its series, at its date', () => {
    const draft = editCalendarDraft('user', 'group', swim)
    expect(draft.eventId).toBe('series-1')
    expect(draft.occurrenceDate).toBe('2026-11-10')
    expect(draft.values.repeat).toEqual(swim.repeat)
  })

  test('saving an occurrence asks for a scope, unless its rule changed', () => {
    const draft = editCalendarDraft('user', 'group', swim)
    expect(asksScope(draft)).toBe(true)
    const changed = reduceCalendarDraft(
      { draft, presentation: 'card' },
      { type: 'change', field: 'repeat', value: null },
    ).draft!
    expect(asksScope(changed)).toBe(false)
    expect(asksScope(editCalendarDraft('user', 'group', event))).toBe(false)
  })

  test('an end on the start day is sent as one day', () => {
    const draft = createCalendarDraft('user', 'group', '2026-12-21', 'c1')
    const same = { ...draft, values: { ...draft.values, endDate: '2026-12-21' } }
    expect(draftPayload(same).endDate).toBeNull()
    const span = { ...draft, values: { ...draft.values, endDate: '2026-12-25' } }
    expect(draftPayload(span).endDate).toBe('2026-12-25')
  })

  test('a draft kept before events could span or repeat is restored', () => {
    const old = editCalendarDraft('user', 'group', event)
    const { endDate, repeat, ...values } = old.values
    void endDate
    void repeat
    const raw = JSON.stringify({ ...old, values, original: values })
    const restored = restoreCalendarDraft(raw, 'user', 'group')
    expect(restored.values).toMatchObject({ endDate: null, repeat: null })
    expect(restored.original).toMatchObject({ endDate: null, repeat: null })
  })
})
