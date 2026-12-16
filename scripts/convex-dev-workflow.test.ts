import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The Convex dev push (APP-1126, deployments standard 1.5.0): main's functions
// reach the shared dev deployment after each backend merge, on their own queue,
// with a dev: key that only the `dev` GitHub Environment holds
// (src/lib/__tests__/envManifest.test.ts pins that landing).
const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const workflow = read('.github/workflows/convex-dev.yml')
const otherWorkflows = readdirSync(new URL('.github/workflows/', root))
  .filter(name => name !== 'convex-dev.yml')
  .map(name => ({ name, text: read(`.github/workflows/${name}`) }))
const code = workflow
  .split('\n')
  .filter(line => !/^\s*#/.test(line))
  .join('\n')

// The `run: |` block of the step with this name, dedented.
function stepScript(name: string) {
  const lines = workflow.split('\n')
  const at = lines.findIndex(line => line.trim() === `- name: ${name}`)
  expect(at, `workflow has a "${name}" step`).not.toBe(-1)
  const start = lines.findIndex((line, i) => i > at && /^\s+run: \|$/.test(line))
  const indent = (lines[start + 1].match(/^\s*/) ?? [''])[0].length
  const body: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && (line.match(/^\s*/) ?? [''])[0].length < indent) break
    body.push(line.slice(indent))
  }
  return body.join('\n')
}

function run(script: string, env: Record<string, string>) {
  // Only these variables, so the guards see exactly the sample values. Cast:
  // the typed ProcessEnv (worker-configuration.d.ts) requires the app's names.
  const only = { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv
  return spawnSync('bash', ['-e', '-c', script], { env: only, encoding: 'utf8' })
}

describe('convex-dev.yml', () => {
  it('runs on backend merges to main and by manual dispatch', () => {
    expect(workflow).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n/m)
    for (const path of [
      'convex/**',
      'convex.json',
      'packages/core/**',
      'pnpm-lock.yaml',
      '.github/workflows/convex-dev.yml',
    ])
      expect(workflow, `paths filter lists ${path}`).toContain(`      - "${path}"`)
    expect(workflow).toMatch(/^ {2}workflow_dispatch:$/m)
  })

  it('watches every workspace package the Convex functions import', () => {
    const imports = new Set<string>()
    const walk = (dir: URL) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '_generated') continue
        if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir))
        else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts'))
          for (const [, pkg] of readFileSync(new URL(entry.name, dir), 'utf8').matchAll(
            /from '@gather\/([a-z-]+)/g,
          ))
            imports.add(pkg)
      }
    }
    walk(new URL('convex/', root))
    expect([...imports]).toEqual(['core'])
    for (const pkg of imports) expect(workflow).toContain(`      - "packages/${pkg}/**"`)
  })

  it('has its own queue and never touches staging or production', () => {
    expect(workflow).toMatch(/^concurrency:\n {2}group: deploy-dev\n {2}cancel-in-progress: false$/m)
    expect(workflow).not.toMatch(/^\s+needs:/m)
    expect(code).not.toMatch(/production|staging|--prod|--cmd|workflow_call/)
    expect(workflow).toMatch(/^ {4}environment: dev$/m)
    expect(workflow).toMatch(/run: pnpm exec convex deploy$/m)
    for (const { name, text } of otherWorkflows) {
      expect(text, `${name} uses another concurrency group`).not.toMatch(/deploy-dev/)
      expect(text, `${name} does not wait for the dev push`).not.toMatch(/convex-dev/)
    }
  })

  it('checks the key before checkout and accepts only a dev: key', () => {
    expect(workflow.indexOf('- name: Check dev key')).toBeLessThan(
      workflow.indexOf('actions/checkout@'),
    )
    const script = stepScript('Check dev key')
    const cases: { key: string | undefined; ok: boolean }[] = [
      { key: 'dev:basic-ibex-235|secret', ok: true },
      { key: undefined, ok: false },
      { key: '', ok: false },
      { key: 'prod:limitless-bulldog-972|secret', ok: false },
      { key: 'preview:eric-jansen:gather|secret', ok: false },
      { key: ' dev:leading-space|secret', ok: false },
    ]
    for (const { key, ok } of cases) {
      const result = run(script, key === undefined ? {} : { CONVEX_DEPLOY_KEY: key })
      expect(result.status === 0, `key ${JSON.stringify(key)}: ${result.stdout}`).toBe(ok)
      if (!ok) {
        expect(result.stdout).toMatch(
          /^::error::CONVEX_DEPLOY_KEY in the dev Environment is missing or not a dev: key\.$/m,
        )
        if (key) expect(result.stdout).not.toContain(key)
      }
    }
  })

  it('refuses any ref but main', () => {
    expect(workflow).toMatch(/- name: Guard ref\n\s+if: github\.ref != 'refs\/heads\/main'\n/)
    const result = run(stepScript('Guard ref'), { GITHUB_REF: 'refs/heads/feature' })
    expect(result.status).toBe(1)
    expect(result.stdout).toMatch(
      /^::error::Dev pushes run from main only \(got refs\/heads\/feature\)\.$/m,
    )
  })

  it('lists the functions on dev in the run summary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'convex-dev-'))
    const spec = {
      url: 'https://basic-ibex-235.convex.cloud',
      functions: [
        { identifier: 'tasks.js:list', functionType: 'Query' },
        { identifier: 'groups.js:mine', functionType: 'Query' },
      ],
    }
    writeFileSync(
      join(dir, 'pnpm'),
      `#!/usr/bin/env bash\n[ "$*" = "exec convex function-spec" ] || exit 9\necho '${JSON.stringify(spec)}'\n`,
    )
    chmodSync(join(dir, 'pnpm'), 0o755)
    const summary = join(dir, 'summary.md')
    const result = run(stepScript('Function spec'), {
      PATH: `${dir}:${process.env.PATH}`,
      RUNNER_TEMP: dir,
      GITHUB_STEP_SUMMARY: summary,
    })
    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(summary, 'utf8')).toBe(
      '### Functions on dev: 2\n```\ngroups.js:mine\ntasks.js:list\n```\n',
    )
  })
})

describe('deploy migrations', () => {
  it('runs the same script after each backend push, before production seeds and never on staging', () => {
    const web = read('.github/workflows/deploy-web.yml')
    const step = 'run: bash scripts/run-migrations.sh'
    expect(workflow).toContain('- "scripts/run-migrations.sh"')
    expect(workflow.indexOf(step)).toBeGreaterThan(
      workflow.indexOf('run: pnpm exec convex deploy'),
    )
    expect(web).toContain(`- name: Run migrations
        if: inputs.environment == 'production'
        timeout-minutes: 9
        ${step}`)
    expect(web.indexOf(step)).toBeGreaterThan(
      web.indexOf('pnpm exec convex deploy'),
    )
    expect(web.indexOf(step)).toBeLessThan(
      web.indexOf('pnpm exec convex run seed:'),
    )
  })

  it.each(['failed', 'canceled', 'inProgress', 'success'] as const)(
    'handles %s without printing raw errors',
    (state) => {
      const dir = mkdtempSync(join(tmpdir(), 'deploy-migrations-'))
      const summary = join(dir, 'summary.md')
      writeFileSync(
        join(dir, 'pnpm'),
        `#!/usr/bin/env bash
case "$4" in
  migrations:runAll) touch "$RUNNER_TEMP/started"; echo private ;;
  migrations:status)
    state=${state === 'inProgress' ? 'inProgress' : 'unknown'}
    if [ -f "$RUNNER_TEMP/started" ]; then state=${state}; fi
    echo '[{"name":"migrations:backfillExample","state":"'"$state"'","processed":7,"isDone":true,"error":"private"}]' ;;
  *) exit 9 ;;
esac
`,
        { mode: 0o755 },
      )
      const result = run(read('scripts/run-migrations.sh'), {
        PATH: `${dir}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        GITHUB_STEP_SUMMARY: summary,
        MIGRATION_TIMEOUT: '10',
        MIGRATION_POLL: state === 'inProgress' ? '20' : '0',
      })
      const ok = state === 'success'
      expect(result.status, result.stderr).toBe(ok ? 0 : 1)
      const report = readFileSync(summary, 'utf8')
      expect(report + result.stdout + result.stderr).not.toContain('private')
      expect(report).toContain(
        `migrations:backfillExample | ${state} | 7`,
      )
      if (!ok) expect(result.stdout).toMatch(/::error::.*backfillExample/)
    },
  )
})

it('starts nothing when the series is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-migrations-'))
  const summary = join(dir, 'summary.md')
  writeFileSync(
    join(dir, 'pnpm'),
    `#!/usr/bin/env bash\n[ "$4" = migrations:status ] || exit 9\necho '[]'\n`,
    { mode: 0o755 },
  )
  const result = run(read('scripts/run-migrations.sh'), {
    PATH: `${dir}:${process.env.PATH}`,
    RUNNER_TEMP: dir,
    GITHUB_STEP_SUMMARY: summary,
  })
  expect(result.status, result.stderr).toBe(0)
  expect(readFileSync(summary, 'utf8')).toContain('None in the series.')
})

it.each([
  ['fails after printing an empty series', `echo '[]'; exit 1`],
  ['prints nothing', 'exit 0'],
  ['prints null', 'echo null'],
])('does not take a status call that %s for an empty series', (_case, status) => {
  const dir = mkdtempSync(join(tmpdir(), 'unread-migrations-'))
  const summary = join(dir, 'summary.md')
  writeFileSync(join(dir, 'pnpm'), `#!/usr/bin/env bash\n${status}\n`, { mode: 0o755 })
  writeFileSync(summary, '')
  const result = run(read('scripts/run-migrations.sh'), {
    PATH: `${dir}:${process.env.PATH}`,
    RUNNER_TEMP: dir,
    GITHUB_STEP_SUMMARY: summary,
  })
  expect(result.status).toBe(1)
  expect(result.stdout).toContain('::error::')
  expect(readFileSync(summary, 'utf8')).not.toContain('None in the series.')
})

describe('migration recovery', () => {
  it.each([
    ['failed', 'failed', 1],
    ['inProgress', 'unknown', 0],
    ['unknown', 'changed', 1],
  ] as const)('checks the transition from %s to %s', (before, after, exit) => {
    const dir = mkdtempSync(join(tmpdir(), 'resume-migrations-'))
    const summary = join(dir, 'summary.md')
    writeFileSync(join(dir, 'pnpm'), `#!/usr/bin/env bash
starts="$RUNNER_TEMP/starts"
case "$4" in
  migrations:runAll) echo start >> "$starts" ;;
  migrations:status)
    name=migrations:backfillExample
    state=${before}
    if [ -f "$starts" ]; then state=${after}; fi
    if [ "$state" = changed ]; then name=migrations:another; fi
    if [ -f "$starts" ] && [ "$(wc -l < "$starts")" -eq 2 ]; then state=success; fi
    echo '[{"name":"'"$name"'","state":"'"$state"'","processed":1,"isDone":true}]' ;;
  *) exit 9 ;;
esac
`, { mode: 0o755 })
    const result = run(read('scripts/run-migrations.sh'), {
      PATH: `${dir}:${process.env.PATH}`,
      RUNNER_TEMP: dir,
      GITHUB_STEP_SUMMARY: summary,
      MIGRATION_STALE: '0',
      MIGRATION_POLL: '0',
      MIGRATION_TIMEOUT: '3',
    })
    expect(result.status, result.stderr).toBe(exit)
    if (after === 'changed') expect(result.stdout).toContain('migrations:another')
    else if (exit) expect(result.stdout).toContain('unchanged')
    else expect(readFileSync(summary, 'utf8')).toContain('success')
  })
})

it('names the series when the first status call stalls', () => {
  const dir = mkdtempSync(join(tmpdir(), 'blocked-migration-'))
  const summary = join(dir, 'summary.md')
  writeFileSync(join(dir, 'pnpm'), '#!/usr/bin/env bash\nexec sleep 30\n', {
    mode: 0o755,
  })
  const result = run(read('scripts/run-migrations.sh'), {
    PATH: `${dir}:${process.env.PATH}`,
    RUNNER_TEMP: dir,
    GITHUB_STEP_SUMMARY: summary,
    MIGRATION_TIMEOUT: '1',
  })
  expect(result.status).toBe(1)
  expect(result.stdout).toMatch(/::error::.*migrations:runAll/)
  expect(readFileSync(summary, 'utf8')).toContain('migrations:runAll')
})
