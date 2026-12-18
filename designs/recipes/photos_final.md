# Recipes with a picture — final (APP-1258)

Approved by Eric on 18 Dec 2026 (design card, "Variant A").

- **Issue:** [APP-1258](https://linear.app/appelent/issue/APP-1258). No data model change.
- **Boards:** [`photos_round1.md`](photos_round1.md) and [`photos_round1/`](photos_round1/); the study is [`photos_round1.html`](photos_round1.html). Variant A is what shipped; B and C were not built.

## Decision

A recipe without a photo shows the first letter of its title in `kitchen.text` on `kitchen.wash`, in the box a photo would fill. Its source is `recipeInitial` in `@gather/core/recipe-look`: the first letter, upper-cased, "IJ" for a Dutch ij, and none when the title has no letter (then the kitchen tile stays). Nothing is stored, so web, phone and MCP show the same letter.

- **Contrast:** large text, so 3:1 applies: 4.24:1 light, 7.98:1 dark. This is the one exception to "group text never sits on a wash"; on a `wash` ground (the phone's recipe header) the letter stands on `surface`. `apps/mobile/src/theme/contrast.test.ts` holds it.
- **Supersedes** the web-shell rule "records without a photo show their group tile" for recipes only. Every other record keeps its tile.
- **The letter does not grow with Dynamic Type**: it is decoration, hidden from assistive technology, and the title beside it does.

## What changed

| Where | Change |
| --- | --- |
| Recipe page, web and phone | Photo → facts (time, servings) and tags → ingredients → steps → nutrition, folded to one row with kcal → "About this recipe" (description, who added it, source). |
| Web recipe header | Edit is the round pencil at every width; Move or share and Delete sit in the `⋯` menu, for whoever may edit. |
| Web `/recipes` | The compact list stays the default; every mode shows photo or letter, title, rating, time and tags. A banner without a photo has no scrim. |
| Phone Recipes | Tag chips under the summary, most used first; several chosen narrow to recipes with all of them; "Wis" clears; no match shows one sentence and "Filters wissen". Time beside the stars. |
| Meal planner, Search, MCP | The same photo or letter. MCP shows the letter small beside the title. A quick meal keeps its bolt. |

Home "Tonight" does not exist yet; [APP-1253](https://linear.app/appelent/issue/APP-1253) builds it and uses the same thumbnail.
