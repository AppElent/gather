# Noodpakket

[Goedgekeurde studie](noodpakket_final.html) · [Bouwspecificatie](noodpakket_final.md) · [Besluit van 12 december 2026](https://helm.appelent.nl/i/js79ky2zdepwzy4dv098ggpkm58kzy71)

## Ronde 1

[APP-1625](https://linear.app/appelent/issue/APP-1625) · [Datamodel en bouwvolgorde](APP-1625-data-model.md) · [HTML-studie](noodpakket_round1.html) · [Routes](flows.html)

**Advies voor het huishouden**
Open met de checklist en laat erboven zien welke verpakkingen aandacht vragen. Een tijdlijn als start zou de radio zonder datum uit beeld duwen. Tik op Eerst controleren voor de volgorde. Het doel is van het huishouden. Alle getallen hieronder zijn fictieve invoer.

![Voorraad en aandachtspunten](round1/home-light.png)

[Donker](round1/home-dark.png) · [Kleine telefoon in het Engels](round1/home-en.png) · [Grote tekst op 320 px](round1/large-en.png) · [Eerste keer](round1/empty-light.png)

## Een fles uit de reserve halen

Het is 12 december 2026. De familie heeft twee partijen water van elk 6 L. Het eigen doel is 12 L. De oudste partij staat in de trapkast. Op het etiket staat 18 december. Bij zeven dagen vooraf verschijnt die partij vanaf 11 december bij Controleren.

[Partijen](round1/water-light.png) → [Trapkast](round1/batch-light.png) → [2 L uitnemen](round1/take-light.png)

![Na het uitnemen ontbreekt 2 liter](round1/out-light.png)

**Boodschappen blijft een afzonderlijke keuze.** Kies een lijst en bevestig of sla dit over. Afvinken, opnieuw proberen en nog een keer openen verhogen de voorraad nooit.

[Bevestiging](round1/confirm-light.png) · [Op de lijst, nog steeds 10 L](round1/list-light.png) · [Nieuwe verpakking registreren](round1/replace-light.png)

![Na aanvullen drie aparte partijen](round1/done-light.png)

**De oude 4 L houden hun eigen datum.** De 6 L in de berging komen op 28 maart aan de beurt. Voor de nieuwe 2 L met THT 20 oktober is dat 13 oktober 2027. De bestaande melding voor de eerste partij gaat geen tweede keer af.

![Controleren in volgorde, met rijst apart](round1/after-dark.png)

## Wat als er iets verandert?

- [Bonen met verstreken datum](round1/food-light.png) blijven fysiek meetellen. Alleen controleren of corrigeren. [Rijst zonder datum](round1/rice-light.png) staat apart. [Radio](round1/radio-light.png) heeft geen houdbaarheidsdatum.
- [Eigen artikel](round1/new-light.png) → [partijtelling corrigeren](round1/edit-light.png). De vaste eenheid staat bij de invoer. [Lang indrukken](round1/menu-light.png) geeft dezelfde acties als de detailpagina. Geen bulkactie of automatische afboeking.
- [Sam was eerder](round1/conflict-dark.png). Toon Sams 5 L naast de voorgenomen uitname van 2 L. Annuleren bewaart 5 L. Na opnieuw beoordelen en bevestigen resteert 3 L.
- [Termijn en eigen meldingen](round1/settings-light.png) · [Toestemming geweigerd](round1/denied-light.png). De datumlijst blijft bruikbaar. Instellingen via de module en via Instellingen → Modules.
- [Laden](round1/loading-light.png) · [Verversen](round1/refresh-light.png) · [Fout](round1/error-light.png) · [Offline](round1/offline-dark.png). Laat de laatste stand staan tot de server antwoordt.
- [Toetsenbord](round1/keyboard-light.png) · [Ongeldig](round1/invalid-light.png) · [Bezig](round1/pending-light.png) · [Mislukt](round1/failed-dark.png) · [Concept afsluiten](round1/draft-light.png). Sluit schoon direct, vraag bij wijzigingen. Houd bij falen de invoer vast.

## Samen plannen op het web

[Web in licht](round1/web-light.png) · [Web in donker](round1/web-dark.png)

Op een breed scherm staan doelen en controledatums naast elkaar. Op een smal scherm volgen ze elkaar. Advies is eerst de telefoon, daarna dezelfde acties op het web in een apart besluit en aparte opdracht. Het [datamodel](APP-1625-data-model.md) beschrijft de afhankelijkheden.

## Leeswijzer

De afbeeldingen zijn direct te bekijken op GitHub. Download de zelfstandige HTML en open die in een browser voor het klikpad Water → Trapkast → Uit noodpakket halen → Naar Boodschappen → Op lijst zetten → Voorraad aanvullen → Bewaar. Onderaan staan voorbeeldkeuze, taal, thema, grotere tekst en Reset. Andere voorbeelden zijn losse schermstudies. De simulatie bewaart geen gegevens en verstuurt geen meldingen.

De [boodschappenstudie](../groceries/waiting-repeats_final.md) levert de rustige rijen en de aparte datumsectie, [module-instellingen](../module-settings/module-settings_final.md) de twee ingangen, [dagelijkse meldingen](../notifications/daily-pushes_final.md) de persoonlijke keuze en [webshell](../web-shell/web-shell_final.md) de gedeelde vormgeving. Home-tint op WashHeader en Button, InsetList voor detailregels. Geen nieuwe tokens.

In de app opent een rij een detailpagina. Terug herstelt de lijstpositie. Editoren gebruiken de native navigatiebalk, Android Back sluit eerst het toetsenbord. Grotere tekst mag doorlopen. Geef schermlezers naam, aanwezig, doel, tekort, datumsoort en controledag in woorden. Kondig wijzigingen aan zonder de focus te verplaatsen. Gebruik standaardovergangen met verminderde beweging. De studie toont HTML-weergaven. Toestelgedrag, serverconflicten, meldingen en offline herstel moeten in de bouw worden getest.

## Controle op de telefoon · 15 december 2026

De [iOS-checklist](runtime/ios-home.png) van het lokale voorbeeldhuishouden
begint met twee partijen van 6 L. Na uitname van 2 L uit de eerste partij
[ontbreekt 2 L](runtime/ios-shortage.png). Ook na [bevestiging van de
boodschappenregel](runtime/ios-listed.png) blijft er 10 L over.
De [nieuwe partij](runtime/ios-replenished.png) heeft als etiketdatum
13 januari 2027. De drie partijen tellen weer op tot 12 L.

Op Android toont [dezelfde groep](runtime/android-home.png) het nieuwe saldo.
[De datumlijst](runtime/android-dates.png) zet de nieuwe controledag van
6 januari tussen die van de twee eerdere partijen. De rijst staat apart.
De schermen gebruiken voorbeeldgegevens. Dit huishouden verstuurt geen pushes.
