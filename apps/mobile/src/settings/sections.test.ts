import { describe, expect, test } from 'vitest'

import { en } from '../i18n/messages/en'
import { nl } from '../i18n/messages/nl'
import {
  privacyStatementUrl,
  searchSettings,
  settingsSections,
} from './sections'

const sections = settingsSections(en, {
  appearance: 'dark',
  locale: 'en',
  groupName: 'Huize Jansen',
  accountName: 'Eric Jansen',
  accountEmail: 'eric@example.com',
})

const idsFor = (query: string) =>
  searchSettings(sections, query).map(({ entry }) => entry.id)

describe('the Settings list', () => {
  test('groups every setting under exactly one heading', () => {
    expect(
      sections.map(({ id, entries }) => [id, entries.map((e) => e.id)]),
    ).toEqual([
      ['account', ['account', 'groups', 'notifications']],
      ['modules', ['baby-log', 'calendar', 'emergencyKit', 'groceries', 'meal-planner', 'tasks']],
      ['phone', ['appearance', 'language']],
      ['about', ['whats-new', 'privacy', 'data-sources', 'report-problem']],
    ])
  })

  test('the privacy policy is the shared page on appelent.nl, not a screen', () => {
    const privacy = sections[3].entries[1]
    expect(privacy).toMatchObject({
      label: 'Privacy policy',
      url: 'https://appelent.nl/en/privacy#app-gather',
    })
    expect(privacyStatementUrl('nl')).toBe(
      'https://appelent.nl/privacy#app-gather',
    )
    expect(privacy.href).toBeUndefined()
    expect(idsFor('privacy')).toEqual(['privacy'])
  })

  test("What's new opens its screen in Settings, found by its words in both languages", () => {
    expect(sections[3].entries[0]).toEqual({
      id: 'whats-new',
      label: "What's new",
      href: '/settings/whats-new',
    })
    expect(idsFor('new')).toContain('whats-new')
  })

  test('Report a problem is an action in About, found by its words in both languages', () => {
    const report = sections[3].entries[3]
    expect(report).toEqual({
      id: 'report-problem',
      label: 'Report a problem',
      action: 'report-problem',
    })
    expect(idsFor('problem')).toEqual(['report-problem'])
    const dutch = settingsSections(nl, {
      appearance: 'dark',
      locale: 'nl',
      groupName: 'Huize Jansen',
      accountName: 'Eric Jansen',
      accountEmail: 'eric@example.com',
    })
    expect(
      searchSettings(dutch, 'probleem').map(({ entry }) => entry.id),
    ).toEqual(['report-problem'])
  })

  test('shows what the phone-local settings are currently set to', () => {
    const phone = sections[2].entries
    expect(phone.map(({ label, value }) => [label, value])).toEqual([
      ['Appearance', 'Dark'],
      [en.settings.language.title, 'English'],
    ])
  })

  test('leaves a row that is a place rather than a choice without a value', () => {
    expect(sections[0].entries.every(({ value }) => value === undefined)).toBe(
      true,
    )
  })

  test('keeps Account’s own settings off the index and inside the row', () => {
    const account = sections[0].entries[0]
    expect(account.id).toBe('account')
    expect(account.children?.map(({ id }) => id)).toEqual([
      'account-name',
      'account-password',
      'account-email',
      'account-devices',
      'account-export',
      'account-portal',
      'account-delete',
    ])
  })

  test('the AppElent account portal is a web page, found by its words in both languages', () => {
    const portal = searchSettings(sections, 'appelent')
    expect(portal.map(({ entry }) => entry)).toEqual([
      {
        id: 'account-portal',
        label: 'Manage your AppElent account',
        url: 'https://account.appelent.nl',
      },
    ])
    const dutch = settingsSections(nl, {
      appearance: 'dark',
      locale: 'nl',
      groupName: 'Huize Jansen',
      accountName: 'Eric Jansen',
      accountEmail: 'eric@example.com',
    })
    expect(
      searchSettings(dutch, 'appelent').map(({ entry }) => entry.label),
    ).toEqual(['Beheer je AppElent-account'])
  })

  test("a Module's row names the Group it edits, since nothing else on the screen does", () => {
    expect(sections[1].entries.map(({ value }) => value)).toEqual([
      'Huize Jansen',
      // Calendar's are the Member's own, but still in this Group (APP-627).
      'Huize Jansen',
      'Huize Jansen',
      'Huize Jansen',
      'Huize Jansen',
      // Tasks settings are this phone's, the same in every Group.
      undefined,
    ])
  })

  test('a Group name is searchable, which is what putting it in the value buys', () => {
    expect(idsFor('huize')).toEqual([
      'baby-log',
      'calendar',
      'emergencyKit',
      'groceries',
      'meal-planner',
    ])
  })

  test('every Module row opens the page its gear opens, in the Settings stack (APP-611)', () => {
    expect(sections[1].entries.map(({ href }) => href)).toEqual([
      '/settings/baby-log',
      '/settings/calendar',
      '/settings/emergency-kit',
      '/settings/groceries',
      '/settings/meal-planner',
      '/settings/tasks',
    ])
    expect(sections[1].footer).toBe(en.settings.modulePage.footer)
  })

  test('a Module this build hides has no row', () => {
    const live = settingsSections(
      en,
      {
        appearance: 'dark',
        locale: 'en',
        groupName: 'Huize Jansen',
        accountName: 'Eric Jansen',
        accountEmail: 'eric@example.com',
      },
      false,
      (id) => id !== 'baby-log',
    )
    expect(live[1].entries.map(({ id }) => id)).toEqual([
      'calendar',
      'emergencyKit',
      'groceries',
      'meal-planner',
      'tasks',
    ])
  })

  test('the Module rows are in alphabetical order in each language', () => {
    const dutch = settingsSections(nl, {
      appearance: 'dark',
      locale: 'nl',
      groupName: 'Huize Jansen',
      accountName: 'Eric Jansen',
      accountEmail: 'eric@example.com',
    })
    const labels = dutch[1].entries.map(({ label }) => label)
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)))
  })

  test('keeps Labs out of a build that was not told it has one', () => {
    expect(sections.map(({ id }) => id)).not.toContain('labs')
  })

  test('adds Labs last in a build that was', () => {
    const withLabs = settingsSections(
      en,
      {
        appearance: 'dark',
        locale: 'en',
        groupName: 'Huize Jansen',
        accountName: 'Eric Jansen',
        accountEmail: 'eric@example.com',
      },
      true,
    )
    expect(withLabs.map(({ id }) => id)).toEqual([
      'account',
      'modules',
      'phone',
      'about',
      'labs',
    ])
    // A place rather than a choice, like Account and Groups: nothing under it
    // changes how the app behaves, so there is no value to show on the right.
    expect(withLabs[4].entries).toEqual([
      { id: 'labs', label: 'Labs', href: '/settings/labs' },
    ])
  })

  test('makes Labs findable by name once it is there', () => {
    const withLabs = settingsSections(
      en,
      {
        appearance: 'dark',
        locale: 'en',
        groupName: 'Huize Jansen',
        accountName: 'Eric Jansen',
        accountEmail: 'eric@example.com',
      },
      true,
    )
    expect(
      searchSettings(withLabs, 'labs').map(({ entry }) => entry.id),
    ).toEqual(['labs'])
    expect(idsFor('labs')).toEqual([])
  })
})

describe('Apple Watch (APP-658)', () => {
  const values = {
    appearance: 'dark',
    locale: 'en',
    groupName: 'Huize Jansen',
    accountName: 'Eric Jansen',
    accountEmail: 'eric@example.com',
  } as const

  test('is a row on this phone only where a watch can be paired', () => {
    const withWatch = settingsSections(en, values, false, () => true, true)
    expect(withWatch[2]).toMatchObject({ id: 'phone' })
    expect(withWatch[2].entries.at(-1)).toEqual({
      id: 'apple-watch',
      label: 'Apple Watch',
      href: '/settings/apple-watch',
    })
    expect(searchSettings(withWatch, 'watch').map(({ entry }) => entry.id)).toEqual(['apple-watch'])
    expect(sections[2].entries.map(({ id }) => id)).not.toContain('apple-watch')
  })
})

describe('searching the Settings list', () => {
  test('finds a setting by its label, whatever the casing', () => {
    expect(idsFor('LANG')).toEqual(['language'])
  })

  test('finds a setting by what it is set to, which is never its label', () => {
    expect(idsFor('dark')).toEqual(['appearance'])
  })

  test('finds every setting in a group by the name of the group', () => {
    expect(idsFor('this phone')).toEqual(['appearance', 'language'])
  })

  test('draws no conclusion from an empty or blank query', () => {
    expect(idsFor('')).toEqual([])
    expect(idsFor('   ')).toEqual([])
  })

  test('returns nothing rather than everything for a word it does not know', () => {
    expect(idsFor('bluetooth')).toEqual([])
  })

  test('reaches the settings one level inside Account, which the list never draws', () => {
    expect(idsFor('password')).toEqual(['account-password'])
    expect(idsFor('delete')).toEqual(['account-delete'])
  })

  test('finds the account by the address it is signed in as', () => {
    expect(idsFor('eric@example.com')).toEqual(['account-email'])
  })

  test('searches the reader’s language, not English', () => {
    const dutch = settingsSections(nl, {
      appearance: 'dark',
      locale: 'nl',
      groupName: 'Huize Jansen',
      accountName: 'Eric Jansen',
      accountEmail: 'eric@example.com',
    })
    expect(
      searchSettings(dutch, 'donker').map(({ entry }) => entry.id),
    ).toEqual(['appearance'])
    expect(searchSettings(dutch, 'dark')).toEqual([])
  })
})
