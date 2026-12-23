# Meal planner: the week reads at a glance: final (APP-1260)

Built straight from the issue. No design card was needed, because no choice in it was both open and hard to change. Screenshots of the build are on the [`pr-assets/app-1260`](https://github.com/AppElent/gather/tree/pr-assets/app-1260/app-1260) branch. They were taken on 24 Dec 2026 against the local Sample household.

## Decisions

- **Counting dinners.** `dinnersPlanned` in `packages/core` counts dinners only, over the days with dinner enabled, and gives `{ planned, total }`. A dinner planned on a day with dinner off is not counted, so "N of total" can never pass the total. When the planned count reaches the total, the header reads "Week planned" with a check.
- **Folding open evenings.** Only days from today on fold. A run needs two or more days in a row with dinner open and every shown slot empty. A day with a planned lunch does not fold, because folding would hide that lunch. A single open day stays a normal day card.
- **Plan these.** Tapping it opens Plan my week with just those days (and dinner) selected, so the household still sees the cost and can add a wish. It does not propose meals straight away.
- **Who eats.** The coins show the Member's photo when there is one, and the initial when there is not. The "Who eats" label appears on the first shown day only. The phone keeps the coins. The web grid keeps its people count, because coins on every cell made the grid busy.
- **Done state.** The check uses `--kitchen-text`. On the phone there is one success haptic and a VoiceOver announcement, only when the week becomes planned while you watch, never when you open a week that is already planned. A scale pop runs on both apps, and never under Reduce Motion. The phone has `DoneCheck` and `useDoneMoment` in `apps/mobile/src/ui/done-state.tsx`, and the web has them in `src/components/app/DoneState.tsx`, ready for APP-1255.
- **Web layout.** From 1024 px the WeekGrid columns stay, with one dashed bar above them: "N evenings open · days · Plan these". Below 1024 px the web shows the phone's list, with the folded card.

## Screens

| File | What it shows |
| --- | --- |
| `web-1280-this-week.png` | 6 of 7 dinners, one open evening in the bar, thumbnails or initials, and cook times. |
| `web-1280-next-week.png` | An empty week: "0 of 7" and all seven evenings in the bar. |
| `web-1280-week-planned.png` | "✓ Week planned", with no bar. |
| `web-800-folded.png` | Below 1024 px: one folded card with chips for each day. |
| `web-800-day-expanded.png` | Wednesday tapped: the fold splits into 2 + Wed + 4. |
| `web-800-plan-these.png` | Plan these opens Plan my week on Thu to Sun, dinner only. |
| `ios-se-light-top.png` | iPhone SE: "✓ Week planned", "Who eats" on Monday. |
| `ios-se-light-open.png`, `ios-se-dark-open.png` | iPhone SE: seven evenings folded, light and dark. |
| `ios-se-light-day-expanded.png` | Wednesday unfolded between two folds. |
| `ios-se-light-plan-these.png` | Plan my week on Mon and Tue, dinner only. |

The core tests cover days with dinner off (two days off gives "2 of 5"). The Sample household has dinner on every day, so no screenshot shows them.
