# Shared costs pots on the web, with "Where it went": final (APP-1254)

Approved on 18 December 2026 by Eric ("Goedkeuren"), as drawn in round 1.

- **Study:** [`web-pots_round1.html`](web-pots_round1.html), screenshots in
  [`web-pots_round1/`](web-pots_round1/), also as a
  [Claude Artifact](https://claude.ai/artifact/FGB1ozQrHizZCuv2Rs6Sv4). Round 1
  is the final round: no second round was needed.
- **Builds on:** the shared costs study ([`shared-costs_final.md`](shared-costs_final.md)),
  the phone's pot screens, and the web's list-detail pattern (`ListDetailLayout`).

## What was approved

- `/shared-costs` opens on the pot list: open pots first, then closed, each
  with your balance. "Split once" (the calculator) moves to a row under the
  list and saves a closed pot.
- The pot page is a list-detail page with breadcrumbs. The list holds the
  expenses by date. The panel shows the summary (hero, balances, "Where it
  went") when nothing is open, or the expense editor.
- The expense editor has a category picker over `POT_CATEGORIES`, the three
  split modes, a receipt photo with "Read receipt" (which also suggests a
  category), and Delete with a confirmation. Closing with unsaved changes asks
  first.
- Settle up is a dialog with the fewest transfers, "Mark paid" and Undo.
- **Where it went**, on phone and web: bars per category and per month in
  `--money-text`, under the balances. Settlements never count. Month bars are
  hidden when every expense falls in one month; more than six months show the
  latest six with "Show all".
