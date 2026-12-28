---
name: manage-tasks
description: Use when the user wants to add, check off, reschedule, assign or review tasks and task lists in Gather.
metadata:
  version: "3"
  access: write
---

# Manage tasks

1. Pick the Group (`list_groups`).
2. Call `list_task_lists` for the Group's lists. A list kept in Notion or
   Todoist is listed, but its tasks are not readable or writable here.
3. Call `list_tasks` with the list's id to read its tasks. To show the user a
   list they can check off and add to, call `show_task_list`.
4. Write:
   - `create_task_list` for a new list.
   - `create_task` for a new task. Pass `parentTaskId` to make it a subtask of
     a task on the same list (one level deep). On a grocery list, put the
     amount in `quantity` and `unit` and only the product in `title`.
   - `update_task` to rename, reschedule, assign, or mark a task done
     (`done: true` sets it; it does not toggle). On a repeating task, pass
     `occurrence` exactly as `list_tasks` gave it (not the `dueDate`), so a
     retry, or a completion someone else made first, does not complete it
     twice.

## Rules

- Due dates are the Group's local days, `YYYY-MM-DD`; resolve "tomorrow" from
  `get_current_user` and the Group's `timeZone`.
- Assign a task by a Member's name (`assignee`), from `members` in
  `list_task_lists`; `null` clears it. A name that is not one Member of the Group is refused.
- Give every create call a fresh `idempotencyKey` (a UUID). Reuse a key only to
  retry that same create after an error, so a retry does not add a second task.
- Add or change only what the user asked for. Confirm a batch of new tasks
  with the user before creating them.
- You cannot delete a task or a list. Tell the user to delete it in Gather.
