# Chores — the first slice (APP-1089)

User feedback GATHER-8 asked for chores. Eric: "Basis is takenlijst, maar net
als boodschappen een specifiekere implementatie." This is that slice.

## What a household gets

- **A Chores Module on the phone** (Klusjes, under Home). It shows the Group's
  Task lists of kind `chores`, one at a time, with a pill to switch lists or
  make a new one, the way Groceries shows grocery lists. The last list opened
  is remembered per Group. With no chores list yet, the Module invites you to
  make one. A chore is an ordinary Task: due date, repeat, assignee, subtasks,
  reminders all work as in Tasks.
- **Turns** (Om de beurt) on a repeating chore. In a chore's detail, "Turns"
  opens a sheet of the Group's Members; tapping them sets who takes turns and
  in which order (the number shows the order). Completing an occurrence gives
  the chore to the next Member after whoever did it, and tells them. Undo
  gives it back. A Member who left is skipped. A one-off chore has no turns:
  the row is disabled with "Make the chore repeat to take turns at it."

## Decisions

- **No new table.** Chores lists already existed as a Task list kind (with
  room icons). Turns are one optional field on `tasks` (`rotation`, user ids in
  order) and one on `taskCompletions` (`turn`, for undo). The Member whose turn
  it is, is the chore's assignee, so every client, widget, push and the web
  already show it.
- **Turns pass on the server**, in `completeOccurrence`, the one path every
  client and the MCP server complete through. The web gains turns behaviour
  without a web change; it cannot set turns yet.
- **The turn passes after whoever completed it**, not after whose turn it was:
  doing someone else's turn counts, which is the fair outcome in a household.
- **Phone only for now** (ADR-0042: the phone leads). On the web a chores list
  stays in Tasks.

## Left for later

- Setting turns on the web, and a web Chores view.
- A "fair share" view (who did how many) from `taskCompletions`.
- Turns on a chore that does not repeat.
