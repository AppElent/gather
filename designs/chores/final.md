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

- A web Chores view (APP-2204 kept web chores in Tasks).
- Turns on a chore that does not repeat.

## The second slice (APP-2204)

- **Turns on the web**: a Turns row in a chore's panel in web Tasks, with the
  phone sheet's Members, numbers and Stop taking turns. Both apps say who is
  next with the same helper.
- **Who did what** on the phone: a pill beside the list pill opens a sheet
  with each Member's completions of the list's repeating chores in the last
  four weeks, the dates named, covering counted for whoever covered.
- **One completion per occurrence**: a tick names the occurrence it
  completes, so two phones ticking the same chore complete it once.
