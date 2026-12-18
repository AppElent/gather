# Cooking from the recipe page: final (APP-1257)

Eric approved variant A in Helm on 18 Dec 2026. The servings control sits beside the Ingredients heading, and running timers sit in a dock at the bottom of the screen.

- **Study:** [`cook_final.html`](cook_final.html), which is [round 1](cook_round1.html) locked to A. Download it and open it in a browser. The bar at the bottom switches screen, theme, language and text size.
- **Not in scope:** a cook mode or step pager, synced state, unit conversion, TV (APP-649), Live Activity. No schema change.

## Behaviour

| Part | Behaviour |
| --- | --- |
| Servings | A stepper from 1 to 24, beside the Ingredients heading, starting at the recipe's servings. It scales the leading amount of each ingredient line: whole numbers, decimals with `.` or `,`, fractions, mixed numbers, unicode fractions and ranges. Other lines stay as written. The recipe itself never changes and no mutation runs. |
| No servings | A recipe without `servings` gets ½× · 1× · 2× instead of the stepper. |
| Written for | When the choice differs from the recipe, a line under the heading says what the recipe serves, with Reset. |
| Check-offs | Tapping a whole ingredient or step row ticks it, and tapping again unticks it. A row stays in place. |
| Timers | A duration in a step ("20 min", "1 uur", "1½ h") becomes a chip under the step text. A range runs for its low end. Several timers can run at once; the dock lists them, soonest first. A finished timer says so and waits for OK. |
| Kept | Servings, multiplier, check-offs and timers are kept on this device for 12 h after the last change (`gather:recipes:cook:<id>`), and never synced. |
| Phone notifications | iOS only. The first timer asks for permission through the existing pre-prompt (`ask('timer')`). A local notification fires when a timer ends with the app in the background; in the foreground the banner is suppressed and the dock shows it. If permission is denied, the dock says so and links to Settings. Android runs the timer in the app only. |
| Web | Same behaviour. The page holds a Screen Wake Lock while a timer runs and releases it when none runs. Where the API is missing, nothing changes. Below 768 px the dock floats above the tab bar, like `OutcomeBar`. |
| Groceries | Add to groceries opens at the chosen servings. With a multiplier, the recipe counts as written for 2 and wanted for 2 × the multiplier, and the subtitle reads "Recipe · 2×". |

## Copy (nl / en)

`recipes.cook` in `packages/core/src/messages/{nl,en}/recipes.ts`:

| Key | nl | en |
| --- | --- | --- |
| `servings` | {count} portie / porties | {count} serving / servings |
| `fewer` / `more` | Minder porties / Meer porties | Fewer servings / More servings |
| `writtenFor` | Recept is voor {count}. | Recipe serves {count}. |
| `reset` | Herstel | Reset |
| `startTimer` | Start timer van {duration} | Start timer for {duration} |
| `stopTimer` | Stop timer stap {step} | Stop timer step {step} |
| `timerDone` | Stap {step} is klaar | Step {step} is done |
| `notificationTitle` / `notificationBody` | Timer klaar / Stap {step} van {title} | Timer done / Step {step} of {title} |

Plus `grocery.addLines.recipeTimes` (Recept · {factor} / Recipe · {factor}) and the phone's `notifications.permission.ask.timer`.

## Bindings

| What | Where |
| --- | --- |
| Scaler, duration finder, clock, kept state | `packages/core/src/recipeCooking.ts` (`@gather/core/recipe-cooking`), which replaces `src/lib/mcp/views/ui/scale.ts` |
| Phone | `apps/mobile/src/modules/recipes/{useCook.ts,CookParts.tsx}`, `features/notifications/cook-timer.ts` |
| Web | `src/components/recipes/{useCook.ts,CookParts.tsx}` |
| testIDs | `cook-servings(-fewer,-value,-more)`, `cook-servings-reset`, `cook-multiplier-<m>`, `cook-ingredient-<i>`, `cook-step-<n>`, `cook-timer-chip-<n>`, `cook-timer-dock`, `cook-timer-stop-<n>`, `cook-timer-ok-<n>` |

## As built

Screenshots from the build, on the seeded Sample household:

[Phone, timer running](cook_final/ios-light-timer.png) · [Phone, dark](cook_final/ios-dark-cooking.png) · [iPhone SE](cook_final/ios-se-timer.png) · [Notification with the app in the background](cook_final/ios-notification.png) · [Groceries at 8 servings](cook_final/ios-groceries-8.png) · [Web, small](cook_final/web-small-light-cooking.png) · [Web, small, dark](cook_final/web-small-dark-cooking.png) · [Web, wide](cook_final/web-wide-light.png) · [Web groceries at 8](cook_final/web-groceries-8.png)
