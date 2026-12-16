# iPhone-widgets: ontwerpstudies

## Vanavond, Boodschappen en Vandaag, ronde 1 (APP-1256)

[Issue](https://linear.app/appelent/issue/APP-1256) · [Studie](iphone_round1.html) (download en open in een browser; bovenaan kies je een bord)

**Status: voorgesteld op 16 december 2026, wacht op goedkeuring.** Geen datamodelwijziging.

| Vraag | A (advies) | B |
| --- | --- | --- |
| Achtergrond | Neutraal, kleur alleen op het tegeltje, zoals in de app | De lichte kleur van het onderdeel |
| Gevolg | Rustig naast andere widgets, leest overal hetzelfde | Sneller te vinden, wijkt af van de kleurregels |

![Variant A](iphone_round1/licht.png)

[Donker](iphone_round1/donker.png) · [Getint](iphone_round1/getint.png) · [Variant B](iphone_round1/variant-b.png) · [Toegangsscherm](iphone_round1/toegangsscherm.png) · [Staten](iphone_round1/staten.png)

### Formaten

- **Beginscherm:** klein en middel voor alle drie.
- **Toegangsscherm:** een rechthoek voor alle drie, en een rondje voor Boodschappen. Het rondje toont alleen de tijd, omdat "Bijgewerkt" er niet in past. Geen regel boven de klok: daar past de tijd van bijwerken niet naast de inhoud.

### Gedrag

- **Groep:** de huidige groep van de app. De naam staat onderin de middelgrote widget als je in meer groepen zit.
- **Twee dagen:** de app bewaart vandaag en morgen, zodat de widget na middernacht de juiste dag toont. Daarna volgt "Open Gather". Afspraken die voorbij zijn verdwijnen vanzelf.
- **Vandaag:** eerst afspraken op tijd, dan taken, te laat eerst. Het avondeten staat alleen in Vanavond.
- **Boodschappen:** de lijst die je het laatst in Gather opende, met de naam erbij.
- **Bijgewerkt:** ouder dan 6 uur wordt vet, donker en krijgt een klokje. Geen rood: dat betekent in Gather "te laat". De vorm blijft leesbaar in een getinte widget.
- **Niet beschikbaar:** uitgelogd, geen groep, net gewisseld, onderdeel uit of te oud: "Open Gather". Nooit een 0 of een lege lijst.
- **Tikken, middel:** elke rij opent zijn afspraak, taak of recept. Bij Boodschappen opent alles de lijst. Een maaltijd zonder recept en "Nog niets gepland" openen de maaltijdplanner op die dag.
- **Tikken, klein en toegangsscherm:** iOS kent daar één tikvlak. Dat opent het grootste item: het recept, de lijst of de eerstvolgende afspraak, en zonder afspraak de eerste taak.
- **Afvinken** kan niet in de widget. Daarvoor zou de widget zelf moeten kunnen inloggen.
- **Privacy:** op het toegangsscherm is de inhoud ook zonder ontgrendelen te lezen. Wie in iOS widgets op het vergrendelde scherm verbergt, ziet de inhoud pas na ontgrendelen.
- **Taal:** de tekst volgt de taal van Gather, de widgetgalerij die van iOS.
- **Geen receptfoto:** die zou apart op de telefoon bewaard moeten worden. Kan later.

### Aandachtspunten voor de bouw

- De app heeft via `expo-share-intent` al een App Group per variant (`group.com.appelent.gather<suffix>`). Voorstel: de widgets lezen een eigen map daarin. Dan krijgt alleen de widgetextensie er een recht bij.
- Nog te bewijzen op een toestel: of de achtergrondtaak een geldige sessie krijgt, en hoe vaak iOS hem uitvoert.
- Het tijdstip van bijwerken en de inlog- en groepswissel horen in de bewaarde kopie, zodat een oude kopie nooit voor een nieuwe groep doorgaat.

Bouwstenen: de kleuren uit `palette.ts` en `moduleTints.ts`, en de woorden van de [Watch-widgets](../watch/widgets_final.md). Het lettertype in de beelden benadert SF Pro Rounded.
