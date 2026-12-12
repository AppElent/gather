# Noodpakket · datamodel ter beoordeling

[Ontwerp en voorbeeld](README.md) · [APP-1625](https://linear.app/appelent/issue/APP-1625) · voorstel, geen schemawijziging

**Keuze voor Eric.** Bewaar één doel per artikel en tel de losse partijen op. Uitnemen verlaagt alleen de reserve. Wat je met de verpakking doet, bepaal je zelf. Er komt geen koppeling die automatisch in Voorraad (Pantry) schrijft. Alleen een bevestigde opdracht maakt een gewone boodschappenregel. De controledatum is een afleiding, een melding een persoonlijke keuze binnen het huishouden.

**Bestaande gegevens blijven staan.** Geen backfill, import, conversie of nieuwe standaardhoeveelheden. De uitnodigingen Water en Eten zijn lokale suggesties tot iemand een doel opslaat. Oude clients zien hun bestaande lijsten. Nieuwe optionele velden mogen ontbreken. Een apart voorraadboek met een tweede saldo zou correcties en retries ingewikkelder maken. Bewaar alleen actuele partijen plus technische ontvangstbewijzen.

```mermaid
erDiagram
  groups ||--o{ kitItems : owns
  kitItems ||--o{ kitBatches : contains
  groups ||--o{ kitCommands : deduplicates
  kitItems ||--o{ kitCommands : changes
  kitCommands }o--o| tasks : creates
  groups ||--o{ memberships : includes
  memberships ||--o{ kitNotices : receives
  kitBatches ||--o{ kitNotices : identifies
  users ||--o{ scheduledNotifications : awaits
```

Alle velden in de vier nieuwe tabellen zijn nieuw. Elk krijgt een index by_group(groupId) voor export en verwijdering. Getallen zijn eindig. Een id verwijst pas na controle van lidmaatschap en alle relaties naar een bruikbaar record.

### kitItems · nieuw

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| groupId | v.id('groups') | ja | Eigenaar |
| name | v.string() | ja | Getrimd, 1–100 tekens |
| unit | groceryUnitValidator | ja | Vaste eenheid, bijvoorbeeld l, kg, blik of stuks |
| targetMilli | v.number() | ja | Doel in duizendsten van de eenheid |
| revision | v.number() | ja | Oplopend geheel getal voor doel en elke voorraadmutatie |
| shortageId | v.string() | nee | Server-id vanaf ontstaan tekort tot herstel |
| listedShortageId | v.string() | nee | Voor welk tekort al een regel is aangemaakt |

by_group leest de checklist. Voorkom dubbel aanmaken van dezelfde startkeuze met een genormaliseerde naam en eenheid binnen de groep bij het aanmaken. Laat gelijke namen met andere eenheden apart staan. Wijzig bij bestaande partijen de eenheid nooit in plaats.

### kitBatches · nieuw

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| groupId | v.id('groups') | ja | Dezelfde groep als het artikel |
| itemId | v.id('kitItems') | ja | Bepaalt ook de eenheid |
| quantityMilli | v.number() | ja | Fysiek aanwezig, nul sluit een partij |
| place | v.string() | nee | Tot 100 tekens, leeg wordt afwezig |
| dateKind | v.union van v.literal voor bestBefore, useBy, unknown, none | ja | THT, TGT, onbekend of niet van toepassing |
| labelDay | v.string() | alleen THT en TGT | Geldige lokale YYYY-MM-DD |
| revision | v.number() | ja | Versie voor gelijktijdige wijzigingen |

by_group_item(groupId,itemId) voor details en som, by_group_day(groupId,labelDay) voor de planning. Filter lege partijen weg. Sorteer op controledag, etiketdag en id. Onbekend staat apart. Geen datum van toepassing krijgt geen signaal.

### kitCommands · nieuw

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| groupId | v.id('groups') | ja | Scope van de opdracht |
| requestId | v.string() | ja | Een willekeurige UUID per intentie, ook offline |
| fingerprint | v.string() | ja | Hash van canonieke invoer met operatie en versies |
| itemId | v.id('kitItems') | ja | Resultaat |
| batchId | v.id('kitBatches') | nee | Bij partijmutaties |
| taskId | v.id('tasks') | nee | Alleen ontvangstbewijs van de bevestigde regel, mag verdwijnen |
| revision | v.number() | ja | Toegekende artikelversie |

by_group_request(groupId,requestId) leest een eerder resultaat in dezelfde transactie. Andere inhoud met dezelfde sleutel weigeren. Alleen technische metadata, geen gebruikersnaam of tekst van de boodschappen. Bewaar in de groep zolang herbewerking mogelijk is. Bij definitieve verwijdering van de groep vervallen ook alle opdrachten.

### kitNotices · nieuw

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| groupId | v.id('groups') | ja | Groep van partij én lid |
| membershipId | v.id('memberships') | ja | Persoonlijk abonnement in deze groep |
| batchId | v.id('kitBatches') | ja | Partij |
| labelDay | v.string() | ja | Etiketdag waarvoor al een verzending is aangeboden |
| queuedAt | v.number() | ja | UTC-ms bij overdracht aan de bestaande wachtrij |

by_delivery(groupId,membershipId,batchId,labelDay) voorkomt opnieuw aanbieden, ook na een datumwijziging terug naar de oude dag. by_member(membershipId) ruimt op bij vertrek. Dit is geen bewijs dat een telefoon de push heeft ontvangen.

### groups · wijziging

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| kitLeadDays (nieuw) | v.optional(v.number()) | nee | Geheel 0–365, voorstel 7 bij ontbreken. Bestaande timeZone blijft leidend |

### memberships · wijziging

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| kitReminders (nieuw) | v.optional(v.boolean()) | nee | Alleen expliciet true activeert meldingen voor dit lid |

### scheduledNotifications · uitbreiding van de bestaande payload

| Veld | Validator | Verplicht | Betekenis |
|---|---|---|---|
| payload (gewijzigd) | notificationPayloadValidator, extra unionvariant kitReview | ja | Nieuw object met kind literal kitReview, groupId, batchId en membershipId als getypeerde ids en labelDay als v.string() |

Geen nieuwe index op bestaande tabellen. Gebruik de bestaande groeps- en lidmaatschapslookup en by_user_and_key(userId,dedupeKey). Registreer nieuw type en doel in de bestaande meldingsketen. Geen nieuwe velden op tasks, taskLists of Pantry.

## Schrijven en herstellen

1. Authenticeer via de bestaande helpers, valideer groupSlug en lidmaatschap bij elke read, write en retry. Controleer artikel, partij, gekozen boodschappenlijst en eventuele verwijzingen binnen die groep. Privé voor alle leden. Dezelfde gekeyde weigering voor ontbrekende en vreemde records. Geen uitwijk naar een andere groep. Isoleer cache en concept per account, groep en record.
2. Parseer komma of punt in core. Maximaal drie decimalen, maximaal 99.999 hele eenheden, gehele stuks en blikken. Doel, nieuwe partij en uitname positief. Correctie nul sluit af. Afwijzen bij negatieve rest, ongeldige datum, verkeerde eenheid of onveilige som. Sommeer alleen actieve partijen van dit artikel. Tekort = max(0, doel − som). Een verlopen datum verandert het fysieke aantal nooit.
3. Eén Convex-transactie leest eerst het ontvangstbewijs, dan de verwachte versies. Controleer bij uitnemen de partijversie, bij lijstbevestiging ook artikelversie, huidig tekort en shortageId. Werk hoeveelheden, versies, tekort, planning en opdracht samen bij. Bij conflict blijft de invoer zichtbaar, met de nieuwe stand en een expliciete nieuwe keuze. Geen stil overschrijven. Offline blijft het een concept. Bij een verloren antwoord dezelfde UUID terugsturen, nooit twee keer aftrekken.
4. Maak na bevestiging hoogstens één gewone regel via de bestaande boodschappenlogica op een expliciet gekozen lijst van deze groep. De eerste succesvolle transactie markeert het tekort, ook bij twee verschillende verzoeken. Geen tweede regel als de eerste is afgevinkt of verwijderd. Bij gewijzigd tekort toon de actuele stand en laat de bestaande lijst handmatig aanpassen. Pas na volledig herstel kan een nieuw tekort ontstaan. Geen automatische aankoop, geen wijziging van Pantry of van andere regels.
5. Alleen een geboekte aanvulling met eigen partij-id telt. Een correctie vervangt de waarneming op dezelfde partij. Geen automatische afvoer of uitspraak over eetbaarheid. Bij datum voorbij alleen inspectie en correctie aanbieden.

## Kalender en meldingen

Reken met kalenderdagen in groups.timeZone, trek de termijn af zonder milliseconden te tellen. Op de etiketdag staat er Vandaag, pas de dag erna Datum voorbij. Bij ontbrekende zone de bestaande lokale weergave volgen en voor een gedeelde planning eerst een groepszone laten kiezen. Voorstel voor push is 09.00 in die zone op de controledag. Is die tijd verstreken, laat de partij in de lijst zien zonder inhaalmelding.

Gebruik schedule en cancelScheduled uit convex/lib/notifications.ts met een stabiele sleutel per groep, lid en partij. Datum, hoeveelheid en termijn horen niet in die sleutel. Herplan bij gewijzigde datum, zone of termijn. Intrekken bij nul, onbekend, geen datum, afmelden, vertrek en verwijderen. Een gedeeltelijke uitname laat de bestaande planning ongemoeid. Een vervangende partij krijgt een eigen sleutel. Verwerk brede wijzigingen gepagineerd en controleer steeds de actuele instellingen.

Controleer bij afgaan generatie, lid, groep, partij, actuele dag, opt-in, mute en bestaand ontvangstbewijs opnieuw. Leg kitNotices atomair met queueDelivery vast als er een geldige overdracht is. Geen dubbele verzending vanuit de app bij retry. OS-toestemming blijft per toestel. Na weigering blijft de lijst werken. Open de juiste groep en partij via een gevalideerd doel. Geen namen of locaties in de push.

## Levenscyclus en bouwvolgorde

- Voeg alle vier tabellen toe aan GROUP_CONTENT en EXPORT_TABLES. Artikelen en partijen per groep exporteren, technische opdrachten en verzendbewijzen gemotiveerd uitsluiten zoals scheduledNotifications. Neem termijn en eigen voorkeur mee. Bij vertrek persoonlijke jobs en bewijzen opruimen, gedeelde inhoud behouden. Bij accountmerge voorkeur en bewijzen samenvoegen, niet opnieuw verzenden. Geen nieuw direct users-id. Controleer USER_REFERENCES. destroyGroup en de bestaande paginering gelden ook voor laatste lid, account en sample-reset.
- **1 · Core en Convex.** Regels, autorisatie, mutaties, planning, export, cascade en geïsoleerde Sample household-fixtures. Twee waterpartijen relatief aan de lokale dag, bonen, rijst, radio. Geen Catalog-koppeling of echte pushes. Test gelijke namen in twee groepen, vreemde ids, verkeerde eenheden, 0, schrikkeldag, zomertijd, twee schrijvers, verloren antwoord, dubbele lijstactie en annulering vóór afgaan.
- **2 · Telefoon na 1.** Registreer emergencyKit onder home in MODULES, features.ts, All, tegels, instellingen, DROP_TARGETS leeg, woorden in core en/nl en begrippen in GLOSSARY. Pas live na werkende routes. Toets hele voorbeeld met testleden, terugnavigatie, spraak, grote tekst, toetsenbord, weigering en herstart op iOS en Android.
- **3 · Web na 2 en expliciete platformkeuze.** ADR-0042 houdt nieuwe modules op de telefoon. ADR-0047 noemt er zes. Advies is een apart besluit voor een volwaardige webversie met dezelfde acties, inclusief bewerken, module-instellingen, route-eigenaarschap en Breadcrumbs. Tot die tijd geen webroute. Na uitrol op bevoegde testoppervlakken vindbaarheid, saldi en annulering controleren.
