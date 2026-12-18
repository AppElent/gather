# Recepten met beeld, ronde 1 (APP-1258)

[Issue](https://linear.app/appelent/issue/APP-1258) · [Studie](photos_round1.html) (download en open in een browser)

**Status: goedgekeurd, variant A (18 dec 2026).** Zie [photos_final.md](photos_final.md). Geen datamodelwijziging. De gerechten zijn getekende plaatshouders voor echte foto's.

## De keuze: wat toont een recept zonder foto?

| | A · Letter op de keukentint (advies) | B · Letter in vier tinten | C · Keukentegel, zoals nu |
| --- | --- | --- | --- |
| Herkennen in de lijst | Eerste letter | Letter en kleur | Alleen de titel |
| Nieuwe kleuren | Geen | Zes per thema | Geen |
| Regel "nooit een plaatshouder" (web-shell, 23 nov) | Vervalt voor recepten | Vervalt voor recepten | Blijft |

![Licht](photos_round1/placeholder-light.png)

[Donker](photos_round1/placeholder-dark.png). Contrast letter op tint: A 4,2:1 licht en 8,0:1 donker; B minstens 5,0:1.

De letter komt uit de titel, dus telefoon, web en MCP tonen hetzelfde zonder iets op te slaan. Begint de titel met een cijfer of emoji, dan telt de eerste letter erna; zonder letter blijft de keukentegel. A gebruikt `kitchen.text` op `kitchen.wash`. De regel dat groepstekst nooit op `wash` staat, krijgt daarvoor één uitzondering: deze grote letter. Op een `wash`-vlak (Start, receptkop) staat de letter op `surface`.

## Wat verder verandert

| Scherm | Verandering |
| --- | --- |
| Receptpagina | Foto, kerngegevens, ingrediënten, stappen, voedingswaarde (ingeklapt), over dit recept. Tijd komt bij de kerngegevens. |
| Over dit recept | Beschrijving, wie het toevoegde en de bron. Een recept heeft geen apart notitieveld; de beschrijving vervult die rol en verhuist dus van boven naar onder. |
| Web, `⋯`-menu | "Verplaatsen of delen…" opent het huidige paneel als venster, met dezelfde weigeringen. Verwijderen verhuist mee van onderaan de pagina. Alleen voor wie het recept mag wijzigen. Bewerken wordt op elke breedte het ronde potlood, zodat de titel ruimte houdt. |
| Web, lijst | Tijd erbij in alle drie weergaven. De lijst blijft standaard. Banner zonder foto krijgt geen verloop over de letter. |
| Telefoon, lijst | Rij met tags, meest gebruikt eerst. Meer tags kiezen mag: je ziet recepten die ze allemaal hebben. "Wis" zet alles uit. Tijd staat naast de sterren. |
| Start, Maaltijdplanner, Zoeken, MCP | Dezelfde foto of letter. MCP toont de letter klein naast de titel, niet als groot vlak. Een los ingetypte maaltijd is geen recept en houdt zijn eigen teken. |

## Schermen

Telefoon: [lijst](photos_round1/phone-list.png) · [gefilterd, donker](photos_round1/phone-list-filtered.png) · [niets gevonden](photos_round1/phone-list-empty.png) · [recept](photos_round1/phone-recipe.png) · [recept, onderkant](photos_round1/phone-recipe-end.png) · [zonder foto, donker](photos_round1/phone-recipe-nophoto.png)

Web: [recept met menu](photos_round1/web-recipe.png) · [donker](photos_round1/web-recipe-dark.png) · [390 px](photos_round1/web-recipe-390.png) · [verplaatsen of delen](photos_round1/web-share.png) · [lijst](photos_round1/web-list.png) · [raster](photos_round1/web-grid.png) · [banner, donker](photos_round1/web-banner.png)

Elders: [licht](photos_round1/elsewhere-light.png) · [donker](photos_round1/elsewhere-dark.png)

## Gedrag en grenzen

- Laden, fouten, een lege verzameling en een recept dat je alleen mag lezen blijven zoals nu.
- Grote tekst: tags en kerngegevens breken af of stapelen. De letter groeit niet mee, want hij is versiering en de titel staat ernaast.
- De tagrij verdwijnt als geen enkel recept een tag heeft. Een tag die niet meer bestaat, filtert niet meer.
- De melding over verouderde voedingswaarde staat bij de voedingswaarde en klapt die niet dicht.
- [APP-1257](https://linear.app/appelent/issue/APP-1257) zet de portiekiezer naast de kop Ingrediënten; die past in deze volgorde.
- Het web filtert op één tag tegelijk en blijft dat doen.
