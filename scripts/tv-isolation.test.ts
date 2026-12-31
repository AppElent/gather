/**
 * The Apple TV app aliases `react-native` to a fork (ADR 0052). A leak of the
 * fork into the phone, or a moved React Native, would break installed iPhone
 * apps, so the lockfile must keep the two apart.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import phoneConfig from '../apps/mobile/app.config'
import tvConfig from '../apps/tv/app.config'

const repo = path.resolve(__dirname, '..')
const lockfile = fs.readFileSync(path.join(repo, 'pnpm-lock.yaml'), 'utf8')

afterEach(() => vi.unstubAllEnvs())

/** The lockfile's `importers` block for one workspace package. */
function importer(name: string): string {
  const [, rest] = lockfile.split(`\n  ${name}:\n`)
  if (rest === undefined) throw new Error(`no importer ${name}`)
  return rest.split(/\n {2}\S/)[0]
}

/** One top-level lockfile section, as entry key to the [name, version] pairs it depends on. */
function entries(lock: string, section: string) {
  const body = lock.split(`\n${section}:\n`)[1]?.split(/\n(?=\S)/)[0]
  if (body === undefined) throw new Error(`no ${section} section`)
  const unquote = (text: string) => text.replace(/^'(.*)'$/, '$1')
  const found = new Map<string, [name: string, version: string][]>()
  let dependencies: [string, string][] = []
  let inDependencies = false
  let name = ''
  // YAML writes a key past 1024 characters, such as a patched package's, as
  // `? key` then `: value`: fold it back to `key:` and its value's first line.
  const folded = body.replace(/^ {2}\? (.+)\n {2}: (.+)$/gm, '  $1:\n    $2')
  for (const line of folded.split('\n')) {
    const [, indent, key, value] = /^( +)('[^']+'|\S+?):(?: (.+))?$/.exec(line) ?? []
    if (key === undefined) continue
    if (indent.length === 2) {
      dependencies = []
      found.set(unquote(key), dependencies)
    } else if (indent.length === 4) {
      inDependencies = /^(dev|optional)?dependencies$/i.test(key)
    } else if (inDependencies && indent.length === 6) {
      name = unquote(key)
      if (value) dependencies.push([name, unquote(value)])
    } else if (inDependencies && key === 'version') {
      dependencies.push([name, unquote(value)])
    }
  }
  return found
}

/** What `importerName` reaches, workspace links included, each with the path to it. */
function closure(lock: string, importerName: string): Map<string, string[]> {
  const importers = entries(lock, 'importers')
  const snapshots = entries(lock, 'snapshots')
  const reached = new Map<string, string[]>([[importerName, [importerName]]])
  // A Map iterates entries added during the loop, so this visits the whole closure.
  for (const [id, trail] of reached) {
    const dependencies = importers.get(id) ?? snapshots.get(id)
    // Failing on an edge the walk cannot follow keeps it from passing unseen.
    if (!dependencies) throw new Error(`cannot resolve ${trail.join(' > ')}`)
    for (const [name, version] of dependencies) {
      const target = version.startsWith('link:')
        ? path.posix.join(importers.has(id) ? id : '.', version.slice('link:'.length))
        : snapshots.has(version) // an alias spells out the package it resolves
          ? version
          : `${name}@${version}`
      if (!reached.has(target)) reached.set(target, [...trail, target])
    }
  }
  return reached
}

/** The dependency paths by which one workspace package reaches the tvOS fork. */
function forkPaths(lock: string, importerName: string) {
  return [...closure(lock, importerName)]
    .filter(([id]) => /^@?react-native-tvos[@/]/.test(id))
    .map(([, trail]) => trail.join(' > '))
}

function reactNative(name: string) {
  return /\n {6}react-native:\n {8}specifier: (.+)\n {8}version: ([^(\n]+)/
    .exec(importer(name))
    ?.slice(1)
}

test('the phone resolves stock react-native', () => {
  expect(reactNative('apps/mobile')).toEqual(['0.88.2', '0.88.2'])
  expect(importer('apps/mobile')).not.toContain('react-native-tvos')
})

test('nothing the phone depends on, directly or transitively, resolves the tvOS fork', () => {
  expect(forkPaths(lockfile, 'apps/mobile')).toEqual([])
})

test('a fork that only a transitive phone dependency resolves is found', () => {
  const leaked = `lockfileVersion: '9.0'

importers:

  apps/mobile:
    dependencies:
      '@gather/core':
        specifier: workspace:*
        version: link:../../packages/core
      direct:
        specifier: 1.0.0
        version: 1.0.0(0123abc)

  packages/core:
    devDependencies:
      from-core:
        specifier: 1.0.0
        version: 1.0.0

packages:

snapshots:

  '@scope/nested@1.0.0':
    optionalDependencies:
      react-native: react-native-tvos@0.88.1-0(react@19.3.0)

  direct@1.0.0(0123abc):
    dependencies:
      '@scope/nested': 1.0.0
    transitivePeerDependencies:
      - supports-color

  from-core@1.0.0:
    dependencies:
      '@react-native-tvos/virtualized-lists': 0.88.1-0

  '@react-native-tvos/virtualized-lists@0.88.1-0': {}

  react-native-tvos@0.88.1-0(react@19.3.0): {}
`
  expect(forkPaths(leaked, 'apps/mobile')).toEqual([
    'apps/mobile > packages/core > from-core@1.0.0 > @react-native-tvos/virtualized-lists@0.88.1-0',
    'apps/mobile > direct@1.0.0(0123abc) > @scope/nested@1.0.0 > react-native-tvos@0.88.1-0(react@19.3.0)',
  ])
  expect(() =>
    forkPaths(leaked.replace('direct@1.0.0(0123abc):', 'direct@2.0.0:'), 'apps/mobile'),
  ).toThrow('cannot resolve apps/mobile > direct@1.0.0(0123abc)')
  // A long snapshot key, as a patched package gets, is written as `? key` / `: value`.
  const explicitKey = leaked.replace(
    '  direct@1.0.0(0123abc):\n    dependencies:',
    '  ? direct@1.0.0(0123abc)\n  : dependencies:',
  )
  expect(explicitKey).toContain('? direct@')
  expect(forkPaths(explicitKey, 'apps/mobile')).toEqual(forkPaths(leaked, 'apps/mobile'))
})

test('the TV app resolves the tvOS fork', () => {
  expect(forkPaths(lockfile, 'apps/tv')).not.toEqual([])
  expect(reactNative('apps/tv')).toEqual([
    'npm:react-native-tvos@0.88.1-0',
    'react-native-tvos@0.88.1-0',
  ])
})

test("nothing the TV app depends on, directly or transitively, resolves the phone's react-native", () => {
  const stock = [...closure(lockfile, 'apps/tv')].filter(([id]) => id.startsWith('react-native@'))
  expect(stock.map(([, trail]) => trail.join(' > '))).toEqual([])
})

test.each(['production', 'preview', 'development'])(
  "the TV app takes the phone app's identity for %s",
  (variant) => {
    vi.stubEnv('APP_VARIANT', variant)
    const identity = (appConfig: typeof tvConfig) => {
      const { name, scheme, ios } = appConfig({ config: {} } as Parameters<typeof tvConfig>[0])
      return { name, scheme, id: ios?.bundleIdentifier, team: ios?.appleTeamId }
    }
    expect(identity(tvConfig).id).toMatch(/^com\.appelent\.gather/)
    expect(identity(tvConfig)).toEqual(identity(phoneConfig))
  },
)

/**
 * expo-updates reports tvOS as `ios`, so only the EAS project keeps a TV update
 * off phones: the TV app has its own project, update URL and channels (APP-860).
 */
const appJson = (app: string) =>
  JSON.parse(fs.readFileSync(path.join(repo, 'apps', app, 'app.json'), 'utf8')).expo
const easJson = (app: string) =>
  JSON.parse(fs.readFileSync(path.join(repo, 'apps', app, 'eas.json'), 'utf8'))

test('a TV update cannot reach a phone build: the TV app has its own EAS project', () => {
  const phone = appJson('mobile')
  const tv = appJson('tv')
  const tvProject = tv.extra?.eas?.projectId
  expect(tvProject).toMatch(/^[0-9a-f-]{36}$/)
  expect(tvProject).not.toBe(phone.extra.eas.projectId)
  expect(tv.slug).not.toBe(phone.slug)
  // EAS links a build by the resolved slug, which app.config.ts sets.
  expect(tvConfig({ config: tv } as Parameters<typeof tvConfig>[0]).slug).toBe(tv.slug)
  expect(tv.updates.url).toBe(`https://u.expo.dev/${tvProject}`)
  expect(tv.updates.url).not.toBe(phone.updates.url)
  expect(tv.owner).toBe(phone.owner)
})

// The Preview variant builds only ad hoc: TestFlight takes the production build
// (mobile distribution 3.0, APP-1381).
const TV_PROFILES = { production: 'production', 'preview-internal': 'preview', development: 'development' }

test.each(Object.entries(TV_PROFILES))(
  'the TV app has a %s build profile on its own %s channel',
  (profileName, variant) => {
    const profile = easJson('tv').build[profileName]
    expect(profile).toMatchObject({
      channel: variant,
      environment: variant,
      env: { APP_VARIANT: variant, EXPO_TV: '1' },
    })
  },
)

test('the TV app has exactly the three variant profiles, and Preview builds only ad hoc', () => {
  const { build } = easJson('tv')
  expect(Object.keys(build).sort()).toEqual(Object.keys(TV_PROFILES).sort())
  expect(build['preview-internal'].distribution).toBe('internal')
  expect(build['preview-internal'].extends).toBeUndefined()
})

test('the TV build number comes from its own project, separate from the phone', () => {
  expect(easJson('tv').cli.appVersionSource).toBe('remote')
  for (const profile of ['production', 'preview-internal']) {
    expect(easJson('tv').build[profile].autoIncrement).toBe(true)
  }
})

test('only the production TV profile submits to the shared App Store record', () => {
  const { submit } = easJson('tv')
  expect(Object.keys(submit)).toEqual(['production'])
  expect(submit.production.ios.ascAppId).toBe(easJson('mobile').submit.production.ios.ascAppId)
})

test.each(Object.values(TV_PROFILES))('the %s TV catalog has all scales and layers', (variant) => {
  vi.stubEnv('APP_VARIANT', variant)
  const config = tvConfig({ config: appJson('tv') } as Parameters<typeof tvConfig>[0])
  const plugin = config.plugins?.find((p) => Array.isArray(p) && p[0] === '@react-native-tvos/config-tv')
  if (!Array.isArray(plugin)) throw new Error('TV plugin missing')
  const images = plugin[1]?.appleTVImages
  const check = (file: string, width: number, height: number) => {
    expect(file.startsWith(`./assets/images/${variant}/`)).toBe(true)
    const png = fs.readFileSync(path.join(repo, 'apps/tv', file))
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height])
  }
  for (const layer of ['back', 'middle', 'front']) {
    check(images.iconLayers[layer], 1280, 768)
    check(images.iconSmallLayers[layer], 400, 240)
    check(images.iconSmall2xLayers[layer], 800, 480)
  }
  check(images.topShelf, 1920, 720)
  check(images.topShelf2x, 3840, 1440)
  check(images.topShelfWide, 2320, 720)
  check(images.topShelfWide2x, 4640, 1440)
})

test('TV provisioning uses the shared workspace and never writes phone or web settings', async () => {
  const tv = await import('../apps/tv/env.manifest')
  const root = await import('../env.manifest')
  const workspace = (dir: string) =>
    JSON.parse(fs.readFileSync(path.join(repo, dir, '.infisical.json'), 'utf8')).workspaceId
  expect(workspace('apps/tv')).toBe(workspace('.'))
  expect(tv.ENV_CONFIG.source.paths).toEqual(root.ENV_CONFIG.source.paths)
  for (const entry of tv.ENTRIES) {
    const source = root.ENTRIES.find((e) => e.key === entry.key)
    expect(source?.infisicalKey).toBe(entry.infisicalKey)
    expect(source?.secret).toBe(entry.secret)
    const consumer = entry.secret || entry.key === 'sentryOrg' || entry.key === 'sentryProject'
      ? 'eas-tooling' : 'expo-build'
    expect(Object.keys(entry.lands)).toEqual([consumer])
    expect(entry.lands[consumer]?.environments).toEqual(['staging', 'production'])
  }
})

const previewWorkflow = fs.readFileSync(path.join(repo, '.github/workflows/mobile-update.yml'), 'utf8')
const [publishers, phoneTags, tvTags] = previewWorkflow.split(/\n  tag(?:-tv)?:\n/)
const [phonePreview, backend, tvPreview] = publishers.split(/\n  tv-(?:backend|publish):\n/)

test('Deploy permits the TV backend lookup without granting it to either publisher', () => {
  const deploy = fs.readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8')
  const caller = deploy.split('\n  mobile:\n')[1].split(/\n  \w/)[0]
  expect(caller).toContain('uses: ./.github/workflows/mobile-update.yml')
  expect(caller).toMatch(/^      actions: read$/m)
  expect(caller).toMatch(/^      contents: write$/m)
  expect(backend).toContain('permissions: { actions: read }')
  for (const writer of [phoneTags, tvTags]) {
    expect(writer).toContain('contents: write')
    expect(writer).toContain('github.run_attempt')
    expect(writer).toContain('git push --force-with-lease')
    expect(writer).not.toContain('pnpm install')
  }
  for (const publisher of [phonePreview, tvPreview]) {
    expect(publisher).toContain('contents: read')
    expect(publisher).toContain('persist-credentials: false')
    expect(publisher).not.toContain('git push')
    expect(publisher).not.toContain('actions: read')
  }
})

test('a missing Expo token skips every phone step after the warning, including checkout', () => {
  const [, guard, token, ...steps] = phonePreview.split(/^      - /m)
  // Guard ref comes first and has no `if:`, so even a run without a token refuses another ref.
  expect(guard).toMatch(/^name: Guard ref\n\s+run: \|\n\s+if \[ "\$GITHUB_REF" != refs\/heads\/main \]/)
  expect(token).toContain('echo "ok=false"')
  expect(steps[0]).toContain('actions/checkout@')
  for (const step of steps) {
    expect(step).toContain("if: steps.token.outputs.ok == 'true'")
  }
  expect(phonePreview).not.toContain('github.event.workflow_run.head_sha')
  expect(phonePreview).not.toContain('apps/tv/')
})

test('phone and TV queue separately through their tag writers and TV checks the deployed main commit', () => {
  // Workflow level, so a run holds its queue from the gate through the tag write (APP-2370).
  const group = /^concurrency:\n  group: >-\n((?:    .*\n)+)  cancel-in-progress: false$/m.exec(previewWorkflow)![1].replace(/\s+/g, ' ')
  expect(group).toContain("github.event_name == 'workflow_run' && (vars.TV_ENABLED == 'true'")
  expect(group).toContain("github.event.workflow_run.event == 'push'")
  expect(group).toContain("'tv-update-preview' || format('tv-update-preview-skipped-{0}', github.run_id))")
  expect(group).toContain(
    "(github.ref == 'refs/heads/main' && github.ref_protected && 'mobile-update-preview' || format('mobile-update-preview-refused-{0}', github.run_id))",
  )
  expect(previewWorkflow.match(/concurrency:/g)).toHaveLength(1)
  expect(backend).not.toContain('workflow_run.conclusion')
  expect(backend).toContain("github.event.workflow_run.event == 'push'")
  expect(backend).toContain('actions/runs/$RUN_ID/jobs')
  expect(tvPreview).toContain("needs.tv-backend.outputs.deployed == 'true' &&")
  expect(tvPreview).toContain('needs.tv-backend.outputs.attempt == github.run_attempt')
  expect(backend).toContain('echo "attempt=$GITHUB_RUN_ATTEMPT" >> "$GITHUB_OUTPUT"')
  expect(tvPreview).toContain('ref: ${{ github.event.workflow_run.head_sha }}')
  expect(tvPreview).toContain('git merge-base --is-ancestor HEAD origin/main')
  expect(tvPreview).toContain('test -f apps/tv/fingerprint.config.js')
})

test.each([
  ['success', 'current', 'true'],
  ['success', 'other', 'false'],
  ['failure', 'current', 'false'],
  ['skipped', 'current', 'false'],
])('TV checks production (%s, %s) independently of a failed phone preview', (conclusion, sha, expected) => {
  const filter = backend.match(/jq -r --arg sha "\$SHA" '([^']+)'/)?.[1]
  if (!filter) throw new Error('Missing backend result filter')
  const jobs = [
    { name: 'production / deploy', head_sha: sha, conclusion },
    { name: 'mobile / publish', head_sha: 'current', conclusion: 'failure' },
    { name: 'staging / deploy', head_sha: 'current', conclusion: 'success' },
  ]
  const result = execFileSync('jq', ['-r', '--arg', 'sha', 'current', filter], {
    input: JSON.stringify({ jobs }), encoding: 'utf8',
  })
  expect(result.trim()).toBe(expected)
})
