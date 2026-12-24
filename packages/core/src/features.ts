// Which feature ships on which platform, and why (docs/adr/0042, the parity
// ADR; the platform-parity standard, AppElent/developer-home#2). Pure data:
// no imports, so it runs on web, Worker, Convex, and Hermes.
// scripts/feature-manifest.test.ts checks it against both route trees in CI.
// APP-n names the Linear follow-up issue that moves a feature.

export type Platform = 'web' | 'mobile'

/**
 * parity: on both platforms. exclusive: on one platform by design.
 * pending-port: meant for both platforms, on one for now.
 */
export type FeatureStatus = 'parity' | 'exclusive' | 'pending-port'

/**
 * floor: required on both platforms (sign-in, account, export, deletion, ...).
 * share-target: someone without the app may open it from a link.
 * product: everything else.
 */
export type FeatureKind = 'floor' | 'share-target' | 'product'

export interface Feature {
  /** Stable kebab-case id. */
  readonly id: string
  readonly kind: FeatureKind
  readonly status: FeatureStatus
  /** Platforms that ship the feature today. Empty only for a pending-port feature that exists nowhere yet. */
  readonly platforms: readonly Platform[]
  /** Why the feature is not on both platforms. Required unless status is "parity". */
  readonly reason?: string
  /** Web layout. Defaults to "responsive"; "large-screen" needs layoutReason. */
  readonly layout?: 'responsive' | 'large-screen'
  readonly layoutReason?: string
  /**
   * Route files owned by the feature, relative to each platform's route root
   * and without extension. `*` matches within one path segment, `**` across
   * segments: "recipes/**", "(app)/(tabs)/settings/*".
   */
  readonly routes: {
    readonly web?: readonly string[]
    readonly mobile?: readonly string[]
  }
}

export const defineFeatures = <const T extends readonly Feature[]>(
  features: T,
): T => features

const ADR =
  'docs/adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md'
const ACCOUNT = '(app)/(tabs)/settings/account'

export const FEATURES = defineFeatures([
  // -- Floor -----------------------------------------------------------------
  {
    id: 'sign-in',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['sign-in', 'sign-up', 'forgot-password', 'sso-callback'],
      mobile: ['(auth)/**'],
    },
  },
  {
    id: 'account',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // Name and password on both; the email address is read-only on both (the
    // phone's "add it on the web" copy is stale; see the ADR).
    routes: {
      web: ['_app/account'],
      mobile: [
        `${ACCOUNT}/index`,
        `${ACCOUNT}/name`,
        `${ACCOUNT}/password`,
        `${ACCOUNT}/email`,
      ],
    },
  },
  {
    id: 'signed-in-devices',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // Clerk's own session list on both: `user.getSessions()` and
    // `session.revoke()` (APP-82).
    routes: { web: ['_app/account'], mobile: [`${ACCOUNT}/devices`] },
  },
  {
    id: 'data-export',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // One server registry (convex/lib/dataExport.ts, keyed by every table) and
    // one collector (@gather/core/data-export) serve both clients.
    routes: { web: ['_app/account'], mobile: [`${ACCOUNT}/export`] },
  },
  {
    id: 'account-deletion',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // One server path (accounts.deleteAccount, ADR-0032) for both: the phone's
    // Delete account screen and the web Account page's Danger zone (APP-85).
    routes: { web: ['_app/account'], mobile: [`${ACCOUNT}/delete`] },
  },
  {
    id: 'language',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/settings/index'],
      mobile: ['(app)/(tabs)/settings/language'],
    },
  },
  {
    // Push reaches a phone; the web has no notifications to switch (APP-298).
    id: 'notifications',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason:
      'Push notifications reach the phone only, so their switches live in its Settings (APP-298). The web sends none.',
    routes: {
      mobile: [
        '(app)/(tabs)/settings/notifications',
        // The handoff a tapped notification passes through to its record.
        '(app)/open-notification',
      ],
    },
  },
  {
    // Pairing reaches the watch through the iPhone's WatchConnectivity
    // (APP-658); the web has no watch to hand a key to.
    id: 'apple-watch',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason:
      'The Apple Watch is paired through the iPhone it is paired with (APP-658), so its settings live in the phone’s Settings. The web cannot reach a watch.',
    routes: { mobile: ['(app)/(tabs)/settings/apple-watch'] },
  },
  {
    id: 'theme',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/settings/index'],
      mobile: ['(app)/(tabs)/settings/appearance'],
    },
  },
  {
    // The web and the phone link to the shared policy on appelent.nl
    // (APP-630); the web's old /privacy answers 301 there from src/server.ts.
    id: 'privacy',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {},
  },
  {
    // Leaving a Group is account management. The server holds the rule (the
    // only admin stays while anyone else is in it); both clients say it first.
    id: 'group-leave',
    kind: 'floor',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/group-settings'],
      mobile: ['(app)/(tabs)/settings/groups'],
    },
  },

  // -- Share targets ---------------------------------------------------------
  {
    // An invite is a Group's invite code (ADR-0006), as a /join link the phone
    // claims (APP-84) or typed in. Someone without the app signs up on the web
    // and joins on /groups.
    id: 'group-join',
    kind: 'share-target',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['join', '_app/groups'],
      mobile: ['(app)/join', '(app)/(tabs)/settings/groups'],
    },
  },
  {
    // Any Member may invite (ADR-0006). The phone hands the link and the code
    // to the share sheet; the web copies the link.
    id: 'group-invite',
    kind: 'share-target',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/group-settings'],
      mobile: ['(app)/(tabs)/settings/groups'],
    },
  },

  // -- Shell -----------------------------------------------------------------
  {
    id: 'home',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/index', '_app/home'],
      mobile: ['(app)/(tabs)/home/index'],
    },
  },
  {
    id: 'all-modules',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // The arrangement is kept per client (ADR-0033).
    routes: {
      web: ['_app/all'],
      mobile: ['(app)/(tabs)/all/index', '(app)/(tabs)/all/[moduleId]'],
    },
  },
  {
    id: 'settings',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/settings/index'],
      mobile: ['(app)/(tabs)/settings/index'],
    },
  },
  {
    // Release notes from appelent.nl's feed (APP-1956): the list in Settings,
    // and the release the app runs once after an update.
    id: 'whats-new',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/settings/whats-new'],
      mobile: ['(app)/(tabs)/settings/whats-new'],
    },
  },
  {
    id: 'groups',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // Your Groups: list, create, delete. On the web, delete is in Group settings.
    routes: { web: ['_app/groups'], mobile: ['(app)/(tabs)/settings/groups'] },
  },
  {
    id: 'group-management',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason: `Renaming a Group, its appearance, Members and roles are managed at a desk (${ADR}).`,
    routes: { web: ['_app/group-settings'] },
  },
  {
    // The zone of the Group's "today" (APP-475). Both platforms list every
    // zone.
    id: 'group-time-zone',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/group-settings'],
      mobile: ['(app)/(tabs)/settings/groups'],
    },
  },
  {
    id: 'integrations',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason: `Connecting and disconnecting a Group's external services (Group settings, Connections) is a web goal (${ADR}). The phone shows the linked task lists.`,
    routes: { web: ['_app/integrations.callback', '_app/group-settings'] },
  },
  {
    id: 'about',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason:
      "The public page for visitors who do not have Gather yet. The phone's front door is its welcome screen (sign-in).",
    routes: { web: ['about'] },
  },
  {
    id: 'mcp-server',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason:
      'The remote MCP endpoint and its OAuth discovery, for Claude, ChatGPT and other agents (ADR-0046). Served by the web Worker; there is no screen.',
    routes: { web: ['mcp', '[.]well-known/$'] },
  },
  {
    id: 'retired-urls',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason:
      'Unknown and retired URLs, old /g/<slug>/… ones included, answer not-found (ADR-0031).',
    routes: { web: ['_app/$'] },
  },
  {
    id: 'search',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    // The phone's Search tab (ADR-0018); on the web, ⌘K and `/search` (ADR-0056).
    routes: {
      web: ['_app/search'],
      // A Module's search button pushes the same screen inside All (APP-613).
      mobile: ['(app)/(tabs)/search/**', '(app)/(tabs)/all/search'],
    },
  },
  {
    id: 'quick-add',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `The Add tab is the phone's capture verb (ADR-0018, ${ADR}); its sheet also shows Loyalty cards, and \`<scheme>://quick\` opens it (APP-206).`,
    routes: { mobile: ['(app)/(tabs)/add', 'quick'] },
  },
  {
    id: 'drop',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Receives the phone's share sheet (docs/contracts/drop.md); capture is the phone's goal (${ADR}).`,
    routes: { mobile: ['(app)/drop/**'] },
  },
  {
    id: 'labs',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `The development-only Settings > Labs index that lists the phone's labs (${ADR}).`,
    routes: { mobile: ['(app)/(tabs)/settings/labs/index'] },
  },
  {
    id: 'finance-labs',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Unfinished money tools (houses and mortgages, portfolio, net worth) kept in the phone's Labs while their designs settle (${ADR}).`,
    routes: { mobile: ['(app)/(tabs)/settings/labs/finance/**'] },
  },

  // -- Modules on both -------------------------------------------------------
  {
    id: 'recipes',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/recipes/**'],
      mobile: ['(app)/(tabs)/all/recipes/**', '(app)/(tabs)/search/recipes/**'],
    },
  },
  {
    id: 'tasks',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/tasks', '_app/tasks/**'],
      mobile: [
        '(app)/(tabs)/all/tasks/**',
        '(app)/(tabs)/search/tasks/**',
        '(app)/(tabs)/settings/tasks',
      ],
    },
  },
  {
    id: 'baby-log',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/baby/**'],
      mobile: [
        '(app)/(tabs)/all/baby-log/**',
        '(app)/(tabs)/settings/baby-log/**',
      ],
    },
  },
  {
    id: 'tasting',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/wines/**', '_app/cheeses/**', '_app/beers/**'],
      mobile: ['(app)/(tabs)/all/tasting/**', '(app)/(tabs)/search/tasting/**'],
    },
  },
  {
    id: 'loyalty-cards',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/loyalty-cards/**'],
      mobile: [
        '(app)/(tabs)/all/loyalty-cards/**',
        '(app)/(tabs)/search/loyalty-cards/**',
      ],
    },
  },

  // Energy (APP-491): the phone leads, the web follows with the same
  // functions (designs/energy/README.md): usage, costs, readings and the
  // contract (APP-494), Home Assistant (APP-495), prices (APP-493), solar and
  // battery (APP-496).
  {
    id: 'energy',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/energy/**'],
      mobile: ['(app)/(tabs)/all/energy/**'],
    },
  },

  // -- Phone Modules ---------------------------------------------------------
  {
    id: 'calendar',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/calendar/**'],
      mobile: [
        '(app)/(tabs)/all/calendar/**',
        '(app)/(tabs)/search/calendar/**',
        '(app)/(tabs)/settings/calendar',
      ],
    },
  },
  {
    id: 'notes',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/notes/**'],
      mobile: ['(app)/(tabs)/all/notes/**', '(app)/(tabs)/search/notes/**'],
    },
  },
  {
    id: 'groceries',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/groceries/**', '_app/pantry'],
      mobile: [
        '(app)/(tabs)/all/groceries/**',
        '(app)/(tabs)/all/pantry/**',
        '(app)/(tabs)/settings/groceries/**',
      ],
    },
  },
  {
    id: 'meal-planner',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/meal-planner', '_app/meal-planner/**'],
      mobile: [
        '(app)/(tabs)/all/meal-planner/**',
        '(app)/(tabs)/settings/meal-planner',
      ],
    },
  },
  {
    id: 'emergency-kit',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Inventory is updated at the cupboard. A web planning view needs a separate decision (${ADR}).`,
    routes: { mobile: ['(app)/(tabs)/all/emergency-kit/**', '(app)/(tabs)/settings/emergency-kit'] },
  },
  {
    id: 'chores',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Chores are ticked off where they are done, and the phone leads (${ADR}). On the web a chores list stays in Tasks, with whose turn it is as the assignee (APP-1089).`,
    routes: { mobile: ['(app)/(tabs)/all/chores/**'] },
  },
  {
    id: 'recurring-costs',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Daily capture is the phone's goal (${ADR}). The web route says it is on the phone app and stays out of web navigation (APP-1262).`,
    routes: { mobile: ['(app)/(tabs)/all/recurring-costs/**'] },
  },
  {
    id: 'shared-costs',
    kind: 'product',
    status: 'parity',
    platforms: ['web', 'mobile'],
    routes: {
      web: ['_app/shared-costs/**'],
      mobile: ['(app)/(tabs)/all/shared-costs/**'],
    },
  },
  {
    id: 'savings-goals',
    kind: 'product',
    status: 'exclusive',
    platforms: ['mobile'],
    reason: `Daily capture is the phone's goal (${ADR}). The web route says it is on the phone app and stays out of web navigation (APP-1262).`,
    routes: { mobile: ['(app)/(tabs)/all/savings-goals/**'] },
  },
  {
    // ModulePlaceholder pages: the Module's name, a "planned" pill, nothing else.
    id: 'planned-web-modules',
    kind: 'product',
    status: 'exclusive',
    platforms: ['web'],
    reason: `Placeholders for phone Modules. Recurring costs and savings goals wait for a decision per Module (APP-83, ${ADR}).`,
    routes: {
      web: [
        '_app/recurring-costs',
        '_app/savings-goals',
      ],
    },
  },
])
