# Noodpakket · bouwspecificatie

Eric keurde op 12 december 2026 [ronde 1](noodpakket_round1.html) en het
[datamodel](APP-1625-data-model.md) samen goed voor [APP-1625](https://linear.app/appelent/issue/APP-1625).
De titel ‘ter beoordeling’ hoort bij het oorspronkelijke voorstel.
Het [besluit](https://helm.appelent.nl/i/js79ky2zdepwzy4dv098ggpkm58kzy71)
geldt voor [565951f7](https://github.com/AppElent/gather/tree/565951f7f78d0e329fed8d2708ef997e86cca243/designs/noodpakket).
De [definitieve studie](noodpakket_final.html) voegt alleen de verwijzing
naar die ronde en de status toe. Merge en release vragen afzonderlijke toestemming.

## Van checklist naar nieuwe partij

Open via Alles → Huis → Noodpakket. De checklist houdt ook apparatuur zonder
datum in beeld. Boven de voorraad staan partijen die controle vragen.
Een tekort en een controledatum kunnen tegelijk gelden. Toon beide in woorden.
Geef geen oordeel over veiligheid of eetbaarheid.

| Scherm in de [voorbeeldreeks](README.md) | Gedrag |
| --- | --- |
| all, empty, new, target | Water en Eten zijn suggesties. Laat het huishouden een doel en eenheid kiezen. Een eigen artikel begint met nul voorraad. |
| home, shortage, large | Toon aanwezig, doel en tekort per vaste eenheid. Open het artikel vanuit elke samenvatting. Laat lange namen en grotere tekst doorlopen op 320 px. |
| dates, food, rice, radio | Sorteer op controledag. Bonen voorbij de etiketdatum blijven meetellen en kunnen alleen worden gecontroleerd of gecorrigeerd. Rijst zonder bekende datum staat apart. Een radio zonder toepasselijke datum krijgt geen signaal. |
| water, batch, menu, edit, editOther | Toon per partij hoeveelheid, plek, datumsoort en datum. Bied dezelfde toegestane acties op de detailpagina en bij lang indrukken. Een correctie vervangt de telling. Nul sluit de partij. |
| take, confirm, replace | Uitnemen verlaagt alleen de reserve. Laat de gebruiker de boodschappenlijst kiezen en bevestigen of overslaan. Aanvullen maakt een nieuwe partij. |
| settings, denied | Deel de termijn binnen de groep. Meldingen zijn persoonlijk. Houd de datumlijst bereikbaar na geweigerde toestemming. |
| loading, refresh, error, offline | Toon bij eerste laden tijdelijke rijen, bij verversen de oude stand en bij fouten een nieuwe poging. Bewaar offline invoer als concept per account en groep. |
| keyboard, invalid, pending, failed, discard | Houd fout en actie zichtbaar, blokkeer dubbel opslaan en behoud invoer na falen. Sluit een schoon formulier direct. Vraag bij wijzigingen of de gebruiker wil doorgaan of weggooien. Android Back sluit eerst het toetsenbord. |
| conflict | Sam heeft al 1 L uit 6 L genomen. Toon 5 L en de beoogde 2 L. Annuleren bewaart 5 L. Alleen opnieuw bevestigen mag de stand naar 3 L brengen. |
| web | De brede planning zet doelen en datums naast elkaar. Op smalle schermen staan ze onder elkaar. Een webversie vereist een eigen platformbesluit. |

Test op 12 december 2026 met een fictief doel van 12 L en zeven dagen vooraf.
De partijen van 6 L hebben etiketdatums 18 december 2026 en 4 april 2027.
Na uitname van 2 L uit de trapkast resteert 4 + 6 = 10 L. Ook na bevestiging
en afvinken van de boodschappen blijft 2 L nodig. Boek 2 L met etiketdatum
20 oktober 2027. Controleer de nieuwe som van 12 L en de controledagen
11 december, 28 maart en 13 oktober in die volgorde. De eerste partij
krijgt geen tweede melding. De hoeveelheden zijn uitsluitend testgegevens.

## Bouw en toetsing

1. **Core en Convex.** Volg het [datamodel en de tests](APP-1625-data-model.md#levenscyclus-en-bouwvolgorde).
   Bereken alle overzichten uit actuele partijen en de groepstermijn. De demonstratie
   gebruikt vaste voorbeeldrijen voor eten, apparatuur en de zevendaagse samenvatting.
   Vervang de tijdelijke lijstvlag door deduplicatie per tekort. Test ook een tweede
   tekort na volledig herstel en een verloren serverantwoord.
   Controleer het lijsttype vóór [prepareTask](../../convex/tasks.ts).
   Vermijd samenvoegen met bestaande regels. De [limiet per boodschappenregel](../../packages/core/src/groceries/amount.ts)
   is 10.000, lager dan het maximum van een doel. Test beide grenzen. Voorstel bij
   overschrijding is het tekort zichtbaar laten, de limiet uitleggen en handmatige
   invoer aanbieden. Splits de regel niet en markeer niets als toegevoegd.
   Geef kitReview een getypeerd [doel](../../convex/lib/notificationFields.ts).
   Behandel de partij vóór de taak- en agendalogica in [queueDelivery](../../convex/lib/notifications.ts).
   Schrijf alleen een verzendbewijs als de wachtrij minstens één levering aanneemt.
2. **Telefoon na de backend.** Volg de [moduleregistraties](../../docs/runbooks/add-a-module.md)
   voor emergencyKit, inclusief NATIVE_MODULES, ACTIONS_BY_MODULE, beide ingangen
   voor instellingen en de Sample household. Gebruik de bestaande Expo SDK 58,
   Expo Router 58 en React Native 0.88.1 met WashHeader, InsetList, InsetListItem
   en Button in de Home-kleuren. Herstel de lijstpositie bij terugkeer.
   Test op iOS en Android in licht en donker met NL en EN, grote tekst,
   VoiceOver en TalkBack. Lees hoeveelheid, doel, tekort, datumsoort en controledag
   voor. Kondig wijzigingen aan met behoud van focus. Toets verminderde beweging,
   offline herstart, groepswissel, twee schrijvers, lokale daggrenzen en annulering
   van geplande meldingen met geïsoleerde testgegevens.
3. **Web pas na een nieuw besluit.** Houd de functie op de telefoon volgens
   [ADR-0042](../../docs/adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md)
   en [ADR-0047](../../docs/adr/0047-six-modules-ship-on-the-web-and-the-phone-still-leads.md).
   Controleer na uitrol op toegestane testomgevingen vindbaarheid, saldi en meldingen.

## Schermteksten

Neem de teksten op in de gedeelde woordenboeken. Vervang voorbeeldgegevens
door waarden uit de groep en gebruik lokale datum- en getalnotatie.

| Nederlands | English |
| --- | --- |
| Noodpakket | Emergency kit |
| Controleren | Review dates |
| Bonen | Beans |
| Trapkast | Hall cupboard |
| THT | Best before |
| TGT | Use by |
| Bewaar | Save |
| Terug | Back |
| Instellingen | Settings |
| Nog nodig | Missing |
| 12 dec 2026 | 12 Dec 2026 |
| Alles | All |
| Thuis | Home |
| Onbekend | Unknown |
| Niet van toepassing | Not applicable |
| Berging | Garage |
| Controle | Review |
| Voorraad | Stock |
| Doel bereikt | Target met |
| 2 blikken | 2 cans |
| Noodradio | Radio |
| Geen houdbaarheidsdatum | No expiry date |
| Rijst | Rice |
| Datum ontbreekt | Date missing |
| Artikel toevoegen | Add item |
| Eerst controleren | Review first |
| Bonen · Datum voorbij | Beans · Date passed |
| Water · Binnen 7 dagen | Water · Within 7 days |
| Rijst · Keukenkast | Rice · Kitchen cabinet |
| Datum voorbij | Date passed |
| Op voorraad | On hand |
| Doel | Target |
| Naar Boodschappen | Add to Groceries |
| Water staat op de lijst. De voorraad blijft gelijk. | Water is on the list. Stock is unchanged. |
| Partijen | Batches |
| Voorraad aanvullen | Replenish stock |
| Doel wijzigen | Edit target |
| Annuleer | Cancel |
| Hoeveelheid | Amount |
| Partij wijzigen | Edit batch |
| Bijwerken… | Refreshing… |
| 2 van 4 blikken | 2 of 4 cans |
| 2 nodig | Need 2 |
| Uit noodpakket halen | Move out of kit |
| Wijzigingen weggooien? | Discard changes? |
| Verder bewerken | Keep editing |
| Gooi weg | Discard |
| blikken | cans |
| stuk | item |
| Soort datum | Date type |
| Datum | Date |
| Huis | Home |
| Voorraad en controledatums | Stock and review dates |
| Per partij, op volgorde van controledatum. | Each batch, in review order. |
| Zonder datum | Without a date |
| Controle vanaf | Review from |
| Voor dagelijks gebruik | For everyday use |
| Water. Alleen de reserve verandert. | Water. Only the reserve changes. |
| Op de lijst zetten? | Add to list? |
| Boodschappenlijst | Grocery list |
| Weekboodschappen | Weekly shop |
| Weekend | Weekend |
| Je telt dit pas mee als je de voorraad aanvult. | Count this only when you replenish the kit. |
| Op lijst zetten | Add to list |
| Water aanvullen | Replenish water |
| Plek (optioneel) | Location (optional) |
| Datum op etiket | Label date |
| Doel voor water | Water target |
| Plek | Location |
| Wat wil je op voorraad houden? | What do you want to keep? |
| Kies zelf hoeveel je nodig hebt. | Choose your own targets. |
| Doel instellen | Set target |
| Eten | Food |
| Kies een artikel | Choose an item |
| Eigen artikel | Custom item |
| Nieuw artikel | New item |
| Naam | Name |
| Eenheid | Unit |
| blik | can |
| Herinneringen | Reminders |
| Dagen vóór de datum | Days before label date |
| Meldingen voor mij | Notify me |
| Uit | Off |
| Aan | On |
| De termijn geldt voor iedereen thuis. Meldingen kies je zelf. | Everyone shares the lead time. Notifications are personal. |
| Meldingsrechten | Notification permissions |
| Meldingen staan uit | Notifications are off |
| Sta meldingen toe in je telefooninstellingen. Je kunt de datums hier blijven bekijken. | Allow notifications in phone settings. You can still review dates here. |
| Water is gewijzigd | Water changed |
| Sam heeft al 1 L uit de trapkast gehaald. Er is nu 5 L. Je wilde 2 L uitnemen. Er is niets extra afgeboekt. | Sam already took 1 L. There are 5 L left. You wanted 2 L. Nothing else was deducted. |
| Bekijk 5 L en pas aan | Review 5 L and edit |
| Laden lukt niet | Couldn’t load stock |
| Probeer opnieuw | Try again |
| Offline · Laatst bijgewerkt om 09.12. | Offline · Last updated at 09:12. |
| Thuis · Huishouden | Home · Household |
| Zilvervliesrijst in hersluitbare voorraadpot | Wholegrain rice in resealable storage jar |
| Keukenkast boven de afzuigkap · Datum ontbreekt | Cabinet above the extractor hood · Date missing |
| Nog geen voorraad | No stock yet |
| Opslaan lukt niet. Je invoer staat er nog. Probeer opnieuw. | Save failed. Your draft is here. Try again. |
| Vul meer dan 0 L in. | Enter more than 0 L. |
| Opslaan… | Saving… |
| Controleer de hoeveelheid. Gebruik maximaal drie decimalen. | Check the amount. Use up to three decimals. |
| Vul de datum in of kies Onbekend. | Enter a date or select Unknown. |
| Er is maar | Only |
| Kies 0 tot 365 hele dagen. | Choose 0 to 365 whole days. |
| Vul een naam in. | Enter a name. |
