# Recepten

## Koken vanaf de receptpagina, ronde 1 (APP-1257)

[Issue](https://linear.app/appelent/issue/APP-1257) · [Interactieve studie](cook_round1.html) (download en open in een browser; onderaan wissel je scherm, thema, taal, variant en tekstgrootte)

**Status: goedgekeurd, variant A** (Helm, 18 december 2026). Definitief: [studie](cook_final.html) · [notities](cook_final.md). Geen datamodelwijziging. Alles blijft op één scrollpagina.

| Vraag | A (advies) | B |
| --- | --- | --- |
| Waar staan de porties? | Naast de kop Ingrediënten, bij de regels die veranderen | In een eigen blok erboven, kost een extra regel |
| Waar zie je lopende timers? | In een balk onderaan, ook als je verder scrolt | Alleen bij de stap zelf |

![Tijdens het koken](cook_round1/phone-cooking.png)

[Begin](cook_round1/phone-light.png) · [Donker](cook_round1/phone-dark.png) · [Zonder porties](cook_round1/phone-multiplier.png) · [Timer klaar](cook_round1/phone-done.png) · [Meldingen uit](cook_round1/phone-denied.png) · [Grote tekst, 320 px](cook_round1/phone-large.png) · [Engels](cook_round1/phone-en.png) · [Variant B](cook_round1/phone-B.png) · [Web licht](cook_round1/web-light.png) · [Web donker](cook_round1/web-dark.png)

### Gedrag

- **Porties:** 1 tot 24. Het recept zelf verandert nooit. Bij een andere keuze staat eronder voor hoeveel het recept is, met Herstel. Zonder porties in het recept: ½×, 1× of 2×. Regels zonder getal blijven gelijk.
- **Afvinken:** tik op de hele regel. De regel blijft op zijn plek, want de volgorde van een recept telt. Vinkjes blijven 12 uur op dit apparaat. De gekozen porties ook, zodat hoeveelheden na een herstart niet stil terugspringen.
- **Timers:** een tijd in een stap krijgt een eigen knop onder de tekst. In de lopende tekst zou het tikvlak te klein zijn en botsen met afvinken. Bij 10–15 minuten loopt de timer 10 minuten. Er kunnen er meer tegelijk lopen; de eerste die afloopt staat bovenaan.
- **Meldingen:** iOS vraagt pas om toestemming bij de eerste timer. Staan ze uit, dan zegt de balk dat. Op Android loopt de timer in de app; meldingen staan daar nog niet aan.
- **Boodschappen:** start met de gekozen porties of vermenigvuldiging.
- **Web:** hetzelfde gedrag. Het scherm blijft aan zolang een timer loopt. De boodschappenknop blijft in de kop, buiten deze studie.

De studie tekent alleen wat verandert; foto, sterren, voedingswaarde en de overige knoppen blijven zoals ze zijn. Bouwstenen: de portiekiezer uit [Op de boodschappenlijst](../groceries/README.md), `InsetList` en de bestaande kleuren. Nieuw is de timerbalk.
