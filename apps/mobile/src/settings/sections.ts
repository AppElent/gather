/**
 * What Settings contains, and how a name is found in it.
 *
 * The tab is a grouped list — the platform's own shape, and the one that grows
 * by getting longer rather than by getting cleverer. That only works while a
 * person can still find the row, which is why the list is declared here as data
 * and the search field matches against the same declaration. A setting that is
 * rendered but not indexed would be a setting nobody can search for, and
 * nothing about a screen would ever tell you.
 *
 * **When you add a setting, add it here** — the screen has no second list to
 * fall out of step with, because it draws this one.
 *
 * Messages arrive as a parameter rather than from the context (ADR-0011's third
 * rule), which is what lets the matcher be tested with no React tree.
 */
import { ACCOUNT_PORTAL_URL } from '@gather/core/account-portal'
import type { AppearancePreference } from '@gather/core/appearance'
import type { Locale } from '@gather/core/i18n'
import { legalPageUrl } from '@gather/core/legal'

import type { Messages } from '../i18n'
import {
  MODULE_SETTINGS_PAGES,
  type ModuleSettingsHref,
  type ModuleSettingsId,
  moduleSettingsHref,
  namesGroup,
} from './module-pages'

export type SettingsSectionId =
  | 'account'
  | 'phone'
  | 'modules'
  | 'about'
  | 'labs'

export type SettingsEntryId =
  | 'account'
  | 'account-name'
  | 'account-password'
  | 'account-email'
  | 'account-devices'
  | 'account-export'
  | 'account-portal'
  | 'account-delete'
  | 'groups'
  | 'notifications'
  | 'appearance'
  | 'language'
  | 'apple-watch'
  | ModuleSettingsId
  | 'privacy'
  | 'data-sources'
  | 'report-problem'
  | 'whats-new'
  | 'labs'

/** The screens below the tab's index. Typed so a dead link fails the build. */
export type SettingsHref =
  | '/settings/account'
  | '/settings/account/name'
  | '/settings/account/password'
  | '/settings/account/email'
  | '/settings/account/devices'
  | '/settings/account/export'
  | '/settings/account/delete'
  | '/settings/groups'
  | '/settings/notifications'
  | '/settings/appearance'
  | '/settings/language'
  | '/settings/apple-watch'
  | '/settings/whats-new'
  | '/settings/labs'
  | '/settings/labs/finance'
  | ModuleSettingsHref<'settings'>

/**
 * The shared privacy policy on appelent.nl (APP-630), which the stores link to
 * as well. One copy of a legal text for every AppElent app, opened in the
 * in-app browser rather than leaving Gather.
 */
export function privacyStatementUrl(locale: Locale): string {
  return legalPageUrl('privacy', locale)
}

/**
 * The web's About page, which carries the data-source attribution the
 * grocery dictionary's licences ask for (APP-369). One copy, like the
 * privacy statement.
 */
export const ABOUT_PAGE_URL = 'https://gather.appelent.nl/about'

interface SettingsEntryBase {
  id: SettingsEntryId
  label: string
  /**
   * What it is set to now, drawn on the right of the row. Absent where the row
   * is a place rather than a choice — Account has no value, it has contents.
   */
  value?: string
  /**
   * The settings that live one level further in, on a screen this row opens.
   *
   * Account is the only row with any: it is a hub rather than a single choice,
   * and its contents are as much a setting as Language is. The index does not
   * draw them — a list that unfolded two levels would stop being the
   * platform's own shape — but the field *searches* them, because a setting
   * that is rendered somewhere and indexed nowhere is a setting nobody can
   * find, which is the thing this file exists to prevent.
   */
  children?: SettingsEntry[]
}

/** What a row does in place, rather than going somewhere. */
export type SettingsAction = 'report-problem'

/**
 * Where a row goes: a screen inside Settings, a web page for the rows that are
 * documents rather than settings, or an action for the one row that opens a
 * form over the list (Report a problem, APP-439).
 */
export type SettingsEntry = SettingsEntryBase &
  (
    | { href: SettingsHref; url?: never; action?: never }
    | { url: string; href?: never; action?: never }
    | { action: SettingsAction; href?: never; url?: never }
  )

export interface SettingsSection {
  id: SettingsSectionId
  title: string
  entries: SettingsEntry[]
  /** A line under the group, saying what its rows have in common. */
  footer?: string
}

/** The live values the list shows on the right of a row. */
export interface SettingsValues {
  appearance: AppearancePreference
  locale: Locale
  /**
   * The ambient Group's name. A Module's settings belong to a Group, and this
   * screen draws no Group chrome of its own — so the row's value column is the
   * only place that says which household is about to be edited.
   */
  groupName: string
  /** What Clerk currently holds, shown beside the two rows that change it. */
  accountName: string
  accountEmail: string
}

/**
 * The two groups are a claim about where a setting lives, not a filing
 * convenience: Account and Groups follow the person to any device, and
 * Appearance and Language are written to this phone and stay on it. A member
 * who reads "On this phone" and then finds their language unchanged on the
 * tablet has been told why in advance.
 */
export function settingsSections(
  t: Messages,
  values: SettingsValues,
  /**
   * Whether this build carries prototypes. Passed rather than read from
   * `__DEV__` here so the list can be tested both ways from a plain Node
   * runtime — and so exactly one call site, the Settings screen, decides that
   * a production build has no Labs to link to.
   */
  labs = false,
  /**
   * Whether this build shows a Module (`modules/moduleVisibility.ts`): a
   * store build has no row for a Module it hides. A parameter for the same
   * reason as `labs`.
   */
  moduleShown: (moduleId: string) => boolean = () => true,
  /**
   * Whether this phone can pair an Apple Watch (`modules/watch-connectivity`):
   * an iPhone with the module, not an iPad or Android (APP-658).
   */
  appleWatch = false,
): SettingsSection[] {
  const modules = MODULE_SETTINGS_PAGES.filter(moduleShown)
    .map(
      (id): SettingsEntry => ({
        id,
        label: t.modules.byId[id].label,
        ...(namesGroup(id) ? { value: values.groupName } : {}),
        href: moduleSettingsHref(id, 'settings'),
      }),
    )
    .sort((a, b) => a.label.localeCompare(b.label))

  return [
    {
      id: 'account',
      title: t.settings.sections.account,
      entries: [
        {
          id: 'account',
          label: t.settings.account,
          href: '/settings/account',
          children: [
            {
              id: 'account-name',
              label: t.account.name,
              value: values.accountName,
              href: '/settings/account/name',
            },
            {
              id: 'account-password',
              label: t.account.password,
              href: '/settings/account/password',
            },
            {
              id: 'account-email',
              label: t.account.email,
              value: values.accountEmail,
              href: '/settings/account/email',
            },
            {
              id: 'account-devices',
              label: t.account.devices,
              href: '/settings/account/devices',
            },
            {
              id: 'account-export',
              label: t.account.dataExport.title,
              href: '/settings/account/export',
            },
            {
              id: 'account-portal',
              label: t.account.portal.action,
              url: ACCOUNT_PORTAL_URL,
            },
            {
              id: 'account-delete',
              label: t.account.deleteAccount.title,
              href: '/settings/account/delete',
            },
          ],
        },
        {
          id: 'groups',
          label: t.settings.groups,
          href: '/settings/groups',
        },
        {
          id: 'notifications',
          label: t.notifications.title,
          href: '/settings/notifications',
        },
      ],
    },
    {
      /**
       * A Module's own preferences live *inside* Settings and never beside it
       * (ADR-0018). Each row is the same page the Module's gear opens
       * (APP-611); a row whose settings are the Group's carries the Group's
       * name as its value.
       */
      id: 'modules',
      title: t.settings.sections.modules,
      entries: modules,
      footer: t.settings.modulePage.footer,
    },
    {
      id: 'phone',
      title: t.settings.sections.phone,
      entries: [
        {
          id: 'appearance',
          label: t.settings.appearance.title,
          value: t.settings.appearance.modes[values.appearance],
          href: '/settings/appearance',
        },
        {
          id: 'language',
          label: t.settings.language.title,
          value: t.settings.language.names[values.locale],
          href: '/settings/language',
        },
        ...(appleWatch
          ? [
              {
                id: 'apple-watch' as const,
                label: t.watch.title,
                href: '/settings/apple-watch' as const,
              },
            ]
          : []),
      ],
    },
    /**
     * What the app tells you rather than lets you change. Below the settings,
     * because nobody opens Settings for it — but it has to be reachable from
     * inside the app, which is what the stores ask of a privacy statement.
     */
    {
      id: 'about',
      title: t.settings.sections.about,
      entries: [
        {
          id: 'whats-new',
          label: t.whatsNew.title,
          href: '/settings/whats-new',
        },
        {
          id: 'privacy',
          label: t.settings.privacy,
          url: privacyStatementUrl(values.locale),
        },
        {
          id: 'data-sources',
          label: t.settings.dataSources,
          url: ABOUT_PAGE_URL,
        },
        {
          id: 'report-problem',
          label: t.feedback.report,
          action: 'report-problem',
        },
      ],
    },
    /**
     * Prototypes, last, and only where there are any.
     *
     * It is a section rather than a row inside another one because it is not a
     * setting: nothing under it changes how the app behaves for anybody. The
     * heading is what says so, and the empty array is what keeps a production
     * build from carrying a heading with nothing under it.
     */
    ...(labs
      ? [
          {
            id: 'labs' as const,
            title: t.labs.title,
            entries: [
              {
                id: 'labs' as const,
                label: t.labs.title,
                href: '/settings/labs' as const,
              },
            ],
          },
        ]
      : []),
  ]
}

export interface SettingsHit {
  section: SettingsSection
  entry: SettingsEntry
}

/**
 * A match on the label, the group it is in, or what it is currently set to.
 *
 * The last of those is the one worth keeping: somebody looking for dark mode
 * types "dark", which is the value and never the label. Matching the group as
 * well is what makes "phone" answer with both of the settings that live on it.
 *
 * A blank query is not a match-everything — the caller draws the list instead,
 * and returning all of it here would make an empty field look like a search
 * that had already happened.
 */
export function searchSettings(
  sections: SettingsSection[],
  query: string,
): SettingsHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []

  return sections.flatMap((section) =>
    section.entries
      .flatMap((entry) => [entry, ...(entry.children ?? [])])
      .filter((entry) =>
        [entry.label, entry.value, section.title].some((field) =>
          field?.toLowerCase().includes(needle),
        ),
      )
      .map((entry) => ({ section, entry })),
  )
}
