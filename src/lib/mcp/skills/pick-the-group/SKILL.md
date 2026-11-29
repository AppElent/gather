---
name: pick-the-group
description: Use at the start of any Gather request, to choose which Group (household, club) to read or write in, and whenever the user has several Groups and has not said which.
metadata:
  version: "1"
  access: read
---

# Pick the Group

Everything in Gather belongs to one Group. There is no current or default
Group for an agent: the user names it, or you ask.

1. Call `list_groups`. Each Group has an `id`, a `name`, the user's `role`,
   and a `timeZone` when one is set.
2. One Group: use its `id`.
3. Several Groups: use the one the user named ("our house", "the club").
   When it is unclear, ask the user which one. If `groupId` is optional on the
   tool you are about to call, you may leave it out instead: Gather asks the
   user to pick a Group itself and then runs the call.
4. No Groups: the user has not opened Gather yet, or is in no Group. Tell them
   to open Gather; `get_current_user` shows `hasGatherAccount`.

Pass the `id` as `groupId` to every other tool. Never pass a Group's name or
invent an id. "Group not found" means the id is not one of the user's Groups:
call `list_groups` again.

Ids inside a Group (recipes, task lists, tasks, notes, calendars, events) come
from that Group's list tools. A record from one Group is not found from another.
