/**
 * Every environment variable gather reads, and who reads it.
 *
 * Data only: an entry names its Infisical key and which consumer reads it under
 * which name in which environments. The shared routing in
 * docs/standards/environments.md (scripts/lib/env/routing.mjs) picks the
 * destination, so this file holds no destination table of its own
 * (ADR-0014's rule, now owned by the toolkit).
 *
 * Gather-specific shape, all expressed through ENV_CONFIG rather than routing
 * overrides:
 * - `staging` is a frontend on the production Convex deployment (ADR-0039), so
 *   it has no `convex.deployments.staging`: no Convex variables and no deploy
 *   key reach it.
 * - The staging Worker takes the standard name `gather-staging` and serves the
 *   `gather-stg.appelent.nl` custom domain (wrangler.jsonc).
 * - `dev` is the shared dev Convex deployment every worktree's `.env.local`
 *   names. Only CI writes to it as an environment: convex-dev.yml pushes main's
 *   functions there with a dev deploy key (APP-1126). `local` still writes the
 *   files and the dev deployment's own variables.
 */
import type { EnvironmentEntry } from './scripts/lib/env/types.ts'

export const ENV_CONFIG = {
  appName: 'gather',
  // `/gather` overrides a same-named root value.
  source: { paths: ['/', '/gather'] },
  convex: {
    project: 'eric-jansen:gather',
    deployments: { dev: 'basic-ibex-235', production: 'limitless-bulldog-972' },
  },
  worker: { name: 'gather' },
  mobile: { path: 'apps/mobile' },
  github: { repository: 'AppElent/gather' },
} as const

export const ENVIRONMENTS = [
  'local',
  'dev',
  'preview',
  'staging',
  'production',
] as const

export const ENTRIES = [
  { key: 'COMPAT_FIXTURE', infisicalKey: 'COMPAT_FIXTURE', description: 'x', secret: false, lands: {} },
  // ---------- Clerk ----------
  {
    key: 'clerkPublishableKey',
    infisicalKey: 'clerk-publishable-key',
    description:
      'Clerk publishable key: pk_test_ locally and on web PR previews (Infisical dev and staging), pk_live_ for staging web, the installed preview app and production (Infisical prod). Published by design.',
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_CLERK_PUBLISHABLE_KEY',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      'expo-build': {
        name: 'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY',
        environments: ['local', 'staging', 'production'],
      },
      'expo-local': {
        name: 'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY',
        environments: ['local'],
      },
    },
  },
  {
    key: 'clerkJwtIssuerDomain',
    infisicalKey: 'clerk-jwt-issuer-domain',
    description:
      'Clerk JWT issuer domain, the Clerk↔Convex auth bridge. A Convex deployment without it refuses every authenticated call. Per-PR backends trust the development issuer.',
    secret: false,
    lands: {
      'convex-functions': {
        name: 'CLERK_JWT_ISSUER_DOMAIN',
        environments: ['local', 'preview', 'production'],
      },
    },
  },

  {
    key: 'clerkWebhookSecret',
    infisicalKey: 'clerk-webhook-secret',
    description:
      'Signing secret (whsec_…) of the Clerk webhook endpoint that sends user.deleted to POST /clerk/webhook on this Convex deployment (APP-397); each Clerk instance has its own. Without it the route refuses every request and a deleted login leaves its Gather data behind.',
    // Optional so a deploy never fails on it: production gets it only after
    // the Clerk production webhook is set up (APP-392).
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'CLERK_WEBHOOK_SECRET',
        // Not `preview`: a per-PR backend has no Clerk endpoint pointed at it.
        environments: ['local', 'production'],
      },
    },
  },

  {
    key: 'mcpResourceUrls',
    infisicalKey: 'mcp-resource-urls',
    description:
      'Comma-separated MCP endpoint URLs whose Clerk OAuth tokens Convex accepts (docs/runbooks/mcp.md); `none` disables MCP. Production lists the staging and production endpoints, since staging runs on the production backend (ADR-0039).',
    secret: false,
    lands: {
      'convex-functions': {
        name: 'MCP_RESOURCE_URLS',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'tvClerkClientId',
    infisicalKey: 'tv-clerk-client-id',
    description:
      "Client ID of Gather TV's Clerk OAuth app (device grant, APP-644, ADR-0053). Convex swaps only that client's access tokens at POST /tv/v1/token; the TV sends it in the device authorization request. Public: it travels in that request. Optional, so a deploy never fails on it: without it the route answers 503 and the TV cannot sign in.",
    optional: true,
    secret: false,
    lands: {
      'convex-functions': {
        name: 'TV_CLERK_CLIENT_ID',
        // Not `preview`: the TV never points at a per-PR backend.
        environments: ['local', 'production'],
      },
      // A TV development build reads the phone's local env file
      // (apps/tv/app.config.ts): same Convex deployment, same Clerk instance.
      'expo-local': {
        name: 'EXPO_PUBLIC_TV_CLERK_CLIENT_ID',
        environments: ['local'],
      },
    },
  },

  // ---------- Convex ----------
  {
    key: 'convexUrl',
    infisicalKey: 'convex-url',
    description:
      'Convex deployment URL the client connects to. Staging web and the mobile preview app read the production URL from Infisical prod (ADR-0039).',
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_CONVEX_URL',
        environments: ['local', 'preview', 'staging', 'production'],
        // A build that deploys a backend learns the URL from that deploy. On
        // preview there is nothing to store: Convex mints a backend per PR.
        suppliedIn: {
          preview: 'convex deploy --cmd-url-env-var-name CONVEX_URL',
          production: 'convex deploy --cmd-url-env-var-name CONVEX_URL',
        },
      },
      'expo-build': {
        name: 'EXPO_PUBLIC_CONVEX_URL',
        environments: ['local', 'staging', 'production'],
      },
      'expo-local': {
        name: 'EXPO_PUBLIC_CONVEX_URL',
        environments: ['local'],
      },
    },
  },
  {
    key: 'convexDeployment',
    infisicalKey: 'convex-deployment',
    description:
      'Which Convex deployment the local CLI talks to. Written by `convex dev`.',
    secret: false,
    lands: {
      'local-tooling': { name: 'CONVEX_DEPLOYMENT', environments: ['local'] },
    },
  },
  {
    key: 'convexDeployKey',
    infisicalKey: 'convex-deploy-key',
    description:
      'Deploy key scoping every `convex` command in CI: dev: kind in Infisical dev (convex-dev.yml pushes main to the shared dev deployment), preview kind in staging, prod: in prod. Absent from staging by design: a merge must not change the production backend (ADR-0039). Never in `local`: a deploy key in .env.local makes the Convex guard deny every command.',
    secret: true,
    lands: {
      workflow: {
        name: 'CONVEX_DEPLOY_KEY',
        environments: ['dev', 'preview', 'production'],
      },
    },
  },

  // ---------- Sample household ----------
  {
    key: 'sampleDataEnabled',
    infisicalKey: 'enable-sample-data',
    description:
      'Whether the Sample household can be loaded. The Convex copy gates the mutation, the Vite copy shows the panel. Never staging or production, which share a deployment.',
    secret: false,
    lands: {
      'convex-functions': {
        name: 'ENABLE_SAMPLE_DATA',
        environments: ['local', 'preview'],
      },
      'vite-build': {
        name: 'VITE_ENABLE_SAMPLE_DATA',
        environments: ['local', 'preview'],
      },
    },
  },
  {
    key: 'testUserEmail',
    infisicalKey: 'test-user-email',
    description:
      "Shared Clerk test-instance user for the sign-in page's one-click test login. Published: the build inlines it.",
    optional: true,
    secret: false,
    lands: {
      'vite-build': { name: 'VITE_TEST_USER_EMAIL', environments: ['local'] },
      'expo-local': {
        name: 'EXPO_PUBLIC_TEST_USER_EMAIL',
        environments: ['local'],
      },
    },
  },
  {
    key: 'testUserPassword',
    infisicalKey: 'test-user-password',
    description:
      'Password for that test user. Published for the same reason, so the account must never exist outside the Clerk test instance.',
    optional: true,
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_TEST_USER_PASSWORD',
        environments: ['local'],
      },
      'expo-local': {
        name: 'EXPO_PUBLIC_TEST_USER_PASSWORD',
        environments: ['local'],
      },
    },
  },

  // ---------- Sentry ----------
  {
    key: 'sentryDsn',
    infisicalKey: 'sentry-dsn',
    description: 'Sentry DSN. Public by design: it only accepts events.',
    optional: true,
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_SENTRY_DSN',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      // The phone initialises Sentry only in a release build.
      'expo-build': {
        name: 'EXPO_PUBLIC_SENTRY_DSN',
        environments: ['staging', 'production'],
      },
      // scripts/convex-sentry.mjs, run through `pnpm env:exec local`.
      'local-tooling': { name: 'SENTRY_CONVEX_DSN', environments: ['local'] },
      // convex/jobFailures.ts reports failed crons and scheduled jobs
      // (APP-1032). Production only: staging runs on the production backend.
      'convex-functions': { name: 'SENTRY_DSN', environments: ['production'] },
    },
  },
  {
    key: 'sentryOrg',
    infisicalKey: 'sentry-org',
    description: 'Sentry organisation slug, for source-map upload.',
    optional: true,
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_SENTRY_ORG',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      // `@sentry/react-native`'s EAS build steps and the OTA publish wrapper.
      'eas-tooling': {
        name: 'SENTRY_ORG',
        environments: ['staging', 'production'],
      },
    },
  },
  {
    key: 'sentryProject',
    infisicalKey: 'sentry-project',
    description: 'Sentry project slug, for source-map upload.',
    optional: true,
    secret: false,
    lands: {
      'vite-build': {
        name: 'VITE_SENTRY_PROJECT',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      'eas-tooling': {
        name: 'SENTRY_PROJECT',
        environments: ['staging', 'production'],
      },
    },
  },
  {
    key: 'sentryAuthToken',
    infisicalKey: 'sentry-auth-token',
    description:
      'Uploads source maps and debug symbols: web builds in CI and `deploy:<environment>` (through env:exec), EAS native builds, and OTA publishes (`mobile:update:<channel>`). Never written to a local file.',
    optional: true,
    secret: true,
    lands: {
      workflow: {
        name: 'SENTRY_AUTH_TOKEN',
        environments: ['preview', 'staging', 'production'],
      },
      'eas-tooling': {
        name: 'SENTRY_AUTH_TOKEN',
        environments: ['staging', 'production'],
      },
    },
  },

  // ---------- Recipe import ----------
  {
    key: 'anthropicApiKey',
    infisicalKey: 'anthropic-api-key',
    description:
      "The recipe URL-import action's AI fallback. Optional: JSON-LD imports work without it.",
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'ANTHROPIC_API_KEY',
        environments: ['local', 'preview', 'production'],
      },
    },
  },

  // ---------- Sign in with Apple ----------
  // Account deletion revokes the person's Apple grant (APP-213,
  // convex/lib/appleSignIn.ts). The same Apple team and key as Foundry.
  // Optional, so a deploy never fails on them: without them the revoke action
  // answers "not configured" and the deletion still goes ahead.
  {
    key: 'appleTeamId',
    infisicalKey: 'apple-team-id',
    description:
      'Apple Developer team ID; signs the Sign in with Apple client secret',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'APPLE_TEAM_ID',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'appleSignInKeyId',
    infisicalKey: 'apple-sso-key-id',
    description: 'Key ID of the Sign in with Apple private key',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'APPLE_SIGN_IN_KEY_ID',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'appleSignInPrivateKey',
    infisicalKey: 'apple-sso-key-value',
    description:
      'Sign in with Apple .p8 private key; Convex revokes Apple grants on account deletion',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'APPLE_SIGN_IN_PRIVATE_KEY',
        environments: ['local', 'preview', 'production'],
      },
    },
  },

  // ---------- Task providers ----------
  {
    key: 'notionClientId',
    infisicalKey: 'notion-client-id',
    description:
      'Notion OAuth client ID. Public: it travels in the authorize URL.',
    optional: true,
    secret: false,
    lands: {
      'convex-functions': {
        name: 'NOTION_CLIENT_ID',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'notionClientSecret',
    infisicalKey: 'notion-client-secret',
    description: 'Notion OAuth client secret.',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'NOTION_CLIENT_SECRET',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'todoistClientId',
    infisicalKey: 'todoist-client-id',
    description:
      'Todoist OAuth client ID. Public: it travels in the authorize URL.',
    optional: true,
    secret: false,
    lands: {
      'convex-functions': {
        name: 'TODOIST_CLIENT_ID',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'todoistClientSecret',
    infisicalKey: 'todoist-client-secret',
    description: 'Todoist OAuth client secret.',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'TODOIST_CLIENT_SECRET',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  // Enelogic (APP-497): one OAuth client per environment, since Enelogic takes
  // one redirect URI per client. Staging has none of its own: it reads `prod`,
  // whose client redirects to production only.
  {
    key: 'enelogicClientId',
    infisicalKey: 'enelogic-client-id',
    description:
      'Enelogic OAuth client (app) ID. Public: it travels in the authorize URL.',
    optional: true,
    secret: false,
    lands: {
      'convex-functions': {
        name: 'ENELOGIC_CLIENT_ID',
        environments: ['local', 'preview', 'production'],
      },
    },
  },
  {
    key: 'enelogicClientSecret',
    infisicalKey: 'enelogic-client-secret',
    description: 'Enelogic OAuth client (app) secret.',
    optional: true,
    secret: true,
    lands: {
      'convex-functions': {
        name: 'ENELOGIC_CLIENT_SECRET',
        environments: ['local', 'preview', 'production'],
      },
    },
  },

  // ---------- In-app issue reporter ----------
  // A per-PR Worker starts empty, so preview.yml applies these after deploying
  // it (`env.mjs apply preview --ci --only worker`). The `workflow` landings
  // give that step their values as repository-scope PREVIEW_<name>. The owner
  // has none: GitHub reserves GITHUB_REPOSITORY_OWNER and the runner already
  // sets it to this repository's owner.
  {
    key: 'githubIssuesToken',
    infisicalKey: 'github-issues-token',
    description:
      'Fine-grained token with Issues: read and write, for the in-app issue reporter.',
    optional: true,
    secret: true,
    lands: {
      'worker-runtime': {
        name: 'GITHUB_ISSUES_TOKEN',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      workflow: { name: 'GITHUB_ISSUES_TOKEN', environments: ['preview'] },
    },
  },
  {
    key: 'githubRepositoryOwner',
    infisicalKey: 'github-repo-owner',
    description: 'Owner of the repo the issue reporter files into.',
    optional: true,
    secret: false,
    lands: {
      'worker-runtime': {
        name: 'GITHUB_REPOSITORY_OWNER',
        environments: ['local', 'preview', 'staging', 'production'],
      },
    },
  },
  {
    key: 'githubRepositoryName',
    infisicalKey: 'github-repo-name',
    description: 'Name of the repo the issue reporter files into.',
    optional: true,
    secret: false,
    lands: {
      'worker-runtime': {
        name: 'GITHUB_REPOSITORY_NAME',
        environments: ['local', 'preview', 'staging', 'production'],
      },
      workflow: { name: 'GITHUB_REPOSITORY_NAME', environments: ['preview'] },
    },
  },

  // ---------- CI credentials ----------
  {
    key: 'expoToken',
    infisicalKey: 'expo-token',
    description:
      'EAS access for the over-the-air update workflows (mobile-update.yml for `preview`, mobile-update-production.yml for `production`, ADR 0044). Account-wide, so it lands only in the main-only production Environment, never in repository scope. Optional, so a web deploy never fails on it; the workflows check it themselves.',
    optional: true,
    secret: true,
    lands: {
      workflow: { name: 'EXPO_TOKEN', environments: ['production'] },
    },
  },
  {
    key: 'cloudflareApiToken',
    infisicalKey: 'cloudflare-account-token',
    description:
      'Cloudflare API token used by wrangler to deploy and to set Worker secrets.',
    secret: true,
    lands: {
      workflow: {
        name: 'CLOUDFLARE_API_TOKEN',
        environments: ['preview', 'staging', 'production'],
      },
    },
  },
  {
    key: 'cloudflareAccountId',
    infisicalKey: 'cloudflare-account-id',
    description:
      'Cloudflare account for Worker deploys. An identifier, not a credential: workflows read it from vars.',
    secret: false,
    lands: {
      workflow: {
        name: 'CLOUDFLARE_ACCOUNT_ID',
        environments: ['preview', 'staging', 'production'],
      },
    },
  },
] as const satisfies readonly EnvironmentEntry[]
