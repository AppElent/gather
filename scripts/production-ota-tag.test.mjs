import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, test } from 'vitest'

// The production tag writers (APP-2373) run the real `tag` and `tag-tv` job
// shells against a local bare remote, with `gh` stubbed to return a fixture
// job record and receipts. Nothing reaches GitHub or EAS.
const workflow = readFileSync('.github/workflows/mobile-update-production.yml', 'utf8')
const job = (name) => {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  const next = workflow.slice(start + 1).search(/\n {2}(?:#|[a-z-]+:\n)/)
  return next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next)
}
const writerShell = (name) => {
  const step = job(name).split('      - name: Move production tags\n')[1]
  const lines = step.split('run: |\n')[1].split('\n')
  const end = lines.findIndex((line) => line !== '' && !line.startsWith('          '))
  return lines.slice(0, end === -1 ? undefined : end).join('\n')
}
const writerEnv = (name, key) => job(name).match(new RegExp(`\\n {10}${key}: (.*)\\n`))[1]
const gatesOf = (name) => writerEnv(name, 'GATES').split(' ').map((step) => step.replaceAll('_', ' '))

const REPO = 'AppElent/gather'
const RUN = '4242'
const phoneSteps = [...gatesOf('tag'), ...['ios', 'android'].flatMap((p) => [`Publish ${p}`, `Record ${p} publication`, `Preserve ${p} publication`])]
const tvSteps = [...gatesOf('tag-tv'), 'Publish TV', 'Record TV publication', 'Preserve TV publication']

function setup() {
  const cwd = mkdtempSync(join(tmpdir(), 'ota-tag-'))
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('init', '-q', '--bare', 'remote.git')
  git('remote', 'add', 'origin', './remote.git')
  const commit = (name) => {
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', name, '--allow-empty')
    return git('rev-parse', 'HEAD')
  }
  const original = commit('original')
  const a = commit('A')
  const b = commit('B')
  git('checkout', '-q', '-b', 'side', original)
  const offMain = commit('off main')
  const other = commit('other')
  git('checkout', '-q', '--detach', b)
  git('push', '-q', 'origin', 'main')
  git('fetch', '-q', 'origin')
  // Checkout pins origin/main to the run's own SHA (A); main is now at B.
  git('update-ref', 'refs/remotes/origin/main', a)
  return { cwd, env, git, shas: { original, a, b, offMain, other } }
}

const receiptFor = (platform, commit, { attempt = '1', previous = '', channel = previous, tag = `ota-production-${platform}` } = {}) =>
  `${REPO}:${RUN}:${attempt}:production:${platform}:${commit}:${tag}:${previous}:${platform === 'tvos' ? '' : channel}\n`

// Runs one writer. `tags` sets the remote tags before the run (the checkout
// sees them too); `receipts` maps a platform to its receipt text.
function run(ctx, options) {
  const {
    writer = 'tag',
    platforms = writer === 'tag' ? 'ios android' : 'tvos',
    force = 'false',
    attempt = '1',
    artifactAttempt = attempt,
    succeeded = writer === 'tag' ? phoneSteps : tvSteps,
    publisher = writer === 'tag' ? 'publish' : 'publish-tv',
    listed = publisher,
    tags = {},
    receipts = {},
    pushFailures = 0,
    selected = ctx.shas.b,
  } = options
  const { cwd, env, git } = ctx
  for (const [tag, sha] of Object.entries(tags)) git('push', '-q', '-f', 'origin', `${sha}:refs/tags/${tag}`)
  git('fetch', '-q', '-f', '--tags', 'origin')
  const bin = join(cwd, 'bin')
  mkdirSync(bin, { recursive: true })
  const steps = writer === 'tag' ? phoneSteps : tvSteps
  const jobs = {
    total_count: 2,
    jobs: [
      { name: listed, steps: steps.map((name) => ({ name, conclusion: succeeded.includes(name) ? 'success' : 'skipped' })) },
      { name: writer, steps: [] },
    ],
  }
  writeFileSync(join(cwd, 'jobs.json'), JSON.stringify(jobs))
  for (const [platform, text] of Object.entries(receipts)) writeFileSync(join(cwd, `receipt-${platform}`), text)
  const stub = (name, body) => writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
  stub(
    'gh',
    `
    echo "gh $*" >> "$CALLS"
    case "$1" in
      api)
        [ "$3" = "repos/${REPO}/actions/runs/${RUN}/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" ] || exit 9
        cat "$FIXTURE/jobs.json" ;;
      run)
        [ "$2 $3 $4" = "download ${RUN} -n" ] || exit 9
        platform=\${5#ota-production-}; platform=\${platform%%-*}
        [ "$5" = "ota-production-$platform-${RUN}-${artifactAttempt}" ] && [ -f "$FIXTURE/receipt-$platform" ] || exit 1
        cp "$FIXTURE/receipt-$platform" "$7/publication-$platform.txt" ;;
      *) exit 9 ;;
    esac`,
  )
  stub('sleep', 'exit 0')
  stub(
    'git',
    `
    PATH="$REAL_PATH"
    if [ "$1" = push ]; then
      echo "push $*" >> "$CALLS"
      n=$(cat "$FIXTURE/pushes" 2>/dev/null || echo 0)
      echo $((n + 1)) > "$FIXTURE/pushes"
      [ "$n" -ge "$PUSH_FAILURES" ] || exit 1
    fi
    exec git "$@"`,
  )
  for (const file of ['calls', 'pushes']) rmSync(join(cwd, file), { force: true })
  writeFileSync(join(cwd, 'summary'), '')
  const result = spawnSync('/bin/bash', ['-eo', 'pipefail', '-c', writerShell(writer)], {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      PATH: `${bin}:${env.PATH}`,
      REAL_PATH: env.PATH,
      CALLS: join(cwd, 'calls'),
      FIXTURE: cwd,
      PUSH_FAILURES: String(pushFailures),
      GITHUB_REPOSITORY: REPO,
      GITHUB_RUN_ID: RUN,
      GITHUB_RUN_ATTEMPT: attempt,
      GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
      PUBLISH_JOB: publisher,
      SELECTED: selected,
      PLATFORMS: platforms,
      GATES: writerEnv(writer, 'GATES'),
      FORCE: force,
      CHANNEL_TAG: writer === 'tag' ? 'ota-production' : '',
    },
  })
  const remote = (tag) =>
    spawnSync('git', ['--git-dir=remote.git', 'rev-parse', '-q', '--verify', `refs/tags/${tag}`], { cwd, env, encoding: 'utf8' }).stdout.trim()
  const calls = existsSync(join(cwd, 'calls')) ? readFileSync(join(cwd, 'calls'), 'utf8') : ''
  return { status: result.status, stderr: result.stderr, remote, calls, summary: readFileSync(join(cwd, 'summary'), 'utf8') }
}

describe('production OTA tag writer', () => {
  let ctx
  beforeEach(() => {
    ctx = setup()
  })
  afterEach(() => rmSync(ctx.cwd, { recursive: true, force: true }))

  const all = (sha) => ({ 'ota-production-ios': sha, 'ota-production-android': sha, 'ota-production': sha })

  it('moves both platform tags and the channel tag forward', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, {
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }), android: receiptFor('android', b, { previous: original }) },
    })
    expect(result.status, result.stderr).toBe(0)
    for (const tag of ['ota-production-ios', 'ota-production-android', 'ota-production']) expect(result.remote(tag)).toBe(b)
    expect(result.summary).toContain('Published. Check Sentry')
  })

  it('moves the channel tag with iOS alone while Android is paused', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, {
      platforms: 'ios',
      succeeded: phoneSteps.filter((step) => !step.includes('android')),
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production')).toBe(b)
    expect(result.remote('ota-production-android')).toBe(original)
  })

  it('creates missing tags with an absent lease', () => {
    const { b } = ctx.shas
    const result = run(ctx, { platforms: 'ios', receipts: { ios: receiptFor('ios', b) } })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production')).toBe(b)
  })

  it('moves only the platform that published, never the channel tag, on a partial publication', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, {
      succeeded: phoneSteps.filter((step) => !step.includes('android')),
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production-android')).toBe(original)
    expect(result.remote('ota-production')).toBe(original)
    expect(result.summary).toContain('No confirmed android publication')
  })

  it('never moves a tag back on an ordinary run', () => {
    const { a, b } = ctx.shas
    const result = run(ctx, {
      platforms: 'ios',
      selected: a,
      tags: all(b),
      receipts: { ios: receiptFor('ios', a, { previous: b }) },
    })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production')).toBe(b)
    expect(result.summary).toContain('never moves a tag back')
    expect(result.summary).toContain('Do not republish')
    expect(result.calls).not.toContain('push')
  })

  it('moves the platform and channel tags of an authorized forced publish to an older commit', () => {
    const { a, b } = ctx.shas
    const result = run(ctx, {
      force: 'true',
      selected: a,
      tags: all(b),
      receipts: { ios: receiptFor('ios', a, { previous: b }), android: receiptFor('android', a, { previous: b }) },
    })
    expect(result.status, result.stderr).toBe(0)
    for (const tag of ['ota-production-ios', 'ota-production-android', 'ota-production']) expect(result.remote(tag)).toBe(a)
  })

  it('leaves the tags alone when this attempt published nothing', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, {
      succeeded: gatesOf('tag'),
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.remote('ota-production')).toBe(original)
    expect(result.calls).not.toContain('download')
    expect(result.summary).not.toContain('Published.')
  })

  it('leaves the tags alone when the publisher never ran', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, { listed: 'select', tags: all(original), receipts: { ios: receiptFor('ios', b) } })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.calls).not.toContain('push')
  })

  it.each([['Gate'], ['Guard ref on main'], ['Preserve ios publication']])(
    'fails without changing the tags when "%s" did not succeed',
    (step) => {
      const { original, b } = ctx.shas
      const result = run(ctx, {
        platforms: 'ios',
        succeeded: phoneSteps.filter((name) => name !== step),
        tags: all(original),
        receipts: { ios: receiptFor('ios', b, { previous: original }) },
      })
      expect(result.status).toBe(1)
      expect(result.remote('ota-production-ios')).toBe(original)
      expect(result.remote('ota-production')).toBe(original)
      expect(result.summary).toContain(`"${step}"`)
      expect(result.calls).not.toContain('download')
    },
  )

  it('refuses the receipt of an earlier attempt', () => {
    const { original, b } = ctx.shas
    const missing = run(ctx, {
      platforms: 'ios',
      attempt: '2',
      artifactAttempt: '1',
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(missing.status).toBe(1)
    expect(missing.remote('ota-production-ios')).toBe(original)
    expect(missing.summary).toContain('no ios receipt for attempt 2')
    const relabelled = run(ctx, {
      platforms: 'ios',
      attempt: '2',
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(relabelled.status).toBe(1)
    expect(relabelled.remote('ota-production-ios')).toBe(original)
    expect(relabelled.summary).toContain('another run, attempt')
  })

  it.each([
    ['another platform', (b, o) => receiptFor('android', b, { previous: o })],
    ['another tag', (b, o) => receiptFor('ios', b, { tag: 'ota-preview-ios', previous: o })],
    ['a short commit', (b, o) => receiptFor('ios', b.slice(0, 7), { previous: o })],
    ['two lines', (b, o) => receiptFor('ios', b, { previous: o }).repeat(2)],
  ])('refuses a receipt for %s', (_, make) => {
    const { original, b } = ctx.shas
    const result = run(ctx, { platforms: 'ios', tags: all(original), receipts: { ios: make(b, original) } })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.calls).not.toContain('push')
  })

  it('refuses a published commit that is not on main', () => {
    const { original, offMain } = ctx.shas
    const result = run(ctx, { platforms: 'ios', force: 'true', selected: offMain, tags: all(original), receipts: { ios: receiptFor('ios', offMain, { previous: original }) } })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.summary).toContain('not on main')
    expect(result.calls).not.toContain('push')
  })

  it('moves no tag at all when one receipt names another commit than the selected one', () => {
    const { original, a, b } = ctx.shas
    const result = run(ctx, {
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }), android: receiptFor('android', a, { previous: original }) },
    })
    expect(result.status).toBe(1)
    for (const tag of ['ota-production-ios', 'ota-production-android', 'ota-production']) expect(result.remote(tag)).toBe(original)
    expect(result.summary).toContain('not the selected')
    expect(result.calls).not.toContain('push')
  })

  it('refuses a receipt for another main commit than the selected one', () => {
    const { original, a } = ctx.shas
    const result = run(ctx, { platforms: 'ios', tags: all(original), receipts: { ios: receiptFor('ios', a, { previous: original }) } })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.calls).not.toContain('push')
  })

  it('accepts an uppercase selected commit', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, { platforms: 'ios', selected: b.toUpperCase(), tags: all(original), receipts: { ios: receiptFor('ios', b, { previous: original }) } })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(b)
  })

  it('moves no platform tag when the channel tag would move back on an ordinary run', () => {
    const { original, b, other } = ctx.shas
    const result = run(ctx, {
      platforms: 'ios',
      tags: { ...all(original), 'ota-production': other },
      receipts: { ios: receiptFor('ios', b, { previous: original, channel: other }) },
    })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(original)
    expect(result.remote('ota-production')).toBe(other)
    expect(result.calls).not.toContain('push')
  })

  it('never overwrites a channel tag changed since publication', () => {
    const { original, a, b } = ctx.shas
    const result = run(ctx, {
      platforms: 'ios',
      force: 'true',
      tags: { ...all(original), 'ota-production': a },
      receipts: { ios: receiptFor('ios', b, { previous: original, channel: original }) },
    })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production')).toBe(a)
    expect(result.summary).toContain('Do not republish')
  })

  it('refuses receipts that disagree on the channel lease', () => {
    const { original, a, b } = ctx.shas
    const result = run(ctx, {
      tags: all(original),
      receipts: { ios: receiptFor('ios', b, { previous: original }), android: receiptFor('android', b, { previous: original, channel: a }) },
    })
    expect(result.status).toBe(1)
    expect(result.calls).not.toContain('push')
  })

  it('retries a rejected push with the receipt lease', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, { platforms: 'ios', pushFailures: 2, tags: all(original), receipts: { ios: receiptFor('ios', b, { previous: original }) } })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-ios')).toBe(b)
    expect(result.remote('ota-production')).toBe(b)
  })

  it('never overwrites a tag another writer moved since the lease', () => {
    const { original, other, b } = ctx.shas
    const result = run(ctx, {
      platforms: 'ios',
      tags: { ...all(original), 'ota-production-ios': other },
      receipts: { ios: receiptFor('ios', b, { previous: original }) },
    })
    expect(result.status).toBe(1)
    expect(result.calls.match(/^push /gm)).toHaveLength(3)
    expect(result.remote('ota-production-ios')).toBe(other)
    expect(result.remote('ota-production')).toBe(original)
    expect(result.summary).toContain('Do not republish')
  })

  it('moves only ota-production-tvos for a TV publication', () => {
    const { original, b } = ctx.shas
    const result = run(ctx, {
      writer: 'tag-tv',
      tags: { ...all(original), 'ota-production-tvos': original },
      receipts: { tvos: receiptFor('tvos', b, { previous: original }) },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.remote('ota-production-tvos')).toBe(b)
    expect(result.remote('ota-production')).toBe(original)
    expect(result.remote('ota-production-ios')).toBe(original)
  })

  it('never moves the TV tag back', () => {
    const { a, b } = ctx.shas
    const result = run(ctx, { writer: 'tag-tv', selected: a, tags: { 'ota-production-tvos': b }, receipts: { tvos: receiptFor('tvos', a, { previous: b }) } })
    expect(result.status).toBe(1)
    expect(result.remote('ota-production-tvos')).toBe(b)
  })
})

describe('production OTA workflow shape', () => {
  test.each(['publish', 'publish-tv'])('%s installs dependencies read-only and never pushes', (name) => {
    const text = job(name)
    expect(text).toMatch(/permissions:\n {6}contents: read\n/)
    expect(text).toContain('persist-credentials: false')
    expect(text).toContain('pnpm install --frozen-lockfile')
    expect(text).not.toMatch(/git (tag|push)/)
    expect(text).not.toContain('concurrency:')
  })

  test.each(['tag', 'tag-tv'])('%s is a separate writer without installs or secrets', (name) => {
    const text = job(name)
    expect(text).toContain("if: always() && github.ref == 'refs/heads/main'")
    expect(text).toMatch(/contents: write\n/)
    expect(text).toContain('actions: read')
    expect(text).toContain('persist-credentials: false')
    expect(text).toContain('if [ "$GITHUB_REF" != refs/heads/main ]')
    for (const forbidden of ['pnpm', 'setup-node', 'secrets.', 'npm ', 'node ']) expect(text).not.toContain(forbidden)
  })

  test('one run at a time through tag completion', () => {
    expect(workflow).toMatch(/\nconcurrency:\n {2}group: \$\{\{ github\.ref == 'refs\/heads\/main' && github\.ref_protected && 'mobile-update-production'/)
    expect(workflow).toContain('  cancel-in-progress: false')
  })

  test.each([
    ['publish', 'ios', 'Publish ios', 'Upload ios source maps'],
    ['publish', 'android', 'Publish android', 'Upload android source maps'],
    ['publish-tv', 'tvos', 'Publish TV', 'Upload TV source maps'],
  ])('%s preserves the %s receipt before uploading source maps', (name, platform, publish, upload) => {
    const text = job(name)
    const label = platform === 'tvos' ? 'TV' : platform
    const order = [publish, `Record ${label} publication`, `Preserve ${label} publication`, upload].map((step) => text.indexOf(`- name: ${step}\n`))
    expect(order.every((at) => at > 0)).toBe(true)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
    const publishStep = text.slice(order[0], order[1])
    expect(publishStep).toContain('--defer-upload')
    expect(text.slice(order[3])).toContain('--upload-only')
    expect(text).toContain(`name: ota-production-${platform}-\${{ github.run_id }}-\${{ github.run_attempt }}`)
    expect(text).toContain(`$GITHUB_REPOSITORY:$GITHUB_RUN_ID:$GITHUB_RUN_ATTEMPT:production:${platform}:$(git rev-parse HEAD):ota-production-${platform}:$PREVIOUS`)
  })

  test.each([
    ['publish', 'Publish ios'],
    ['publish-tv', 'Publish TV'],
  ])('%s publishes an older candidate with this workflow\'s wrapper and no Sentry token', (name, publish) => {
    const text = job(name)
    const restore = text.indexOf('- name: Take the publish script from this workflow\n')
    expect(restore).toBeGreaterThan(text.indexOf('- name: Gate'))
    expect(restore).toBeLessThan(text.indexOf(`- name: ${publish}\n`))
    expect(text).toContain('run: git checkout "$GITHUB_SHA" -- apps/mobile/scripts/publish-update.mjs')
    for (const step of text.split('      - name: ').filter((step) => step.startsWith('Publish '))) {
      expect(step).not.toContain('SENTRY_AUTH_TOKEN')
    }
  })

  test.each(['publish', 'publish-tv'])('%s refuses to publish without Sentry configuration', (name) => {
    const text = job(name)
    const check = text.split('      - name: Check Sentry configuration\n')[1].split('\n      - ')[0]
    for (const name of ['SENTRY_AUTH_TOKEN', 'VITE_SENTRY_ORG', 'VITE_SENTRY_PROJECT']) expect(check).toContain(`[ -n "$${name}" ]`)
    expect(text.indexOf('- name: Check Sentry configuration')).toBeLessThan(text.indexOf('run: pnpm install'))
    const run = (vars) => spawnSync('/bin/bash', ['-eo', 'pipefail', '-c', check.split('run: |\n')[1]], { env: { PATH: process.env.PATH, ...vars } }).status
    const all = { SENTRY_AUTH_TOKEN: 'fixture', VITE_SENTRY_ORG: 'example', VITE_SENTRY_PROJECT: 'gather' }
    expect(run(all)).toBe(0)
    for (const key of Object.keys(all)) expect(run({ ...all, [key]: '' })).toBe(1)
  })

  test.each([
    ['tag', 'select'],
    ['tag-tv', 'select-tv'],
  ])('%s checks receipts against the %s job, which an explicit ref resolves to a commit', (name, select) => {
    expect(job(name)).toContain(`needs: [${select}, `)
    expect(writerEnv(name, 'SELECTED')).toBe(`\${{ needs.${select}.outputs.sha }}`)
    expect(job('select')).toContain('sha=$(gh api "repos/$GITHUB_REPOSITORY/commits/$REF" --jq .sha)')
  })

  test('only an authorized manual run forces the phone writer, never TV', () => {
    expect(writerEnv('tag', 'FORCE')).toBe("${{ inputs.force && 'true' || 'false' }}")
    expect(writerEnv('tag-tv', 'FORCE')).toBe("'false'")
  })
})
