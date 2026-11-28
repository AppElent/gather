# Signed-in TVs under Devices: final (APP-1006)

Eric approved this on 28 Nov 2026 ("Goed zo"), together with the
[data model](APP-1006-data-model.md). It closes the revocation gap ADR-0053
names: a Member sees each Gather TV signed in to their account and signs it
out from the phone or the web.

- **Canvas:** https://claude.ai/artifact/MmHpssSZiFAhXoXPxLpnbx ("Gather — TV"), page `APP-1006 Tv's onder Apparaten`.
- **Source:** [`devices_final/`](devices_final/). Every artboard imports `Devices.dc.html`, which takes these props:
  - `surface`: `phone` or `web`
  - `theme`: light or dark
  - `lang`: nl or en
  - `state`: `list`, `confirm` or `noTvs`
- **Data model:** [APP-1006-data-model.md](APP-1006-data-model.md): table `tvGrants`, a TV key on the first swap, and a `grant` claim that `getGatedIdentity` checks on every TV call.

## Where

- **Phone:** Settings › Account › Devices (`apps/mobile/app/(app)/(tabs)/settings/account/devices.tsx`). A second `SettingsCard` titled "Gather TV" under the existing sessions card.
- **Web:** the Account page, a second section under "Signed-in devices" (`src/components/account/SignedInDevices.tsx`), with the same `rm-panel` look.
- Gather has no "Connected apps" screen; Devices is where a person already signs other devices out. The TV card is not a new screen.

## States

| State | What it shows |
| --- | --- |
| `list` | The sessions card as today, then the "Gather TV" card: a description and one row per TV, newest first. Each row has a TV glyph on `surface2`, the TV's name (`bodyStrong` on the phone, 14 px semibold on the web), a detail line (`footnote`, muted) and a Sign out button in `danger`. |
| `confirm` | Sign out asks first. Phone: `confirmDestructive` (the native alert). Web: `ConfirmAction`, focus handled by `useModalFocus`. The title names the TV. |
| `noTvs` | The TV card is not rendered at all; the screen is as it is today. |
| loading | The card is not rendered until the query answers (no spinner of its own; the sessions card keeps its own). |
| revoke fails | The existing error line of the screen (`AuthError` on the phone, the `failed` alert on the web), with the TV copy below. |

After a sign-out the row disappears through the Convex subscription; nothing reloads by hand. The TV loses access at once and shows the QR sign-in screen.

## Copy

| Key | NL | EN |
| --- | --- | --- |
| title | Gather TV | Gather TV |
| description | Tv’s die je huishoudens kunnen zien. Ze kunnen niets wijzigen. | TVs that can see your households. They cannot change anything. |
| detail | Ingelogd {signedIn} · Laatst gebruikt {lastUsed} | Signed in {signedIn} · Last used {lastUsed} |
| today | vandaag | today |
| signOut | Uitloggen | Sign out |
| revokeTitle | Uitloggen op {tv}? | Sign out of {tv}? |
| revokeBody | De tv ziet je huishoudens meteen niet meer. Opnieuw inloggen kan met de QR-code op de tv. | The TV loses access to your households right away. It can sign in again with the QR code on the TV. |
| failed | Kon je tv’s niet laden of wijzigen. Probeer het opnieuw. | Could not load or change your TVs. Try again. |
| unnamed | Apple TV | Apple TV |

Dates: `toLocaleDateString(locale, { day: 'numeric', month: 'short' })`, as the sessions list does; `lastUsed` is "today" when it falls on the current day. The accessible name of each Sign out button is `revokeTitle` without the question mark, as for sessions. Phone keys go next to `account.sessions` in `apps/mobile/src/i18n/messages/{nl,en}.ts`, web keys next to `settings.signedInDevices` in `packages/core/src/messages/{nl,en}/settings.ts`.

## On the TV

- The first swap sends the tvOS device name (`expo-device` `deviceName`), trimmed to 60 characters.
- `403 too_many_tvs` (ten TVs already): the sign-in screen says "Je hebt al 10 tv’s ingelogd. Log er een uit op je telefoon." / "You already have 10 TVs signed in. Sign one out on your phone." and offers a new code.
- After a sign-out from the phone the TV returns to the sign-in screen as for any 401; no extra message.

## Open runtime questions

- Whether `expo-device` returns the user-set name on tvOS 26 (it may need the user-assigned device name entitlement); without it every TV is "Apple TV".
