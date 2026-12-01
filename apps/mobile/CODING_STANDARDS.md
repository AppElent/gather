# Gather mobile coding standards

Apply the shared [mobile coding](../../docs/standards/mobile-coding.md),
[mobile structure](../../docs/standards/mobile-structure.md) and
[mobile baseline](../../docs/standards/mobile-baseline.md) standards. UI rules:
[mobile design system](DESIGN_SYSTEM.md).

## Bindings

- **A development build, never Expo Go.** Expo Go cannot load this app's native
  surface (Clerk, SQLite, secure storage, image picking, `expo-updates`,
  `expo-share-intent`). Build, run and drive it as in
  [mobile verification](../../docs/runbooks/mobile-verification.md).
- **Verify on the device, not with `typecheck` alone**, through `agent-device`,
  running the loop in [verification](../../docs/standards/verification.md).
- **A JavaScript change ships over the air; a native one needs a build**
  ([ADR-0029](../../docs/adr/0029-a-javascript-change-ships-over-the-air-and-a-native-one-does-not.md)).
  The `fingerprint` runtime policy decides which, so a native dependency,
  `app.json` or config-plugin change never reaches installed builds by update.
  Nothing under `src/` imports `expo-updates`; updates apply silently on the
  next launch. Publishing: [mobile releases](../../docs/runbooks/mobile-releases.md).
- **`EXPO_PUBLIC_*` are inlined at bundle time**
  ([mobile baseline](../../docs/standards/mobile-baseline.md#build-and-release-boundaries)).
  `EXPO_PUBLIC_CONVEX_URL` and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` are
  required — `src/auth/config.ts` and `src/convex/provider.tsx` throw at import
  without them.
- **Local files** are read with `expo-file-system`
  ([mobile coding](../../docs/standards/mobile-coding.md)); Convex answers an
  upload with an empty `Content-Type` with a `BadHeader` 400. Upload order and
  registration: [stored files](../../docs/contracts/stored-files.md).
- **A Drop is native surface** — see [Drop](../../docs/contracts/drop.md).
- **Auth is Clerk Core 3** (`@clerk/expo`), the same generation as the web
  ([ADR-0038](../../docs/adr/0038-both-clients-speak-clerk-core-3.md)).
- **Alerts, prompts, action sheets, image pickers, the in-app browser and
  React Native's `Modal`** go through `src/observability/native-presentation.ts` and `src/ui/modal.tsx`,
  which pause shake-to-report while they are up (APP-439); `biome.json` bans the
  raw imports. A new kind of sheet holds `useShakeToReportBlocker` while it is
  visible, as `NativeSheet` does. Policy: [Sentry](../../docs/runbooks/sentry.md).
- **Words** come from `@gather/core`'s message trees, composed with the phone's
  own in `src/i18n/messages/`; rules in [localization](../../CODING_STANDARDS.md#localization).
- **Shared UI that no Module owns** goes in `src/ui/`, named as
  [mobile structure](../../docs/standards/mobile-structure.md) says
  (`card.tsx`, `use-debounced-text.ts`), and imports no Module.
  `src/components/` is the older shared folder, kept until its files change.
- **File names: an exception to kebab-case.** Most files under `src/` predate
  [mobile structure](../../docs/standards/mobile-structure.md) and keep their
  camelCase and PascalCase names. Renaming them all at once would conflict with
  every open phone branch. A new folder, and `src/ui/`, use kebab-case. A new
  file in an existing folder follows that folder's names. Rename a folder in
  its own commit once no open branch depends on its file names.
- **Tests** run in the root Vitest `mobile` project (`src/**/*.test.ts`, and
  `plugins/**/*.test.ts` for config plugins and `targets/` configs), and
  `pnpm --filter @gather/mobile typecheck` covers the app.
