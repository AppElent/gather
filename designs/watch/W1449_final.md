# Card at the shop · APP-1449

Eric [approved round 1](https://helm.appelent.nl/i/js7ebesnnc8hvx76a4jx2x7wy18kx8mj)
on 12 December 2026. [Canvas](https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn#page-app-1449)
and [six archived boards](W1449_round1/) at f8d2ebeb. The archive has renders only.
Use A on the phone and show the nearby label. The approval covers design only.

## States and copy

Keep the existing navigation and card actions. No cards means no toggle.
Use a native Toggle below the last card, with wrapping footnote text and Dynamic Type.
The iPhone Apple Watch settings footer points here. No second switch.

| State | English | Nederlands |
| --- | --- | --- |
| Toggle | At the shop | Bij de winkel |
| Off | Shows the card in the Smart Stack when you’re at that shop. | Laat de kaart in de Smart Stack zien als je bij die winkel bent. |
| When In Use, after enabling only | Gather looks for nearby shops for your loyalty cards, so the Smart Stack can show the right card when you’re there. Your location isn’t sent to Gather. | Gather zoekt winkels van je klantenkaarten in de buurt, zodat de Smart Stack de juiste kaart laat zien als je er bent. Je locatie gaat niet naar Gather. |
| Searching, list stays usable | Looking for nearby shops… | Winkels in de buurt zoeken… |
| Matching row | Shop nearby | Winkel in de buurt |
| On, example | Shops for 2 of 4 cards · searched at 17:51 | Winkels bij 2 van 4 kaarten · gezocht om 17:51 |
| No match | No shops for your cards nearby. Gather will check again when you open the app. | Geen winkels van je kaarten in de buurt. Gather zoekt opnieuw als je de app opent. |
| Offline, retain matches | Offline. Shops from 09:12 are still here. Gather will try again when you’re online. | Geen bereik. De winkels van 09:12 blijven. Gather zoekt opnieuw met bereik. |
| Refused, switch off | Location is off for Gather. Turn it on in Settings › Privacy & Security › Location Services. | Locatie staat uit voor Gather. Zet het aan in Instellingen › Privacy en beveiliging › Locatievoorzieningen. |
| Just switched off | Off. The shops we found have been deleted. | Uit. De gevonden winkels zijn van je watch gewist. |
| Phone | Turn on Card at the shop on your watch, at the bottom of Cards. | Kaart bij de winkel zet je aan op je watch, onderaan Kaarten. |

## Physical test before completing the feature

Before upgrading, place a card on the face. After upgrading, check the selection
and tap action without re-adding it. The kind stays `card`, but its extension
moves to `.watchkitapp.card`. Check that adding a non-card widget never asks
for location, including after enabling and then disabling the setting.

Use one Albert Heijn catalog card and the nearest exact Apple Maps match.
Enable in Cards within 2 km of a branch, then approach the branch with
Smart Stack suggestions enabled and the card unpinned. Check for any prompt
before opting in, including when using the other widgets. Record watchOS,
which device asked, whether the widget asked separately, whether the existing
card appeared automatically and whether tapping opened its code. Record no
location, card number or screenshot of a barcode. Switch off and verify removal.
Stop if the card does not appear. A simulator cannot establish this result.

The proof uses the existing card kind on watchOS 11+, a 150 m region and
the shared snapshot directory. Only the shop coordinate and card ID persist.
The wearer’s position stays in memory for the Maps lookup. The widget reads
locally. A successful test precedes multi-store refresh on launch, offline
retention, final copy and phone guidance, privacy and review notes, and
device comparisons of both languages and larger text. All runtime states
are unverified until recorded against a build.
