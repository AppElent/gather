---
type: contract
description: Read when changing what completing a task with subtasks does, when the apps ask "Complete all" or "Only this", how turns at a chore pass on or are counted, how a repeating task is completed only once, or how a linked Todoist task is deleted or assigned.
version: 1.4.0
status: current
---

# Tasks

Completing a task that still has open subtasks, on the web and the phone. The
question comes from the [tasks design](../../designs/tasks/)
§4 (APP-304); the web gained "Only this" in APP-820, and APP-940 settled the
repeating case below.

## Behavior

- **A one-off task with open subtasks asks first.** "Complete all" checks the
  open subtasks with it, "Only this" leaves them open, Cancel changes nothing.
  Both apps decide whether to ask with one helper,
  `asksAboutSubtasks` in `packages/core/src/subtasks.ts`.
- **A repeating Gather task does not ask.** Completing it moves it on to its
  next occurrence and reopens all its subtasks, whichever answer would have
  been given, so the question would be a lie. Every occurrence starts with its
  subtasks open. Undoing the completion puts back the subtasks that were
  checked before it (`convex/tasks.ts`, `toggleDone` and `undoCompletion`).
- **A linked Todoist task asks without "Only this" unless it repeats.** Todoist
  completes a one-off task's subtasks with it, so only "Complete all" and
  Cancel are offered (APP-448). A repeating Todoist task stays open in
  Todoist, so it offers both answers.
- **"Complete all" is not drawn as destructive.** It can be undone, so it uses
  the primary button on the web and the default alert button on the phone; red
  (`buttonClass.secondaryDanger`) is for destructive actions, and the tasks
  design gives `danger` only to Delete task.

## Turns at a chore

A repeating task on a chores list can have **Turns** (APP-1089): the Members
who take turns at it, in order, in `tasks.rotation`.

- **Completing an occurrence passes the turn.** `completeOccurrence` in
  `convex/lib/taskRepeat.ts` is the one path every client and the MCP server
  complete through, so the turn passes the same way everywhere. The next turn is
  the Member after whoever completed it (so doing someone else's turn counts);
  if the completer is not taking turns, the Member after the assignee. Members
  who left the Group are skipped (`nextTurn` in `packages/core/src/chores.ts`).
- **The new assignee is told**, as any assignment, unless they completed it
  themselves.
- **Undo gives the turn back**, from `taskCompletions.turn`; a previous
  assignee who left is not restored.
- **The new assignee is the only one told.** An update that completes a chore
  and gives it to someone in one write tells only whoever has it afterwards.
- **Undo gives the turn back only while nobody changed it by hand.** Any
  assignment by hand since the completion leaves the assignee as it is, even
  one back to the same Member, and for every undo after it: the task counts
  hand assignments (`handAssignments`) and a completion keeps the count it saw.
- **A retried completion hands nothing on.** An update whose `occurrence` has
  already moved on is a retry: its done, due date, repeat and assignee are
  dropped before anything is applied (`withoutStaleCompletion`), also when the
  repeat was stopped in between. Its other fields still apply.
- **Turns are set in both apps** (APP-2204): the phone's Turns sheet and the
  web task panel's Turns row, on a chores list only. Both say who takes the
  next turn with one helper, `turnsValue` in `packages/core/src/chores.ts`.
- **Turns are a repeating chore's on a chores list.** Setting Turns
  (`tasks.setRotation`) is refused outside a chores list (`not-chores-list`),
  on a chore that does not repeat (`turns-need-repeat`) and on a subtask;
  stopping them works anywhere. Moving a chore off a chores list or dropping
  its repeat ends its turns; the assignee stays. A chore with nobody on it, or
  with an assignee who is not taking turns, goes to the first of them.

## One occurrence, one completion

APP-2204. Every repeating task, chore or not, with or without turns.

- **Each client names the occurrence it completes.** A tick (`toggleDone`)
  and a completing `update` carry `occurrence`: `occurrenceOf` in
  `@gather/core/task-repeat`, the due date and the task's `round` (how many
  times an occurrence was completed or undone, only ever up), as
  `2026-11-20#3`. A due date alone is not enough: an early after-done
  completion and an undo both bring back a date seen before. The web (Tasks,
  Groceries, the baby checklist), the phone (Tasks, Chores, Calendar, the
  grocery outbox), a reminder's Done button and the MCP server (`list_tasks`
  gives it, `update_task` and the task list view send it) send it.
- **A tick for an occurrence that has moved on does nothing.** Two phones
  that tick before either sees the other's change write one completion, move
  the due date once and pass the turn at most once; the second gets `null`
  and its screen catches up. The next occurrence stays open to complete. It
  is checked first, against the task as it was: a stale tick does not close a
  task whose repeat was stopped since, never opens one closed since, and an
  `update` that completes and moves the date in one write completes the
  occurrence it named. The grocery outbox replays a check the same way.
- **A bare due date** (or null), as installed apps and the watch send, is
  checked against the due date alone, as before. **No occurrence**, as older
  apps send, completes whatever occurrence is open.

## Who did what

APP-2204. The phone's Chores Module opens **Who did what** from a pill beside
the list pill: for the list on screen, how many occurrences of its repeating
chores each Member completed in the last four weeks (`SHARE_PERIOD_DAYS`),
most first, with the dates counted (`chores.shares`).

- **A completion counts for whoever did it**, also when it was someone else's
  turn. It reads `taskCompletions`, so an undone completion no longer counts
  and a one-off chore, which records no completer, is not counted.
- **Only that list in that Group.** It reads all the Group's completions in
  the period (`by_group_and_completed_on`), none left out, and counts those of tasks on the list
  now: a chore's history goes with it when it moves, as its completion
  history does. Other lists and other Groups are not counted; a list that is
  no chores list answers nothing.
- **No completions says so** rather than showing an empty list.

## Deleting a linked Todoist task

APP-753. Delete on a linked Todoist task deletes it in Todoist, with its
subtasks, on the web and the phone. The confirm says Todoist deletes it too.

- **It needs Todoist's `data:delete` scope.** A new connection asks for
  `data:read_write,data:delete` (`TODOIST_SCOPES` in
  `convex/lib/taskProviders/todoist.ts`) and records it on the connection
  (`integrationConnections.scopes`). A connection made before that has no
  `scopes` and keeps reading and writing.
- **An older connection is told to reconnect, not stopped.** Its lists stay
  writable. Delete explains that Todoist has to be reconnected in the group's
  settings, and sends nothing; group settings on the web shows the same note
  and a Reconnect button. `writeTask` refuses it with `reconnect-to-delete`,
  not `reconnect`, because `reconnect` makes the whole list read-only.
  Reconnecting replaces the token on the same connection, so its lists keep
  their place.
- **It stays in the app.** A connected app may not delete a linked task
  (ADR-0046).

## Who a linked Todoist task is given to

APP-405, APP-875. On a shared Todoist project a task can be given to a Member
whose Todoist address matches theirs, or the account that connected it.

- **It can be chosen when the task is made.** The phone's composer and both
  apps' quick add read `@Member` on a linked list only for the Members in its
  project (`quickAddScope`); the composer's Who chip offers the same Members.
- **Someone who is no Member can always be taken off.** Where no Member is
  recognised, the Who row still opens for a task someone has, with Nobody as
  its one choice (`canChooseAssignee`).
- **Both apps say why the Who row is off,** under the row
  (`tasks.assignee.unavailable`).
- **The people never hold the list back.** `getTasks` gives up on them after
  `PEOPLE_WAIT_MS` and loads the tasks without them; a failed read of the
  connection's own account keeps the project's people.

## Not done

- Asking "Only this" on a repeating Gather task. It would need a Convex change
  so the subtasks could stay checked across occurrences (APP-940 triage, 27
  November 2026).

## Acceptance

- `packages/core/src/subtasks.test.ts` (`asksAboutSubtasks`): a repeating task
  does not ask.
- `src/components/tasks/TasksPages.test.tsx`: "a repeating Gather task does not
  ask", and the linked-task cases.
- `convex/subtasks.test.ts` ("a repeating parent"): each completion reopens the
  subtasks for the next occurrence, and undo restores them.
- `convex/choreTurns.test.ts`: completing passes the turn after the completer,
  skips a Member who left, tells only the final assignee, and undo restores it
  unless reassigned by hand since; a move off the list or a dropped repeat ends
  turns.
- `convex/choreCompletions.test.ts`: two phones ticking one occurrence of a
  fixed and an after-done repeat, with and without turns, write one
  completion, move once, pass the turn once, leave the next occurrence open
  and count once in Who did what; Who did what leaves out other lists, other
  Groups and days outside the period.
- `src/components/tasks/TasksPages.test.tsx` ("turns at a chore"): the web sets,
  changes and stops turns and ticks with the occurrence.
- `convex/linkedTasks.test.ts` ("a delete (APP-753)"): an older connection is
  refused with `reconnect-to-delete` and still writes; a granted one deletes in
  Todoist; a connected app is refused.
