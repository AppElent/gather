import { useAuth } from '@clerk/expo'
import type {
  CalendarEvent,
  CalendarPeopleFilter,
  CalendarView,
} from '@gather/core/calendar'
import { todayIn } from '@gather/core/civil-date'
import { asksAboutSubtasks } from '@gather/core/subtasks'
import { deviceTimeZone } from '@gather/core/time-zones'
import { useAction, useMutation } from 'convex/react'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { useUndoToast } from '../../ui/undo-toast'
import { moduleHref } from '../moduleDestination'
import { askCompleteSubtasks } from '../tasks/completeTask'
import { dueLabel } from '../tasks/taskDates'
import { AddEvent, type HandOver } from './AddEventComposer'
import { CalendarEditor } from './CalendarEditor'
import { CalendarEventSource } from './CalendarEventSource'
import { CalendarFilters } from './CalendarFilters'
import { CalendarManagementSheet } from './CalendarManagementSheet'
import { CalendarScreen } from './CalendarScreen'
import { isDraftDirty } from './calendarDraft'
import { type EventDraft, toCalendarDraft } from './eventComposerDraft'
import { askEventScope } from './eventScope'
import { useCalendarData } from './useCalendarData'
import { useCalendarEditor } from './useCalendarEditor'

export function ConnectedCalendarScreen() {
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const today = todayIn(group.timeZone)
  const [activeDate, setActiveDate] = useState(today)
  const [lastToday, setLastToday] = useState(today)
  if (lastToday !== today) {
    setLastToday(today)
    if (activeDate === lastToday) setActiveDate(today)
  }
  const [filterSheet, setFilterSheet] = useState<'people' | null>(null)
  const [management, setManagement] = useState(false)
  const data = useCalendarData(group.slug, activeDate)
  const setPreferences = useMutation(api.calendar.setPreferences)
  const visibility = useMutation(api.calendar.setCalendarVisibility)
  const toggleTask = useMutation(api.tasks.toggleDone)
  const pendingTasks = useRef(new Set<string>())
  const undoCompletion = useMutation(api.tasks.undoCompletion)
  const { show: showUndo, toast: undoToast } = useUndoToast()
  const [editorVisible, setEditorVisible] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const editor = useCalendarEditor()
  const { userId } = useAuth()
  const me = useQuery(api.users.me)

  const saveView = (view: CalendarView) => {
    void setPreferences({ groupSlug: group.slug, view })
  }
  const savePeople = (peopleFilter: CalendarPeopleFilter | null) => {
    void setPreferences({
      groupSlug: group.slug,
      peopleFilter: peopleFilter
        ? {
            userIds: [...peopleFilter.userIds] as Id<'users'>[],
            includeUnassigned: peopleFilter.includeUnassigned,
          }
        : null,
    })
  }
  const sourceNodes = data.sources.map((source) => (
    <CalendarEventSource
      key={source.sourceKey}
      {...source}
      groupSlug={group.slug}
      onEvents={data.onEvents}
    />
  ))
  const withDraftGuard = (continueWith: () => void) => {
    const draft = editor.draft
    if (!draft || !isDraftDirty(draft) || draft.status === 'dismissed')
      return continueWith()
    showAlert(t.calendar.unsavedChanges, undefined, [
      {
        text: t.calendar.resumeDraft,
        onPress: () => {
          editor.resume()
          setEditorVisible(true)
        },
      },
      {
        text: t.calendar.continueAnyway,
        style: 'destructive',
        onPress: () => {
          editor.discard()
          continueWith()
        },
      },
      { text: t.calendar.stay, style: 'cancel' },
    ], { holdsShare: true })
  }
  /**
   * The composer's All details: the full editor takes its draft, unless the
   * editor still holds unsaved changes of its own and the person keeps them.
   */
  const openDetails = (draft: EventDraft) =>
    new Promise<HandOver>((resolve) => {
      const take = () => {
        editor.openDraft(toCalendarDraft(draft, me?._id ?? '', group._id))
        setEditorVisible(true)
        resolve('taken')
      }
      const held = editor.draft
      if (!held || !isDraftDirty(held)) return take()
      showAlert(t.calendar.unsavedChanges, undefined, [
        {
          text: t.calendar.resumeDraft,
          onPress: () => {
            editor.resume()
            setEditorVisible(true)
            resolve('resumed')
          },
        },
        {
          text: t.calendar.continueAnyway,
          style: 'destructive',
          onPress: () => {
            editor.discard()
            take()
          },
        },
        { text: t.calendar.stay, style: 'cancel', onPress: () => resolve('stay') },
      ], { holdsShare: true, onDismiss: () => resolve('stay') })
    })
  // Back once the editor has saved, closed or set its draft aside.
  const composerHidden =
    editorVisible &&
    Boolean(editor.draft) &&
    editor.draft?.status !== 'dismissed'
  const router = useRouter()
  // New events go to the Group's own calendars, never a subscription.
  const writable = data.calendars.filter((calendar) => !calendar.subscription)
  const refreshSubscription = useAction(api.calendarSubscriptions.refresh)
  const subscribed = data.calendars.filter((calendar) => calendar.subscription)
  // Pull to refresh fetches each subscription again; one that fails says so
  // on its row in Calendars.
  const refreshAll = subscribed.length
    ? () =>
        Promise.allSettled(
          subscribed.map((calendar) =>
            refreshSubscription({
              groupSlug: group.slug,
              calendarId: calendar.id as never,
            }),
          ),
        )
    : undefined
  const openEvent = (event: CalendarEvent) =>
    // A subscribed calendar's event (APP-332) is read, never edited, here.
    event.readOnly
      ? router.push({
          pathname: '/all/calendar/[eventId]',
          params: {
            eventId: event.eventId ?? event.id,
            ...(event.occurrenceDate
              ? { occurrenceDate: event.occurrenceDate }
              : {}),
          },
        })
      : withDraftGuard(() => {
          editor.openEdit(event)
          setEditorVisible(true)
        })
  return (
    <>
      <CalendarScreen
        key={
          data.preferencesReady
            ? 'calendar-preferences-ready'
            : 'calendar-preferences-loading'
        }
        data={data}
        today={today}
        onActiveDate={setActiveDate}
        preferredView={data.view}
        sourceNodes={sourceNodes}
        onOpenCalendars={() => setManagement(true)}
        onOpenPeople={() => setFilterSheet('people')}
        // The floating button's composer: already open, it stays the one.
        onAddEvent={() => {
          if (!composerHidden) setComposerOpen(true)
        }}
        onViewChange={saveView}
        onEvent={openEvent}
        onRefresh={refreshAll}
        onDeleteEvent={(event) =>
          event.repeat && event.occurrenceDate && event.eventId
            ? askEventScope('delete', t, (scope) =>
                void editor.deleteForEvent(event.eventId!, {
                  occurrenceDate: event.occurrenceDate!,
                  scope,
                }),
              )
            : confirmDestructive({
            title: fmt(t.calendar.confirmDelete, { title: event.title }),
            confirm: t.calendar.deleteEvent,
            cancel: t.common.actions.cancel,
            onConfirm: () =>
              void editor.deleteForEvent(event.eventId ?? event.id),
          })
        }
        // APP-343: each opens where the record lives; the calendar only shows it.
        onMeal={(meal) =>
          router.push(
            meal.recipeId
              ? moduleHref('/all/recipes/recipe', { recipeId: meal.recipeId })
              : moduleHref('/all/meal-planner'),
          )
        }
        onTask={(task) =>
          router.push({
            pathname: '/all/tasks/task/[taskId]',
            params: { taskId: task.id, listId: task.listId },
          })
        }
        onToggleTask={(task) => {
          // The same question a tick asks in Tasks (docs/contracts/tasks.md).
          // One write per task at a time: a second tap before the answer
          // arrives would toggle it back.
          if (pendingTasks.current.has(task.id)) return
          const run = (withSubtasks: boolean) => {
            if (pendingTasks.current.has(task.id)) return
            pendingTasks.current.add(task.id)
            if (!task.done) haptics.itemCompleted()
            toggleTask({
              groupSlug: group.slug,
              taskId: task.id as Id<'tasks'>,
              today,
              withSubtasks,
            })
              .then((done) => {
                // A repeating task moved on: the same "Next: … · Undo" as
                // in Tasks.
                if (!done) return
                showUndo({
                  message: fmt(t.tasks.repeat.completed, {
                    date: dueLabel(done.dueDate, today, locale, {
                      today: t.tasks.task.today,
                      tomorrow: t.tasks.task.tomorrow,
                    }),
                  }),
                  undo: {
                    label: t.tasks.repeat.undo,
                    onPress: () => {
                      undoCompletion({
                        completionId: done.completionId,
                        groupSlug: group.slug,
                      }).catch(() => {
                        haptics.actionFailed()
                        showUndo({ message: t.tasks.repeat.undoFailed })
                      })
                    },
                  },
                })
              })
              .catch(() => haptics.actionFailed())
              .finally(() => pendingTasks.current.delete(task.id))
          }
          const shape = { done: task.done, ...(task.repeats ? { repeat: true } : {}) }
          if (asksAboutSubtasks(shape, task.subtasks))
            askCompleteSubtasks(
              { title: task.title, subtasks: task.subtasks },
              t,
              run,
            )
          else run(false)
        }}
        hasDraft={editor.draft?.status === 'dismissed'}
        onResumeDraft={() => {
          editor.resume()
          setEditorVisible(true)
        }}
      />
      {filterSheet ? (
        <CalendarFilters
          people={data.people}
          peopleFilter={data.peopleFilter}
          onClose={() => setFilterSheet(null)}
          onPeople={savePeople}
        />
      ) : null}
      {management ? (
        <CalendarManagementSheet
          groupSlug={group.slug}
          timeZone={group.timeZone ?? deviceTimeZone()}
          calendars={data.calendars}
          hiddenCalendarIds={data.hiddenCalendarIds ?? []}
          groupName={group.name}
          overlays={data.overlays}
          onOverlay={(kind, on) => {
            void setPreferences({
              groupSlug: group.slug,
              overlays: { [kind]: on },
            })
          }}
          onVisibility={(id, visible) => {
            void visibility({
              groupSlug: group.slug,
              calendarId: id as never,
              visible,
            })
          }}
          onCreated={(id) => editor.changeField('calendarId', id)}
          onClose={() => setManagement(false)}
        />
      ) : null}
      <AddEvent
        key={userId ?? 'signed-out'}
        calendars={writable}
        people={data.people}
        date={activeDate}
        hidden={composerHidden}
        open={composerOpen}
        onOpenChange={setComposerOpen}
        onAllDetails={openDetails}
      />
      {editorVisible && editor.draft?.status !== 'dismissed' ? (
        <CalendarEditor
          controller={editor}
          people={data.people}
          calendars={writable}
          onCreateCalendar={() => setManagement(true)}
          onClose={() => setEditorVisible(false)}
        />
      ) : null}
      {undoToast}
    </>
  )
}
