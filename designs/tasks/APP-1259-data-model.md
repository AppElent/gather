# APP-1259 data model: an optional due time on tasks

Approved on 18 December 2026 by Eric ("Akkoord", Helm), including the quick
add reminder. Built in APP-1259.

One new optional field on `tasks`. No new table, index, migration or backfill.

## `tasks` (changed)

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `dueTime` (new) | `v.optional(v.string())` | no | `HH:MM`, 24-hour, on the Group's clock. Absent means all-day, which is every task from before. Never stored without `dueDate`. |

`dueDate` stays a plain `YYYY-MM-DD`. A single timestamp was rejected: installed
apps read `dueDate` as a day, `by_list_and_due` ranges over it, and an all-day
task has no moment.

```mermaid
erDiagram
  groups ||--o{ taskLists : has
  taskLists ||--o{ tasks : holds
  tasks {
    string dueDate "optional, YYYY-MM-DD"
    string dueTime "new, optional, HH:MM on the Group's clock"
    object reminder "unchanged: date, time, timeZone, userId"
  }
  tasks ||--o| scheduledNotifications : "one reminder send, as now"
```

## Rules

| Case | What is stored |
| --- | --- |
| `dueTime` sent for a task that has, or is getting, a due date | The time, checked as `HH:MM`. |
| `dueTime` sent without a due date | Refused. Quick add fills in the day first. |
| `dueTime: null` | Time cleared, the task is all-day again. |
| `dueTime` not sent (every installed app) | Time untouched, also when the date moves. |
| `dueDate: null`, from any build | Date and time both cleared. |
| A repeating task is completed, or that is undone | The date moves, the time stays. `taskCompletions` is unchanged. |
| A subtask | Has its own time; it stays when the parent's dates shift. |
| A grocery item | Never has a time. Moving a task to a grocery list drops it. |

**Overdue:** a timed task is overdue once the Group's clock is past its minute.
An all-day task is overdue from the next day, as now. A Group without a time
zone keeps today's fallback: the device's zone in the apps, the Netherlands on
the server.

## Reminders

`tasks.reminder` keeps its shape and stays one per task, under the one key
`task:<id>:reminder`. So two notifications for one minute cannot happen.

- **At due time** stores an ordinary reminder on the due date and time, in the
  Group's zone. Adding a time in an editor sets no reminder.
- A reminder that equals the old due moment follows a changed due time. Any
  other reminder stays at the moment somebody chose. Clearing the time leaves
  the reminder where it is.
- **Typing a time in quick add** ("morgen 14:00") already sets a reminder today.
  Proposal: it now sets the due time and keeps setting that reminder, so nobody
  who relies on it silently stops getting one. The chip can be removed as now.

## API shapes (all additive, all optional)

| Where | Change |
| --- | --- |
| `tasks.add` | `dueTime?: string` |
| `tasks.update`, linked `update` | `dueTime?: string \| null` |
| Linked `create` (`linkedTaskWriteValidator`) | `dueTime?: string` |
| Task results: lists, smart lists, search, calendar overlay, TV, `/watch/v1` | `dueTime` beside `dueDate` |
| MCP `create_task`, `update_task`, `list_tasks` | `dueTime`; null clears it on update |

## Linked lists

Linked tasks are not stored in Gather, so nothing changes in the database.

- **Todoist:** a due datetime is read as date and time on the Group's clock, and
  written back as a datetime. A fixed time zone and a repeat in Todoist are kept.
- **Notion:** a date property with a time is read as date and time. Gather cannot
  write to Notion lists at all (`capabilities.write` is false, ADR-0021), so
  "Add time" is not shown there. The issue's "read and written" for Notion
  therefore becomes "read".

## Existing data and installed apps

- Existing tasks are untouched and stay all-day.
- An installed older app shows a timed task as all-day on its date. Its edits
  never send `dueTime`, so they leave the time alone.
- In an older app, deleting a timed task and undoing it makes it all-day: the
  old app adds it again without the time.
- **Data export:** the field goes out with the task row.
- **Group and account deletion:** the field goes with the task row.
- **Rollback:** while no task has a time, removing the code and field is safe.
  After that, keep the optional field in the schema and roll back only the code.
